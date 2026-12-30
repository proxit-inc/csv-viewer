import { useState } from "react";
import { NoticeBar } from "./NoticeBar";
import { ENCODING_OPTIONS } from "../types";
import { useText } from "../i18n";

interface EncodingNoticeProps {
  currentEncoding: string;
  wasOverridden: boolean;
  onReload: (label: string) => void;
  onDismiss: () => void;
}

export function EncodingNotice({
  currentEncoding,
  wasOverridden,
  onReload,
  onDismiss,
}: EncodingNoticeProps) {
  const t = useText();
  const initial = ENCODING_OPTIONS.find((o) => o.name === currentEncoding)?.label ?? "utf-8";
  const [selected, setSelected] = useState<string>(initial);

  const message = wasOverridden
    ? t.notices.encodingChosen(currentEncoding)
    : t.notices.encodingUncertain(currentEncoding);

  return (
    <NoticeBar tone="warning" message={message} onDismiss={onDismiss}>
      <span>{t.notices.reopenAs}</span>
      <select
        value={selected}
        onChange={(e) => setSelected(e.target.value)}
        className="text-xs px-1 py-0.5 border rounded-sm"
        style={{ background: "var(--col-bg)", borderColor: "var(--col-border)" }}
      >
        {ENCODING_OPTIONS.map((opt) => (
          <option key={opt.label} value={opt.label}>
            {t.encodings[opt.label]}
          </option>
        ))}
      </select>
      <button onClick={() => onReload(selected)} className="underline shrink-0">
        {t.reload}
      </button>
    </NoticeBar>
  );
}
