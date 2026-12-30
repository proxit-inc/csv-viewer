import { NoticeBar } from "./NoticeBar";
import { useText } from "../i18n";

interface LargeFileNoticeProps {
  totalRows: number;
  onClose: () => void;
  onDismiss: () => void;
}

export function LargeFileNotice({ totalRows, onClose, onDismiss }: LargeFileNoticeProps) {
  const t = useText().notices;
  return (
    <NoticeBar tone="warning" message={t.largeFile(totalRows)} onDismiss={onDismiss}>
      <button onClick={onClose} className="underline shrink-0">
        {t.closeFile}
      </button>
    </NoticeBar>
  );
}
