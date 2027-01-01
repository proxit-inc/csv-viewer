import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

interface DialogProps {
  label: string;
  /** Esc was pressed; the parent decides whether to close. */
  onDismiss: () => void;
  /** The browser closed it anyway. */
  onClosed: () => void;
  children: ReactNode;
}

/** A modal dialog; useKeyboardShortcuts is off while one is open. */
export function Dialog({ label, onDismiss, onClosed, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onDismiss();
      }}
      // A browser may close it on a second Esc without asking.
      onClose={() => !ref.current?.open && onClosed()}
      className="m-auto w-[420px] rounded-md border p-4 text-xs shadow-lg backdrop:bg-black/20"
      style={{
        background: "var(--col-bg)",
        borderColor: "var(--col-border2)",
        color: "var(--col-text)",
      }}
    >
      {children}
    </dialog>
  );
}

export function Choice<T extends string>({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: T;
  choices: Partial<Record<T, string>>;
  onChange: (value: T) => void;
}) {
  return (
    <>
      <span>{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="min-w-0 rounded-sm border px-1.5 py-0.5"
      >
        {Object.entries<string | undefined>(choices).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </>
  );
}

export const Buttons = ({ children }: { children: ReactNode }) => (
  <div className="mt-4 flex justify-end gap-2">{children}</div>
);

export function Button({
  primary,
  ...props
}: { primary?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`rounded-sm border px-3 py-1 disabled:opacity-40 ${
        primary
          ? "border-transparent bg-blue-600 text-white enabled:hover:bg-blue-700"
          : "enabled:hover:bg-(--col-hover)"
      }`}
    />
  );
}
