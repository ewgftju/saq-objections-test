import test from "node:test";
import assert from "node:assert/strict";
import {
  initialState,
  createDemoRepository,
} from "../../../api/objectionsRepository";
import { addKvgaExamples } from "../services/kvgaExamples";
import {
  distribute,
  authorityView,
  isLastReviewer,
  recipients,
  syncAuthorityRequests,
  maySee,
  type Command,
} from "../services/kvga";
import { applyAction } from "../services/workflow";

function fixture(direct = false) {
  let state = addKvgaExamples(initialState());
  syncAuthorityRequests(state);
  const id = state.cases[direct ? 0 : 1].id;
  const c = () => state.cases.find((item) => item.id === id)!;
  const request = () => c().requests[0];
  function run(actor: string, cmd: Command) {
    state = distribute(state, id, request().id, actor, cmd);
    syncAuthorityRequests(state);
  }
  return {
    get state() {
      return state;
    },
    get c() {
      return c();
    },
    get r() {
      return request();
    },
    get f() {
      return request().kvga!;
    },
    run,
    respond(
      actor: string,
      action: "fill-request-response" | "approve-response" | "sign-response",
    ) {
      const form = new FormData();
      form.set("requestId", request().id);
      form.set("kvgaActor", actor);
      for (const issue of c().issues)
        for (const field of [
          "authorityFinding",
          "authorityResponse",
          "authorityFindingKk",
          "authorityResponseKk",
        ])
          form.set(field + "_" + issue.id, "Ответ");
      state = applyAction(state, id, action, "kvga", form);
      syncAuthorityRequests(state);
    },
  };
}

test("Адресный запрос направляется только куратору документа, возможна корректировка маршрута", () => {
  const h = fixture(true);
  assert.deepEqual(recipients(h.f), ["d1"]);
  assert.throws(() => h.run("d2", { kind: "assign", targets: ["desk"] }));
  assert.throws(() => h.run("d1", { kind: "reject", reason: "Ошибка" }));
  h.run("d1", { kind: "redirect", to: "d2", reason: "Иное управление" });
  assert.deepEqual(recipients(h.f), ["d2"]);
  assert.equal(authorityView(h.c, "d1").requests.length, 0);
});
test("Документ связан с исходным делом, распределение не зависит от вида обращения", () => {
  const h = fixture();
  delete h.r.kvga;
  h.c.document.sourceReportId = h.state.cases[0].id;
  syncAuthorityRequests(h.state);
  assert.deepEqual(recipients(h.f), ["d1"]);
});
test("Последний зампред не может отказаться, отказ можно отозвать", () => {
  const h = fixture();
  assert.equal(recipients(h.f).length, 4);
  for (const d of ["d1", "d2", "d5"])
    h.run(d, { kind: "reject", reason: "Не наше направление" });
  assert.throws(() => h.run("d4", { kind: "reject", reason: "Ошибка" }));
  h.run("d1", { kind: "restore" });
  h.run("d4", { kind: "reject", reason: "Ошибка" });
  assert.deepEqual(recipients(h.f), ["d1"]);
});
test("Единственный назначенный руководитель не может отклонить даже адресный запрос", () => {
  const h = fixture(true);
  h.run("d1", { kind: "assign", targets: ["audit"] });
  assert.ok(isLastReviewer(h.f, "audit"));
  assert.throws(
    () => h.run("audit", { kind: "reject", reason: "Иное направление" }),
    /Отклонить его нельзя/,
  );
  assert.deepEqual(recipients(h.f), ["d1", "audit"]);
  h.run("d1", { kind: "redirect", to: "d2", reason: "Уточнено направление" });
  h.run("d2", { kind: "assign", targets: ["desk", "coordination"] });
  assert.ok(!isLastReviewer(h.f, "desk"));
  h.run("coordination", { kind: "reject", reason: "Камеральный контроль" });
  assert.throws(
    () => h.run("desk", { kind: "reject", reason: "Ошибка" }),
    /Отклонить его нельзя/,
  );
  h.run("desk", { kind: "accept", to: "desk-0", confirmed: true });
  assert.equal(h.f.executor, "desk-0");
});
test("Руководители разных зампредов учитываются вместе, зампреды — отдельно", () => {
  const h = fixture();
  const reject = { kind: "reject", reason: "Иное направление" } as const;
  h.run("d1", { kind: "assign", targets: ["audit"] });
  h.run("d2", { kind: "assign", targets: ["desk"] });
  h.run("audit", reject);
  assert.throws(() => h.run("desk", reject), /Отклонить его нельзя/);
  h.run("d2", { kind: "assign", targets: ["desk", "coordination"] });
  h.run("desk", reject);
  assert.ok(isLastReviewer(h.f, "coordination"));
  for (const deputy of ["d1", "d4", "d5"]) h.run(deputy, reject);
  assert.throws(() => h.run("d2", reject), /Отклонение запроса недоступно/);
  h.run("d1", { kind: "restore" });
  assert.throws(() => h.run("coordination", reject), /Отклонить его нельзя/);
  h.run("d1", { kind: "assign", targets: ["audit"] });
  assert.ok(!isLastReviewer(h.f, "coordination"));
  h.run("d1", reject);
  assert.throws(() => h.run("coordination", reject), /Отклонить его нельзя/);
  assert.deepEqual(recipients(h.f), ["d2", "coordination"]);
});
test("Параллельное отписание, изменение, возврат и единственное подтверждённое назначение", () => {
  const h = fixture();
  assert.throws(() => h.run("d1", { kind: "assign", targets: ["desk"] }));
  h.run("d4", { kind: "assign", targets: ["risk", "finance"] });
  h.run("d4", { kind: "assign", targets: ["finance"] });
  assert.ok(!maySee(h.r, "risk"));
  h.run("d2", { kind: "assign", targets: ["desk", "coordination"] });
  assert.throws(() => h.run("desk", { kind: "reject", reason: "  " }));
  h.run("desk", { kind: "reject", reason: "По закупкам" });
  assert.ok(!maySee(h.r, "desk"));
  assert.throws(() => h.run("finance", { kind: "accept", to: "finance" }));
  assert.throws(() =>
    h.run("finance", { kind: "accept", to: "desk-1", confirmed: true }),
  );
  h.run("finance", { kind: "accept", to: "finance", confirmed: true });
  assert.deepEqual(recipients(h.f), ["d4", "finance"]);
  assert.throws(() =>
    h.run("coordination", {
      kind: "accept",
      to: "coordination",
      confirmed: true,
    }),
  );
  assert.throws(() => h.run("d1", { kind: "assign", targets: ["audit"] }));
  assert.throws(() => h.respond("finance-1", "fill-request-response"));
  h.respond("finance", "fill-request-response");
  h.respond("finance", "approve-response");
  h.respond("d4", "sign-response");
  assert.ok(h.r.responseSigned);
});
test("Смена исполнителя, отказ и передача с подтверждением, черновиком и новым куратором", () => {
  const h = fixture();
  const deadline = h.r.deadline;
  h.run("d1", { kind: "assign", targets: ["audit"] });
  h.run("audit", { kind: "accept", to: "audit-0", confirmed: true });
  h.r.responseDraft = {
    values: { finding: "Черновик" },
    savedAt: h.state.date,
  };
  h.run("audit", { kind: "change", to: "audit-1", reason: "Отпуск" });
  assert.throws(() => h.respond("audit-0", "fill-request-response"));
  h.run("audit", { kind: "transfer", to: "legal", reason: "Компетенция" });
  assert.equal(h.f.owner, "audit");
  assert.throws(() =>
    h.run("audit", { kind: "transfer", to: "desk", reason: "Второе" }),
  );
  h.run("legal", { kind: "declineTransfer", reason: "Нет оснований" });
  assert.equal(h.f.executor, "audit-1");
  h.run("audit", {
    kind: "transfer",
    to: "desk",
    reason: "Камеральный контроль",
  });
  h.run("desk", { kind: "accept", confirmed: true, to: "desk-1" });
  assert.deepEqual(recipients(h.f), ["d2", "desk", "desk-1"]);
  assert.equal(h.r.responseDraft?.values.finding, "Черновик");
  assert.equal(h.r.deadline, deadline);
  assert.throws(() => h.respond("audit-1", "fill-request-response"));
  h.respond("desk-1", "fill-request-response");
  assert.throws(() => h.respond("desk-1", "approve-response"));
  h.respond("desk", "approve-response");
  assert.throws(() => h.respond("d1", "sign-response"));
  h.respond("d2", "sign-response");
  assert.throws(() =>
    h.run("desk", { kind: "transfer", to: "audit", reason: "Нет" }),
  );
});
test("Просроченные задания видны активным зампредам, уведомления не дублируются при загрузке", () => {
  const h = fixture();
  h.run("d5", { kind: "reject", reason: "Не наше" });
  h.state.date = "2026-09-11";
  syncAuthorityRequests(h.state);
  syncAuthorityRequests(h.state);
  const repo = createDemoRepository({
    getItem: () => JSON.stringify(h.state),
    setItem() {},
  });
  const saved = repo.load();
  assert.deepEqual(
    saved.cases.find((item) => item.id === h.c.id)?.requests[0].kvga,
    h.f,
  );
  assert.deepEqual(
    saved.notifications
      .filter(
        (n) => n.caseId === h.c.id && n.text.includes("Срок предоставления"),
      )
      .map((n) => n.kvgaActor),
    ["d1", "d2", "d4"],
  );
});
test("Изменение исполнителя после согласования сохраняет текст в черновик и требует новой подписи", () => {
  const h = fixture();
  h.run("d1", { kind: "assign", targets: ["audit"] });
  h.run("audit", { kind: "accept", to: "audit-0", confirmed: true });
  h.respond("audit-0", "fill-request-response");
  h.respond("audit", "approve-response");
  h.run("audit", { kind: "change", to: "audit-1", reason: "Замена" });
  assert.equal(h.r.responseApproved, undefined);
  assert.ok(Object.values(h.r.responseDraft!.values).includes("Ответ"));
  assert.throws(() => h.respond("d1", "sign-response"));
  h.respond("audit-1", "fill-request-response");
  assert.equal(
    h.c.documents.filter((d) => d.kind === "authority-response-appendix")
      .length,
    1,
  );
});
