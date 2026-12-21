import type { LetterPerson } from "../../../types";
import { formatDate } from "../../../utils/dateFormat";

export function SaqLetterhead() {
  return (
    <>
      <div className="other-request-template-header">
        <div>
          ҚАЗАҚСТАН РЕСПУБЛИКАСЫ
          <br />
          ҚАРЖЫ МИНИСТРЛІГІ
        </div>
        <span>ҚР</span>
        <div>
          МИНИСТЕРСТВО ФИНАНСОВ
          <br />
          РЕСПУБЛИКИ КАЗАХСТАН
        </div>
      </div>
      <div className="other-request-template-contacts">
        <span>
          010000, Астана қаласы, Мәңгілік Ел даңғылы 8, 4-кіреберіс
          <br />
          тел.: +7 (7172) 75-04-71, 75-04-89, факс: 75-03-52
          <br />
          administrator@minfin.gov.kz
        </span>
        <span>
          010000, город Астана, проспект Мәңгілік Ел, 8, подъезд 4
          <br />
          тел.: +7 (7172) 75-04-71, 75-04-89, факс: 75-03-52
          <br />
          administrator@minfin.gov.kz
        </span>
      </div>
      <div className="other-request-template-line" />
    </>
  );
}

export function SaqLetter({
  text,
  signer,
  executor,
  number,
  date,
}: {
  text: string;
  signer?: LetterPerson;
  executor: LetterPerson;
  number?: string;
  date?: string;
}) {
  return (
    <article className="print-document other-request-template">
      <SaqLetterhead />
      {number && date && (
        <p>
          № {number} от {formatDate(date)}
        </p>
      )}
      <p className="other-request-template-recipient" lang="kk">
        <b>
          Қазақстан Республикасының Қаржы министрлігінің Ішкі мемлекеттік аудит
          жөніндегі апелляция департаменті
        </b>
      </p>
      <p className="other-request-template-body">{text}</p>
      <div style={{ breakInside: "avoid", pageBreakInside: "avoid" }}>
        <div className="other-request-template-signature">
          <b>{signer?.position}</b>
          <b>{signer?.fullName}</b>
        </div>
        <p className="other-request-template-executor">
          Орын.: {executor.position}, {executor.fullName}
          {executor.phone && (
            <>
              <br />
              Тел.: {executor.phone}
            </>
          )}
        </p>
      </div>
    </article>
  );
}
