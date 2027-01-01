import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { FileMetadata, ReadOptions } from "../types";
import { Button, Buttons, Choice, Dialog } from "./Dialog";
import { useText } from "../i18n";

interface ReadOptionsDialogProps {
  metadata: FileMetadata;
  current: ReadOptions;
  /** Whether a filter, a sort or a query's result is on screen. */
  losesView: boolean;
  onReload: (options: ReadOptions) => void;
  onClose: () => void;
}

const AUTO = "auto";
const OTHER = "other";

export function ReadOptionsDialog({
  metadata,
  current,
  losesView,
  onReload,
  onClose,
}: ReadOptionsDialogProps) {
  const text = useText();
  const t = text.options;
  const isListed = current.delimiter === null || current.delimiter in text.delimiters;
  const [encoding, setEncoding] = useState<string>(current.encoding ?? AUTO);
  const [delimiter, setDelimiter] = useState(isListed ? (current.delimiter ?? AUTO) : OTHER);
  const [other, setOther] = useState(isListed ? "" : current.delimiter!);
  const [header, setHeader] = useState(current.header);
  const [firstLine, setFirstLine] = useState(String(current.firstLine));

  // Saved right away: it is for files opened later, not for this one.
  const [defaultEncoding, setDefaultEncoding] = useState("utf-8");
  useEffect(() => {
    invoke<string | null>("get_default_encoding")
      .then((label) => label && setDefaultEncoding(label))
      .catch(console.error);
  }, []);
  const changeDefaultEncoding = (label: string) => {
    setDefaultEncoding(label);
    invoke("set_default_encoding", { encoding: label }).catch(console.error);
  };

  const line = Number(firstLine);
  const isValid =
    Number.isInteger(line) &&
    line > 0 &&
    // By character, so that one outside the BMP counts as one; a quote can't
    // separate values that may be quoted.
    (delimiter !== OTHER || ([...other].length === 1 && other !== '"'));

  const reload = () =>
    onReload({
      encoding: encoding === AUTO ? null : encoding,
      delimiter: delimiter === AUTO ? null : delimiter === OTHER ? other : delimiter,
      header,
      firstLine: line,
    });

  return (
    <Dialog label={t.title} onDismiss={onClose} onClosed={onClose}>
      <h2 className="mb-3 truncate text-sm font-semibold">{t.titleFor(metadata.filename)}</h2>
      <div className="grid grid-cols-[110px_1fr] items-center gap-y-2">
        <Choice
          label={t.encoding}
          value={encoding}
          onChange={setEncoding}
          choices={{
            [AUTO]: current.encoding === null ? t.detected(metadata.encoding) : t.detect,
            ...text.encodings,
          }}
        />
        <Choice
          label={t.delimiter}
          value={delimiter}
          onChange={setDelimiter}
          choices={{
            [AUTO]:
              current.delimiter === null
                ? t.detected(text.delimiters[metadata.delimiter] ?? metadata.delimiter)
                : t.detect,
            ...text.delimiters,
            [OTHER]: t.other,
          }}
        />
        {delimiter === OTHER && (
          <>
            <span />
            <input
              aria-label={t.otherDelimiter}
              placeholder={t.oneCharacter}
              value={other}
              onChange={(e) => setOther(e.target.value)}
              className="w-28 rounded-sm border px-1.5 py-0.5"
            />
          </>
        )}
        <label htmlFor="first-line">{t.firstLine}</label>
        <input
          id="first-line"
          type="number"
          min={1}
          value={firstLine}
          onChange={(e) => setFirstLine(e.target.value)}
          className="w-28 rounded-sm border px-1.5 py-0.5"
        />
        <label htmlFor="has-header">{t.header}</label>
        <label className="flex items-center gap-2">
          <input
            id="has-header"
            type="checkbox"
            checked={header}
            onChange={(e) => setHeader(e.target.checked)}
          />
          {t.headerHint}
        </label>
      </div>
      {losesView && (
        <p className="mt-3" style={{ color: "var(--col-warning)" }}>
          {t.losesView}
        </p>
      )}
      <Buttons>
        <Button onClick={onClose}>{text.cancel}</Button>
        <Button primary disabled={!isValid} onClick={reload}>
          {text.reload}
        </Button>
      </Buttons>
      <div className="mt-4 border-t pt-3" style={{ borderColor: "var(--col-border)" }}>
        <p className="mb-2" style={{ color: "var(--col-text2)" }}>
          {t.defaultHint}
        </p>
        <div className="grid grid-cols-[110px_1fr] items-center">
          <Choice
            label={t.defaultEncoding}
            value={defaultEncoding}
            onChange={changeDefaultEncoding}
            choices={text.encodings}
          />
        </div>
      </div>
    </Dialog>
  );
}
