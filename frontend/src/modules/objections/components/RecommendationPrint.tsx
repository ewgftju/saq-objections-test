import { useEffect, useRef, useState } from "react";
import { Button, Modal, Notice } from "../../../components/ui";
import { formatDate } from "../../../utils/dateFormat";
import type { RecommendationLetter } from "../services/recommendationLetters";
import { loadTemplate } from "../services/recommendationWord";

const css = `
.rec-letter{font:12pt/1.18 "Times New Roman",serif;background:#fff;color:#111;box-sizing:border-box;overflow-wrap:anywhere;width:210mm;min-height:297mm;padding:20mm 15mm 20mm 30mm;margin:auto;}
.rec-letter .letterhead{width:100%;display:block;margin:0 0 1em}
.rec-letter .letter-ref{font-weight:bold;margin:2em 0 1.3em}
.rec-letter .letter-recipient{margin:0 0 1.7em 48.5%;font-weight:bold}
.rec-letter .letter-message{white-space:pre-wrap;text-align:justify}
.rec-letter .letter-signature{display:grid;grid-template-columns:1fr 1fr;gap:2em;align-items:end;margin:2.5em 0;font-weight:bold;}
.rec-letter .letter-footer{break-inside:avoid;font-weight:bold}
.rec-letter .letter-signature div:last-child{text-align:right}
@page {size:A4; margin:20mm 15mm 20mm 30mm}
@media print{body{margin:0}.rec-letter{width:auto;min-height:auto;margin:0;padding:0}}
`;
type Props = { letter: RecommendationLetter; label?: string };

export function RecommendationPrint({
  letter,
  label = "Печатная форма",
}: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>{label}</Button>
      {open && (
        <Modal
          title={
            letter.kind === "execution"
              ? "Ответ об исполнении рекомендации"
              : letter.isReturn
                ? "Возврат на доработку"
                : "Рекомендация ДАВГА"
          }
          wide
          onClose={() => setOpen(false)}
        >
          <LetterPreview letter={letter} close={() => setOpen(false)} />
        </Modal>
      )}
    </>
  );
}

export function LetterPreview({
  letter,
  close,
}: {
  letter: RecommendationLetter;
  close?: () => void;
}) {
  const [template, setTemplate] =
    useState<Awaited<ReturnType<typeof loadTemplate>>>();
  const [error, setError] = useState("");
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    let current = true;
    loadTemplate(letter.kind)
      .then((t) => {
        if (current) setTemplate(t);
      })
      .catch(() => {
        if (current)
          setError("Не удалось загрузить форму. Откройте её повторно.");
      });
    return () => {
      current = false;
    };
  }, [letter.kind]);
  function download() {
    if (!template) return;
    const blob = new Blob([template.render(letter)], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download =
      (
        (letter.kind === "execution"
          ? "Ответ об исполнении"
          : letter.isReturn
            ? "Возврат на доработку"
            : "Рекомендация ДАВГА") +
        " " +
        (letter.number || "проект")
      ).replace(/[\\/:*?"<>|]/g, "-") + ".docx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function print() {
    if (!ref.current) return;
    const popup = window.open("", "_blank");
    if (!popup) {
      setError("Разрешите всплывающие окна для печати или скачайте Word.");
      return;
    }
    const style = popup.document.createElement("style");
    style.textContent = css;
    popup.document.head.append(style);
    popup.document.body.append(ref.current.cloneNode(true));
    await Promise.all(
      Array.from(popup.document.images, (img) =>
        img.decode().catch(() => undefined),
      ),
    );
    popup.focus();
    popup.print();
  }
  return (
    <div className="rec-print">
      <div className="kv-actions">
        <Button disabled={!template} onClick={download}>
          Скачать Word
        </Button>
        <Button disabled={!template} onClick={print}>
          Печать
        </Button>
        {close && <Button onClick={close}>Закрыть</Button>}
      </div>
      {error && <Notice tone="amber">{error}</Notice>}
      <style>{css.split("@page")[0]}</style>
      <div className="request-print-preview">
        <article className="rec-letter" ref={ref}>
          {template?.header && (
            <img
              className="letterhead"
              src={template.header}
              alt="Қазақстан Республикасы Қаржы министрлігі"
            />
          )}
          <div className="letter-ref">
            {letter.date ? formatDate(letter.date) : "________"}　№{" "}
            {letter.number || "________"}
          </div>
          <div className="letter-recipient" lang="kk">
            {letter.recipient}
          </div>
          <div className="letter-message">{letter.body}</div>
          <div className="letter-footer">
            <div className="letter-signature">
              <div lang="kk">{letter.position}</div>
              <div>{letter.signer}</div>
            </div>
            Орын.: {letter.executor}
            <br />
            Тел.: {letter.phone || "—"}
          </div>
        </article>
      </div>
    </div>
  );
}
