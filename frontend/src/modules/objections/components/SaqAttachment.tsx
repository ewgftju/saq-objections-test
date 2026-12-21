import { useEffect, useState } from "react";
import { Button, Modal } from "../../../components/ui";

type Props = { name: string; source: File | string; remove?: () => void };

export function SaqAttachment({ name, source, remove }: Props) {
  const [objectUrl, setObjectUrl] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (typeof source === "string") return;
    const url = URL.createObjectURL(source);
    setObjectUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [source]);
  const href = typeof source === "string" ? source : objectUrl;
  const mime =
    typeof source === "string"
      ? /^data:([^;,]+)/i.exec(source)?.[1]
      : source.type;
  const image = mime === "image/jpeg" || mime === "image/png";
  const canView = image || mime === "text/plain" || mime === "application/pdf";
  const download = (
    <a href={href} download={name}>
      Скачать
    </a>
  );
  return (
    <>
      <div className="kv-upload">
        <span style={{ flex: 1, minWidth: 0 }}>{name}</span>
        {download}
        {canView && <Button onClick={() => setOpen(true)}>Просмотр</Button>}
        {remove && <Button onClick={remove}>Удалить</Button>}
      </div>
      {open && canView && (
        <Modal title={name} wide onClose={() => setOpen(false)}>
          {image ? (
            <img
              alt={name}
              src={href}
              style={{
                maxWidth: "100%",
                maxHeight: "65vh",
                objectFit: "contain",
              }}
            />
          ) : (
            <iframe
              title={name}
              src={href}
              sandbox={mime === "text/plain" ? "" : undefined}
              style={{ border: 0, width: "100%", height: "60vh" }}
            />
          )}
          <div className="dialog-actions">
            {download}
            <Button onClick={() => setOpen(false)}>Закрыть</Button>
          </div>
        </Modal>
      )}
    </>
  );
}
