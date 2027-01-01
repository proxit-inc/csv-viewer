import { useState } from "react";
import { ContextMenu } from "./ContextMenu";
import { useText } from "../i18n";

interface HiddenColumnsProps {
  columns: string[];
  hidden: number[];
  onShow: (column: number) => void;
  onShowAll: () => void;
}

/** How many columns are hidden, and a menu to bring them back. */
export function HiddenColumns({ columns, hidden, onShow, onShowAll }: HiddenColumnsProps) {
  const t = useText().hiddenColumns;
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  if (hidden.length === 0) return null;
  return (
    <>
      <button
        aria-haspopup="menu"
        className="shrink-0 underline"
        onClick={(e) => {
          const { left, bottom } = e.currentTarget.getBoundingClientRect();
          setMenu({ x: left, y: bottom + 2 });
        }}
      >
        {t.count(hidden.length)}
      </button>
      {menu && (
        <ContextMenu
          {...menu}
          title={t.title}
          onClose={() => setMenu(null)}
          items={[
            { label: t.showAll, onSelect: onShowAll },
            ...hidden.map((column, i) => ({
              label: columns[column],
              separated: i === 0,
              onSelect: () => onShow(column),
            })),
          ]}
        />
      )}
    </>
  );
}
