import type { ReactNode } from "react";
import { useText } from "../i18n";

interface NoticeBarProps {
  tone: "warning" | "error";
  message: ReactNode;
  children?: ReactNode;
  onDismiss?: () => void;
}

const TONE_STYLES: Record<
  NoticeBarProps["tone"],
  { background: string; borderColor: string; color: string }
> = {
  warning: {
    background: "var(--col-warning-bg)",
    borderColor: "var(--col-warning-border)",
    color: "var(--col-warning)",
  },
  error: {
    background: "var(--col-error-bg)",
    borderColor: "var(--col-error-border)",
    color: "var(--col-error)",
  },
};

export function NoticeBar({ tone, message, children, onDismiss }: NoticeBarProps) {
  const t = useText();
  return (
    <div
      className="flex items-center justify-between gap-3 px-3 py-2 text-xs border-b shrink-0"
      style={TONE_STYLES[tone]}
    >
      <span className="flex items-center gap-2 flex-wrap">
        <span>{message}</span>
        {children}
      </span>
      {onDismiss && (
        <button onClick={onDismiss} className="ml-4 underline shrink-0">
          {t.dismiss}
        </button>
      )}
    </div>
  );
}
