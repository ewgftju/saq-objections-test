import type { DocumentLanguage } from "../../../types";
import { kvgaPrintPerson } from "../services/authorityDirectory";
import type { Distribution } from "../services/kvga";

export function KvgaResponseStaff({
  flow,
  signed,
  language,
}: {
  flow: Distribution;
  signed: boolean;
  language: DocumentLanguage;
}) {
  const kk = language === "kk";
  const { signer, executor } = flow.signedStaff ?? {
    signer: kvgaPrintPerson(flow.review?.signer),
    executor: kvgaPrintPerson(flow.executor),
  };
  if (!executor && !signer) return null;
  const rows = [
    {
      label: signed
        ? kk
          ? "Қол қойған"
          : "Подписал"
        : kk
          ? "Қол қоюшы"
          : "Подписант",
      employee: signer,
    },
    { label: kk ? "Орындаушы" : "Исполнитель", employee: executor },
  ];
  // Общая разметка для предпросмотра, печати и скачанного HTML.
  return (
    <div
      className="kvga-response-staff"
      style={{
        marginTop: "18pt",
        breakInside: "avoid",
        pageBreakInside: "avoid",
        fontSize: "12pt",
        lineHeight: 1.35,
        textAlign: "left",
        overflowWrap: "anywhere",
      }}
    >
      {rows.map(
        ({ label, employee }) =>
          employee && (
            <div
              key={label}
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "4px 16px",
                marginTop: "10pt",
              }}
            >
              <b style={{ flex: "0 0 115px" }}>{label}</b>
              <span style={{ flex: "1 1 185px" }}>
                {employee.position[language]}
              </span>
              <span style={{ flex: "1.15 1 210px" }}>{employee.fullName}</span>
            </div>
          ),
      )}
    </div>
  );
}
