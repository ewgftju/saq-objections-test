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
import { authorityRequestStatusLabel } from "../services/statusPresentation";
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
      action:
        | "fill-request-response"
        | "approve-response"
        | "sign-response"
        | "subject-response",
      route?: { signer: string; approvers: string[] },
    ) {
      const form = new FormData();
      form.set("requestId", request().id);
      form.set("kvgaActor", actor);
      if (route) {
        form.set("kvSigner", route.signer);
        route.approvers.forEach((id) => form.append("kvApprover", id));
      }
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
  assert.equal(h.f.owner, "desk");
  assert.equal(h.f.autoAccepted, true);
  assert.equal(h.f.executor, undefined);
  assert.throws(() => h.run("desk", { kind: "accept", confirmed: true }));
  assert.throws(() => h.run("desk", { kind: "reject", reason: "Ошибка" }));
  h.run("desk", { kind: "appoint", to: "desk-0" });
  assert.equal(h.f.executor, "desk-0");
});
test("Отказ предпоследнего руководителя автоматически закрепляет запрос за оставшимся управлением другого куратора", () => {
  const h = fixture();
  const { sent, deadline } = h.r;
  const reject = { kind: "reject", reason: "Другое направление" } as const;
  h.run("d1", { kind: "assign", targets: ["audit"] });
  assert.equal(h.f.owner, undefined);
  h.run("d2", { kind: "assign", targets: ["desk", "coordination"] });
  h.run("d4", reject);
  h.run("coordination", reject);
  assert.equal(h.f.owner, undefined);
  assert.equal(authorityRequestStatusLabel(h.r), "На рассмотрении управления");
  h.run("audit", reject);
  assert.equal(h.f.owner, "desk");
  assert.equal(h.f.executor, undefined);
  assert.deepEqual(recipients(h.f), ["d2", "desk"]);
  assert.equal(authorityRequestStatusLabel(h.r), "Назначение исполнителя");
  assert.equal(h.f.events.at(-1)?.actor, "Система");
  assert.equal(h.c.history.at(-1)?.actor, "Система");
  assert.deepEqual([h.r.sent, h.r.deadline], [sent, deadline]);
  assert.throws(() => h.run("audit", { kind: "restore" }));
  assert.throws(() => h.run("d4", { kind: "restore" }));
  assert.throws(() =>
    h.run("d2", { kind: "assign", targets: ["coordination"] }),
  );
  assert.throws(() => h.run("desk", reject));
  assert.throws(() => h.run("d5", reject));
  syncAuthorityRequests(h.state);
  assert.equal(
    h.state.notifications.filter(
      (n) =>
        n.caseId === h.c.id &&
        n.kvgaActor === "desk" &&
        n.text.includes("автоматически принят"),
    ).length,
    1,
  );
  const stored = createDemoRepository({
    getItem: () => JSON.stringify(h.state),
    setItem() {},
  }).load();
  assert.equal(
    stored.cases.find((item) => item.id === h.c.id)?.requests[0].kvga?.owner,
    "desk",
  );
  h.run("desk", { kind: "appoint", to: "desk-0" });
  h.respond("desk-0", "fill-request-response");
  h.respond("desk", "approve-response");
  h.respond("d2", "sign-response");
  assert.ok(h.r.responseSigned);
});
test("Отклонение зампредом без назначений не приводит к преждевременному принятию", () => {
  const h = fixture();
  const reject = { kind: "reject", reason: "Иное направление" } as const;
  h.run("d1", { kind: "assign", targets: ["audit"] });
  h.run("d5", reject);
  assert.equal(h.f.owner, undefined);
  h.run("d2", { kind: "assign", targets: ["desk"] });
  h.run("d2", reject);
  assert.equal(h.f.owner, "audit");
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
  assert.ok(maySee(h.r, "desk"));
  assert.throws(() => h.run("desk", { kind: "accept", confirmed: true }));
  h.run("desk", { kind: "restore" });
  assert.ok(recipients(h.f).includes("desk"));
  h.run("desk", { kind: "reject", reason: "Не наш вопрос" });
  assert.throws(() => h.run("finance", { kind: "accept", to: "finance" }));
  assert.throws(() =>
    h.run("finance", { kind: "accept", to: "desk-1", confirmed: true }),
  );
  h.run("finance", { kind: "accept", confirmed: true });
  assert.equal(h.f.executor, undefined);
  h.run("finance", { kind: "appoint", to: "finance" });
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
  assert.throws(() => h.respond("finance", "approve-response"));
  h.respond("d4", "sign-response");
  assert.ok(h.r.responseSigned);
});
test("Смена исполнителя, отказ и передача с подтверждением, черновиком и новым куратором", () => {
  const h = fixture();
  const deadline = h.r.deadline;
  h.run("d1", { kind: "assign", targets: ["audit"] });
  h.run("audit", { kind: "accept", confirmed: true });
  assert.equal(h.f.executor, undefined);
  h.run("audit", { kind: "appoint", to: "audit-0" });
  h.r.responseDraft = {
    values: { finding: "Черновик" },
    savedAt: h.state.date,
  };
  h.run("audit", { kind: "change", to: "audit-1", reason: "Отпуск" });
  assert.throws(() => h.respond("audit-0", "fill-request-response"));
  assert.equal(h.r.responseDraft, undefined);
  h.r.responseDraft = {
    values: { newDraft: "проверка" },
    files: [{ name: "a.pdf", dataUrl: "demo" }],
    savedAt: h.state.date,
  };
  h.run("audit", { kind: "transfer", to: "legal", reason: "Компетенция" });
  assert.equal(h.f.owner, "audit");
  assert.throws(() =>
    h.run("audit", { kind: "transfer", to: "desk", reason: "Второе" }),
  );
  assert.throws(() => h.respond("audit-1", "fill-request-response"));
  assert.throws(() =>
    h.run("audit", { kind: "change", to: "audit", reason: "Не менять" }),
  );
  h.run("legal", { kind: "declineTransfer", reason: "Нет оснований" });
  assert.equal(h.f.executor, "audit-1");
  assert.equal(h.r.responseDraft?.files?.[0].name, "a.pdf");
  h.run("audit", {
    kind: "transfer",
    to: "desk",
    reason: "Камеральный контроль",
  });
  h.run("desk", { kind: "accept", confirmed: true });
  assert.equal(h.f.executor, undefined);
  h.run("desk", { kind: "appoint", to: "desk-1" });
  assert.deepEqual(recipients(h.f), ["d2", "desk", "desk-1"]);
  assert.equal(h.r.responseDraft, undefined);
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
test("После передачи на согласование смена доступна только после возврата. Ответ обнуляется", () => {
  const h = assigned();
  h.respond("audit-0", "fill-request-response");
  h.respond("audit", "approve-response");
  const replace = { kind: "change", to: "audit-1", reason: "Замена" } as const;
  assert.throws(() => h.run("audit", replace));
  assert.throws(() =>
    h.run("audit", { kind: "transfer", to: "desk", reason: "Передача" }),
  );
  assert.throws(() =>
    h.run("audit", { kind: "return", reason: "Нет доступа" }),
  );
  h.run("d1", { kind: "return", reason: "Уточнить" });
  assert.equal(h.r.responseApproved, undefined);
  assert.ok(Object.values(h.r.responseDraft!.values).includes("Ответ"));
  h.run("audit", replace);
  assert.equal(h.r.responseDraft, undefined);
  assert.equal(h.r.authorityResponses, undefined);
  assert.throws(() => h.respond("d1", "sign-response"));
  h.respond("audit-1", "fill-request-response");
  assert.equal(
    h.c.documents.filter((d) => d.kind === "authority-response-appendix")
      .length,
    1,
  );
});
function assigned() {
  const h = fixture();
  h.run("d1", { kind: "assign", targets: ["audit"] });
  h.run("audit", { kind: "accept", confirmed: true });
  h.run("audit", { kind: "appoint", to: "audit-0" });
  return h;
}
test("Только выбранные руководители по очереди и один зампред. Отзыв и повторное направление", () => {
  const h = assigned();
  for (const invalid of [
    { approvers: ["audit"], signer: "desk" },
    { approvers: ["d1"], signer: "d2" },
    { approvers: [], signer: "d2" },
    { approvers: ["desk", "desk"], signer: "d2" },
  ])
    assert.throws(() => h.respond("audit-0", "fill-request-response", invalid));
  const send = () =>
    h.respond("audit-0", "fill-request-response", {
      approvers: ["audit", "desk"],
      signer: "d5",
    });
  send();
  assert.throws(() => h.respond("desk", "approve-response"));
  h.respond("audit", "approve-response");
  assert.ok(!h.r.responseApproved);
  assert.throws(() => h.respond("audit", "approve-response"));
  h.run("desk", { kind: "return", reason: "Проверьте текст" });
  assert.ok(h.r.responseDraft);
  send();
  h.respond("audit", "approve-response");
  h.respond("desk", "approve-response");
  assert.throws(() => h.respond("d1", "sign-response"));
  h.run("audit-0", { kind: "recall", reason: "Правка" });
  assert.ok(!maySee(h.r, "desk"));
  assert.ok(!maySee(h.r, "d5"));
  send();
  h.respond("audit", "approve-response");
  h.respond("desk", "approve-response");
  h.respond("d5", "sign-response");
  assert.ok(h.r.responseSigned);
  assert.throws(() => h.run("audit-0", { kind: "recall", reason: "Поздно" }));
});
test("Передача без назначения исполнителя ранее отказавшему управлению и запрет двойного назначения", () => {
  const h = fixture();
  h.run("d1", { kind: "assign", targets: ["audit"] });
  h.run("d2", { kind: "assign", targets: ["desk"] });
  h.run("desk", { kind: "reject", reason: "Отказ" });
  assert.equal(h.f.owner, "audit");
  assert.equal(h.f.autoAccepted, true);
  assert.throws(() => h.run("desk", { kind: "restore" }));
  const offer = { kind: "transfer", to: "desk", reason: "Уточнение" } as const;
  h.run("audit", offer);
  h.run("audit", { kind: "cancel" });
  assert.equal(h.f.owner, "audit");
  h.run("audit", offer);
  h.run("desk", { kind: "accept", confirmed: true });
  assert.deepEqual(recipients(h.f), ["d2", "desk"]);
  assert.equal(h.f.autoAccepted, undefined);
  assert.throws(() => h.run("audit", { kind: "appoint", to: "audit" }));
  h.run("desk", { kind: "appoint", to: "desk" });
  assert.throws(() => h.run("desk", { kind: "appoint", to: "desk-1" }));
});
test("КВГА — дополнительный запрос с отзывом и повторным направлением", () => {
  const h = assigned();
  h.r.template = "other";
  h.r.saqRecipient = "kvga";
  h.respond("audit-0", "subject-response");
  h.run("audit-0", { kind: "recall", reason: "Проверка" });
  assert.ok(!h.r.responsePrepared);
  h.respond("audit-0", "subject-response");
  h.respond("audit", "approve-response");
  h.respond("d1", "sign-response");
  assert.ok(h.r.responseSigned);
});
