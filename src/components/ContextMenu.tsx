import { useEffect, useLayoutEffect, useRef } from "react";

export interface ContextMenuItem {
  label: string;
  /** Shown on the right: a key, or a count. */
  shortcut?: string;
  /** Draws a line above the item. */
  separated?: boolean;
  onSelect: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  title?: string;
  /** A line under the items, or in their place. */
  note?: string;
  onClose: () => void;
}

export function ContextMenu({ x, y, items, title, note, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const menu = ref.current!;
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(0, Math.min(x, window.innerWidth - width - 4))}px`;
    menu.style.top = `${Math.max(0, Math.min(y, window.innerHeight - height - 4))}px`;
    menu.focus();
    // The size changes when items arrive later.
  }, [x, y, items.length, note]);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    const close = (e: Event) => {
      if (!(e.target instanceof Node && ref.current?.contains(e.target))) onCloseRef.current();
    };
    const events = ["mousedown", "wheel", "resize", "blur"];
    events.forEach((name) => window.addEventListener(name, close));
    return () => events.forEach((name) => window.removeEventListener(name, close));
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      // Keeps the same Esc from also closing the search bar.
      e.stopPropagation();
      onClose();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const buttons = [...ref.current!.querySelectorAll("button")];
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        e.key === "ArrowDown" ? current + 1 : (current === -1 ? buttons.length : current) - 1;
      buttons[(next + buttons.length) % buttons.length].focus();
    }
  };

  return (
    <div
      ref={ref}
      role="menu"
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={title}
      className="fixed z-50 flex flex-col py-1 rounded-md border shadow-lg text-xs outline-none"
      style={{
        minWidth: "200px",
        maxWidth: "360px",
        maxHeight: "min(360px, calc(100vh - 8px))",
        fontFamily: "var(--font-sans)",
        background: "var(--col-bg)",
        borderColor: "var(--col-border2)",
        color: "var(--col-text)",
      }}
    >
      {title && (
        <div className="shrink-0 truncate px-3 py-1 font-semibold" title={title}>
          {title}
        </div>
      )}
      <div className="overflow-y-auto">
        {items.map((item, index) => (
          <div
            key={index}
            className={item.separated ? "mt-1 border-t pt-1" : undefined}
            style={{ borderColor: "var(--col-border)" }}
          >
            <button
              role="menuitem"
              onClick={() => {
                onClose();
                item.onSelect();
              }}
              className="flex w-full items-center justify-between gap-6 px-3 py-1 text-left outline-none hover:bg-blue-600 hover:text-white focus:bg-blue-600 focus:text-white"
            >
              <span className="truncate" title={item.label}>
                {item.label}
              </span>
              {item.shortcut && <span className="shrink-0 opacity-60">{item.shortcut}</span>}
            </button>
          </div>
        ))}
      </div>
      {note && (
        <div className="shrink-0 px-3 py-1" style={{ color: "var(--col-text3)" }}>
          {note}
        </div>
      )}
    </div>
  );
}
