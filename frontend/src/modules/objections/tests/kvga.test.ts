import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocumentContent } from "../components/DocumentModal";
import { historyRounds } from "../services/kvgaHistory";
import { authorityRequestStatusLabel } from "../services/statusPresentation";
import { deputies } from "../services/authorityDirectory";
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
      if(action==="subject-response"){
        form.set("responseText","Ответ на дополнительный запрос");
        form.set("kvSigner","d1");
        form.set("kvApprover","audit");
      }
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
test("Единственный руководитель отклоняет адресный запрос, всем зампредам возвращается задание", () => {
  const h = fixture(true);
  const { sent, deadline } = h.r;
  h.run("d1", { kind: "assign", targets: ["audit"] });
  assert.ok(isLastReviewer(h.f, "audit"));
  assert.throws(() => h.run("audit", { kind: "reject", reason: " " }));
  const before = h.state.notifications.length;
  h.run("audit", { kind: "reject", reason: "Иное направление" });
  assert.equal(authorityRequestStatusLabel(h.r), "Повторное распределение № 1");
  assert.equal(h.f.direct, undefined);
  assert.equal(h.f.sourceUnit, undefined);
  assert.deepEqual(recipients(h.f), deputies);
  assert.equal(h.f.returns.audit, "Иное направление");
  syncAuthorityRequests(h.state);
  const messages = h.state.notifications.slice(before);
  assert.deepEqual(
    messages.map((n) => n.kvgaActor),
    deputies,
  );
  assert.ok(
    messages.every(
      (n) => n.text.includes("Повторное распределение") && !n.read,
    ),
  );
  assert.throws(() => h.run("audit", { kind: "accept", confirmed: true }));
  h.run("d2", { kind: "assign", targets: ["desk"] });
  assert.equal(authorityRequestStatusLabel(h.r), "На рассмотрении управления");
  h.run("desk", { kind: "reject", reason: "Требуется проверка" });
  assert.equal(h.f.redistributionCount, 2);
  assert.equal(authorityRequestStatusLabel(h.r), "Повторное распределение № 2");
  const groups = historyRounds(h.f.events);
  assert.deepEqual(
    groups.map((g) => g.number),
    [3, 2, 1],
  );
  assert.equal(groups[0].items[0].actor, "Система");
  assert.equal(groups[1].items[0].rejectionReason, "Требуется проверка");
  assert.equal(groups[2].items[0].rejectionReason, "Иное направление");
  assert.ok(!maySee(h.r, "desk"));
  assert.throws(() => h.run("desk", { kind: "restore" }));
  assert.deepEqual(recipients(h.f), deputies);
  assert.equal(
    h.state.notifications.filter((n) =>
      n.text.includes("Повторное распределение"),
    ).length,
    deputies.length * 2,
  );
  h.run("d2", { kind: "assign", targets: ["desk"] });
  h.run("desk", { kind: "accept", confirmed: true });
  assert.deepEqual(recipients(h.f), ["d2", "desk"]);
  assert.throws(() => h.run("audit", { kind: "restore" }));
  h.run("desk", { kind: "appoint", to: "desk-0" });
  assert.equal(h.f.executor, "desk-0");
  assert.deepEqual([h.r.sent, h.r.deadline], [sent, deadline]);
});
test("Отказы разных управлений возвращают запрос всем, в том числе отклонившим зампредам, только после последнего отказа", () => {
  const h = fixture();
  const reject = { kind: "reject", reason: "Иное направление" } as const;
  h.run("d1", { kind: "assign", targets: ["audit"] });
  h.run("d2", { kind: "assign", targets: ["desk", "coordination"] });
  h.run("d5", reject);
  h.run("d4", reject);
  h.run("audit", reject);
  h.run("desk", { kind: "reject", reason: "Проверка отчётности" });
  assert.ok(isLastReviewer(h.f, "coordination"));
  assert.equal(h.f.redistributionCount, undefined);
  assert.equal(authorityRequestStatusLabel(h.r), "На рассмотрении управления");
  h.run("coordination", reject);
  assert.deepEqual(recipients(h.f), deputies);
  assert.deepEqual(h.f.declined, {});
  assert.equal(Object.keys(h.f.returns).length, 3);
  const alerts = h.state.notifications.filter(
    (n) => n.caseId === h.c.id && n.text.includes("Повторное распределение №"),
  );
  assert.deepEqual(
    alerts.map((n) => n.kvgaActor),
    deputies,
  );
  assert.ok(
    alerts.every(
      (n) =>
        n.text.includes("Повторное распределение № 1") &&
        n.text.includes("Вся история") &&
        !n.text.includes("Проверка отчётности") &&
        !n.text.includes("Иное направление"),
    ),
  );
  assert.ok(authorityView(h.c, "d5").requests[0].kvga?.returns.desk);
  assert.throws(() => h.run("coordination", reject));
  h.run("d5", { kind: "assign", targets: ["legal"] });
  assert.throws(() => h.run("audit", { kind: "restore" }));
  assert.equal(authorityView(h.c, "audit").requests.length, 0);
  h.run("d1", { kind: "assign", targets: ["audit"] });
  assert.ok(maySee(h.r, "audit"));
  h.run("audit", { kind: "accept", confirmed: true });
  assert.ok(!maySee(h.r, "legal"));
  assert.ok(!maySee(h.r, "d5"));
  assert.throws(() => h.run("legal", { kind: "accept", confirmed: true }));
});
test("Отклонение перенаправления после принятия не запускает повторное распределение", () => {
  const h = assigned();
  h.run("audit", { kind: "transfer", to: "desk", reason: "Уточнить" });
  h.run("desk", { kind: "declineTransfer", reason: "Иной профиль" });
  assert.equal(h.f.redistributionCount, undefined);
  assert.equal(h.f.owner, "audit");
  assert.equal(h.f.executor, "audit-0");
  assert.ok(!maySee(h.r, "d2"));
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
  assert.equal(authorityView(h.c, "desk").requests.length, 0);
  assert.throws(() => h.run("desk", { kind: "accept", confirmed: true }));
  assert.throws(() => h.run("desk", { kind: "restore" }));
  h.run("d2", { kind: "assign", targets: ["desk", "coordination"] });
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
  h.run("audit", { kind: "accept", confirmed: true });
  assert.throws(() => h.run("desk", { kind: "restore" }));
  const offer = { kind: "transfer", to: "desk", reason: "Уточнение" } as const;
  h.run("audit", offer);
  h.run("audit", { kind: "cancel" });
  assert.equal(h.f.owner, "audit");
  h.run("audit", offer);
  h.run("desk", { kind: "accept", confirmed: true });
  assert.deepEqual(recipients(h.f), ["d2", "desk"]);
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

test("Старый автоматически принятый запрос без исполнителя можно отклонить, назначенный исполнитель сохраняется", () => {
  const h = fixture();
  h.f.autoAccepted = true;
  h.f.owner = "audit";
  syncAuthorityRequests(h.state);
  assert.equal(h.f.owner, undefined);
  assert.ok(recipients(h.f).includes("audit"));
  assert.equal(h.f.events.at(-1)?.actor, "Система");
  h.run("audit", { kind: "reject", reason: "Не относится к компетенции" });
  assert.deepEqual(recipients(h.f), deputies);
  const active = assigned();
  active.f.autoAccepted = true;
  syncAuthorityRequests(active.state);
  assert.equal(active.f.owner, "audit");
  assert.equal(active.f.executor, "audit-0");
});
test("История ранее сохранённых запросов относит последний отказ к предыдущему распределению", () => {
  const event = { date: "2026-12-18", time: "09:30", actor: "Руководитель" };
  const groups = historyRounds([
    {
      ...event,
      text: "Управление отклонило запрос. Причина — Иной профиль. Запрос возвращён всем заместителям председателя КВГА на повторное распределение.",
    },
    { ...event, text: "Назначено · Управление" },
    { ...event, round: 2, text: "Запрос принят в работу." },
  ]);
  assert.deepEqual(
    groups.map((g) => g.number),
    [2, 1],
  );
  assert.equal(groups[1].items[0].rejectionReason, "Иной профиль.");
  assert.equal(groups[0].items.length, 3);
});

test("Печатная форма ответа КВГА содержит должности и ФИО исполнителя и фактического подписанта под таблицей", () => {
  const h = assigned();
  const render = (
    language: "ru" | "kk",
    kind = "authority-response-appendix",
  ) =>
    renderToStaticMarkup(
      createElement(DocumentContent, {
        c: h.c,
        kind,
        language,
        languages: ["ru", "kk"],
        document: h.c.documents.find(
          (d) =>
            d.kind === "authority-response-appendix" && d.requestId === h.r.id,
        ),
      }),
    );
  h.respond("audit-0", "fill-request-response", {
    approvers: ["audit"],
    signer: "d5",
  });
  assert.match(render("ru"), /Подписант/);
  assert.doesNotMatch(render("ru"), /Подписал/);
  h.respond("audit", "approve-response");
  h.respond("d5", "sign-response");
  const fullName = "Исаков Кулмуханбет Мирзахметович";
  const executorName = "Жумаев Марат Болатович";
  assert.equal(h.f.signedStaff?.signer?.fullName, fullName);
  assert.equal(h.f.signedStaff?.executor?.fullName, executorName);
  for (const language of ["ru", "kk"] as const) {
    const html = render(language);
    const footer = html.slice(html.lastIndexOf("</table>"));
    assert.ok(footer.includes(fullName));
    assert.ok(footer.includes(executorName));
    assert.ok(
      footer.includes(language === "ru" ? "Главный эксперт" : "Бас сарапшы"),
    );
    assert.ok(
      footer.includes(
        language === "ru"
          ? "Заместитель председателя КВГА"
          : "ІМАК төрағасының орынбасары",
      ),
    );
    assert.ok(footer.includes(language === "ru" ? "Подписал" : "Қол қойған"));
    assert.doesNotMatch(footer, /Ахметов Ренад|Ашанова Асель/);
    assert.doesNotMatch(
      render(language, "request-appendix"),
      /kvga-response-staff/,
    );
  }
  delete h.f.signedStaff;
  assert.ok(render("ru").includes(fullName));
});
test("Руководитель управления как исполнитель указан в предпросмотре без преждевременной подписи", () => {
  const h = assigned();
  h.run("audit", { kind: "change", to: "audit", reason: "Исполню лично" });
  const html = renderToStaticMarkup(
    createElement(DocumentContent, {
      c: h.c,
      kind: "authority-response-appendix",
      requestPreview: h.r,
      language: "ru",
      languages: ["ru", "kk"],
    }),
  );
  assert.match(html, /Руководитель управления/);
  assert.match(html, /Ашанова Асель Курмангалиевна/);
  assert.doesNotMatch(html, /Жумаев|Подписал|Подписант/);
});
