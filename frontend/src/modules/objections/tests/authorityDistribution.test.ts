import test from "node:test";
import assert from "node:assert/strict";
import { initialState } from "../../../api/objectionsRepository";
import { addKvgaExamples } from "../services/kvgaExamples";
import {
  distribute,
  authorityView,
  recipients,
  syncAuthorityRequests,
  responseTask,
  type Command,
} from "../services/kvga";
import {
  deputies,
  person,
  units,
  unassignedUnits,
} from "../services/authorityDirectory";
import { applyAction } from "../services/workflow";
import { authorityRequestStatusLabel } from "../services/statusPresentation";

test("КВГА — запрос по документу видит только зампред соответствующего направления", () => {
  const state = addKvgaExamples(initialState());
  const c = state.cases[0],
    r = c.requests[0];
  assert.equal(deputies.length, 4);
  assert.equal(units.length + unassignedUnits.length, 11);
  for (const [unit, name, head] of [
    ["audit", "Ахметов", "Ашанова"],
    ["finance", "Нукаев", "Ахмедов"],
    ["desk", "Турегелдиев", "Нурмаханов"],
    ["coordination", "Турегелдиев", "Түсіпберген"],
    ["legal", "Исаков", "Омаров"],
    ["interaction", "Исаков", "Жаркеева"],
    ["risk", "Нукаев", "Букаев"],
  ]) {
    delete r.kvga;
    c.document.kvgaUnitId = unit;
    syncAuthorityRequests(state);
    const assigned = recipients(r.kvga!);
    assert.equal(assigned.length, 1);
    assert.equal(person(assigned[0]).split(" ")[0], name);
    assert.equal(person(unit).split(" ")[0], head);
  }
  assert.equal(person("audit-0"), "Жумаев М. Б.");
  delete r.kvga;
  c.document.kvgaUnitId = "quality";
  syncAuthorityRequests(state);
  assert.deepEqual(recipients(r.kvga!), deputies);
});
test("Старые запросы КВГА не остаются у удалённого зампреда, черновик сохраняется", () => {
  const state = addKvgaExamples(initialState());
  const r = state.cases[0].requests[0];
  r.kvga = {
    direct: "d3",
    sourceUnit: "quality",
    owner: "quality",
    executor: "quality-0",
    deputies: ["d3"],
    assignments: {},
    declined: {},
    returns: {},
    events: [],
  };
  r.responseDraft = { values: { a: "Черновик" }, savedAt: state.date };
  syncAuthorityRequests(state);
  syncAuthorityRequests(state);
  assert.deepEqual(recipients(r.kvga), deputies);
  assert.equal(r.responseDraft.values.a, "Черновик");
  assert.equal(r.kvga.events.length, 1);
});
function fixture() {
  let state = addKvgaExamples(initialState(), "dvga");
  syncAuthorityRequests(state);
  const c = () => state.cases[0];
  const r = () => c().requests[0];
  function run(actor: string, cmd: Command) {
    state = distribute(state, c().id, r().id, actor, cmd);
    syncAuthorityRequests(state);
  }
  function answer(
    actor: string,
    action:
      | "fill-request-response"
      | "approve-response"
      | "sign-response"
      | "subject-response",
  ) {
    const data = new FormData();
    data.set("authorityActor", actor);
    if(action==="subject-response"){
      data.set("responseText","Ответ на дополнительный запрос");
      data.set("kvSigner","dvga");
      data.set("kvApprover","dvga-0");
    }
    data.set("requestId", r().id);
    for (const issue of c().issues)
      for (const prefix of [
        "authorityFinding",
        "authorityResponse",
        "authorityFindingKk",
        "authorityResponseKk",
      ])
        data.set(prefix + "_" + issue.id, "Ответ");
    state = applyAction(state, c().id, action, "dvga", data);
    syncAuthorityRequests(state);
  }
  return {
    c,
    r,
    run,
    answer,
    get state() {
      return state;
    },
  };
}
test("ДВГА — до назначения запрос видит только руководитель, после замены ответить может только новый исполнитель", () => {
  const { c, r, run, answer } = fixture();
  const deadline = r().deadline;
  assert.equal(authorityRequestStatusLabel(r()), "Назначение исполнителя");
  assert.equal(authorityView(c(), "dvga").requests.length, 1);
  assert.equal(authorityView(c(), "dvga-0").requests.length, 0);
  assert.equal(responseTask(r()), undefined);
  assert.throws(() => answer("dvga", "fill-request-response"));
  assert.throws(() => run("dvga", { kind: "appoint", to: "audit-1" }));
  run("dvga", { kind: "appoint", to: "dvga-0" });
  assert.throws(() =>
    run("dvga-0", { kind: "change", to: "dvga-1", reason: "Замена" }),
  );
  assert.throws(() =>
    run("dvga", { kind: "change", to: "dvga-1", reason: " " }),
  );
  answer("dvga-0", "fill-request-response");
  assert.throws(() => answer("dvga-0", "approve-response"));
  answer("dvga", "approve-response");
  run("dvga", { kind: "change", to: "dvga-1", reason: "Отпуск" });
  assert.equal(r().deadline, deadline);
  assert.ok(Object.values(r().responseDraft!.values).includes("Ответ"));
  assert.equal(authorityView(c(), "dvga-0").requests.length, 0);
  assert.throws(() => answer("dvga-0", "fill-request-response"));
  assert.throws(() => answer("dvga", "sign-response"));
  answer("dvga-1", "fill-request-response");
  answer("dvga", "approve-response");
  answer("dvga", "sign-response");
  assert.ok(r().responseSigned);
  assert.throws(() =>
    run("dvga", { kind: "change", to: "dvga", reason: "Поздно" }),
  );
});
test("ДВГА — руководитель может выбрать себя, срок и оповещения не дублируются", () => {
  const h = fixture();
  h.run("dvga", { kind: "appoint", to: "dvga" });
  assert.deepEqual(recipients(h.r().dvga!), ["dvga"]);
  h.state.date = "2026-12-28";
  syncAuthorityRequests(h.state);
  syncAuthorityRequests(h.state);
  assert.equal(
    h.state.notifications.filter(
      (n) =>
        n.caseId === h.c().id &&
        n.recipientRole === "dvga" &&
        n.kvgaActor === "dvga" &&
        n.text.includes("Срок предоставления"),
    ).length,
    1,
  );
  h.answer("dvga", "fill-request-response");
  assert.ok(h.r().responded);
});
test("ДВГА — дополнительный запрос имеет отдельное назначение", () => {
  const h = fixture();
  const r = h.r();
  r.template = "other";
  r.saqRecipient = "dvga";
  h.run("dvga", { kind: "appoint", to: "dvga-1" });
  h.answer("dvga-1", "subject-response");
  h.run("dvga", { kind: "change", to: "dvga-2", reason: "Замена" });
  assert.throws(() => h.answer("dvga-1", "subject-response"));
  h.answer("dvga-2", "subject-response");
  h.answer("dvga-0", "approve-response");
  h.answer("dvga", "sign-response");
  assert.ok(h.r().responseSigned);
});
