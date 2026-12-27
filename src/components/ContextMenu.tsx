import { useEffect, useLayoutEffect, useRef } from "react";

export interface ContextMenuItem {
  label: string;
  shortcut?: string;
  onSelect: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const menu = ref.current!;
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(0, Math.min(x, window.innerWidth - width - 4))}px`;
    menu.style.top = `${Math.max(0, Math.min(y, window.innerHeight - height - 4))}px`;
    menu.focus();
  }, [x, y]);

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
      className="fixed z-50 py-1 rounded-md border shadow-lg text-xs outline-none"
      style={{
        minWidth: "200px",
        fontFamily: "var(--font-sans)",
        background: "var(--col-bg)",
        borderColor: "var(--col-border2)",
        color: "var(--col-text)",
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          role="menuitem"
          onClick={() => {
            onClose();
            item.onSelect();
          }}
          className="flex w-full items-center justify-between gap-6 px-3 py-1 text-left outline-none hover:bg-blue-600 hover:text-white focus:bg-blue-600 focus:text-white"
        >
          {item.label}
          {item.shortcut && <span className="opacity-60">{item.shortcut}</span>}
        </button>
      ))}
    </div>
  );
}
