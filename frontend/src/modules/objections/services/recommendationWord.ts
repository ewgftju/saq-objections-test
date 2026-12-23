import type { RecommendationLetter } from "./recommendationLetters";
import { formatDate } from "../../../utils/dateFormat";

// Только два собственных шаблона. В обоих несжатый document.xml идёт последним,
// поэтому замена текста не сдвигает ресурсы бланка или их ссылки в каталоге ZIP.
const utf8 = new TextDecoder();
export function readTemplate(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  const u32 = (at: number) => view.getUint32(at, true),
    u16 = (at: number) => view.getUint16(at, true);
  const end = bytes.byteLength - 22;
  if (u32(end) !== 0x06054b50) throw Error("Не удалось открыть шаблон Word.");
  const directory = u32(end + 16);
  let header = "";
  for (let at = directory; at < end; ) {
    if (u32(at) !== 0x02014b50) break;
    const size = u32(at + 24),
      nameLength = u16(at + 28);
    const name = utf8.decode(bytes.slice(at + 46, at + 46 + nameLength));
    const local = u32(at + 42),
      start = local + 30 + u16(local + 26) + u16(local + 28);
    if (name === "word/media/image1.png" && u16(at + 10) === 0) {
      const png = new Uint8Array(bytes, start, size);
      let raw = "";
      for (let i = 0; i < size; i += 8192)
        raw += String.fromCharCode(...png.subarray(i, i + 8192));
      header = "data:image/png;base64," + btoa(raw);
    }
    if (
      name === "word/document.xml" &&
      u16(at + 10) === 0 &&
      start + size === directory
    ) {
      const xml = utf8.decode(bytes.slice(start, directory));
      return {
        header,
        render: (letter: RecommendationLetter) => {
          const fields: Record<string, string> = {
            recipient: letter.recipient,
            position: letter.position,
            signer: letter.signer,
            executor: letter.executor,
            number: letter.number || "________",
            date: letter.date ? formatDate(letter.date) : "________",
            phone: letter.phone || "—",
          };
          // Каждая строка ответа получает тот же формат абзаца, что и в бланке.
          const slot = xml.indexOf("{{body}}");
          const startP = xml.lastIndexOf("<w:p ", slot),
            endP = xml.indexOf("</w:p>", slot) + 6;
          const paragraph = xml.slice(startP, endP);
          const lines = letter.body.split(/\r\n?|\n/);
          const expanded =
            xml.slice(0, startP) +
            lines
              .map((line, i) => {
                fields["line" + i] = line;
                return paragraph.replace(
                  "<w:t>{{body}}",
                  '<w:t xml:space="preserve">{{line' + i + "}}",
                );
              })
              .join("") +
            xml.slice(endP);
          const content = expanded.replace(/\{\{(\w+)\}\}/g, (_, key) =>
            (fields[key] || "")
              .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
              .replaceAll("&", "&amp;")
              .replaceAll("<", "&lt;")
              .replaceAll(">", "&gt;")
              .replace(/\r\n?|\n/g, '</w:t><w:br/><w:t xml:space="preserve">'),
          );
          const body = new TextEncoder().encode(content);
          const delta = body.length - size,
            output = new Uint8Array(bytes.byteLength + delta);
          output.set(new Uint8Array(bytes, 0, start));
          output.set(body, start);
          output.set(new Uint8Array(bytes, directory), start + body.length);
          const out = new DataView(output.buffer);
          let crc = -1;
          for (const b of body) {
            crc ^= b;
            for (let bit = 0; bit < 8; bit++)
              crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
          }
          for (const pos of [local + 14, at + delta + 16]) {
            out.setUint32(pos, ~crc, true);
            out.setUint32(pos + 4, body.length, true);
            out.setUint32(pos + 8, body.length, true);
          }
          out.setUint32(end + delta + 16, directory + delta, true);
          return output.buffer;
        },
      };
    }
    at += 46 + nameLength + u16(at + 30) + u16(at + 32);
  }
  throw Error("Проверьте структуру шаблона Word.");
}
export async function loadTemplate(kind: RecommendationLetter["kind"]) {
  const response = await fetch("/templates/" + kind + ".docx");
  if (!response.ok) throw Error("Не удалось загрузить бланк.");
  return readTemplate(await response.arrayBuffer());
}
