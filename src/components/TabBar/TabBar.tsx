import { useState } from "react";
import { Plus } from "lucide-react";
import { ContextMenu } from "../ContextMenu";
import { Tab } from "./Tab";
import { useText } from "../../i18n";

interface TabItem {
  id: string;
  filename: string;
  filePath: string;
  errorMessage?: string | null;
}

interface TabBarProps {
  tabs: TabItem[];
  activeTabId: string | null;
  onSwitch: (id: string) => void;
  onClose: (id: string) => void;
  onAdd: () => void;
  onShowInFinder: (path: string) => void;
}

export function TabBar({
  tabs,
  activeTabId,
  onSwitch,
  onClose,
  onAdd,
  onShowInFinder,
}: TabBarProps) {
  const t = useText().tabs;
  const [menu, setMenu] = useState<{ tab: TabItem; x: number; y: number } | null>(null);
  return (
    <div
      className="flex items-end overflow-x-auto border-b"
      style={{
        height: "var(--h-tab)",
        background: "var(--col-surface)",
        borderColor: "var(--col-border)",
        scrollbarWidth: "none",
      }}
    >
      {tabs.map((tab) => (
        <Tab
          key={tab.id}
          id={tab.id}
          filename={tab.filename}
          filePath={tab.filePath}
          isActive={tab.id === activeTabId}
          errorMessage={tab.errorMessage}
          onSwitch={() => onSwitch(tab.id)}
          onClose={() => onClose(tab.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ tab, x: e.clientX, y: e.clientY });
          }}
        />
      ))}

      <button
        onClick={onAdd}
        className="flex items-center justify-center w-8 h-6 shrink-0 rounded-sm hover:bg-(--col-hover) transition-colors self-center ml-1"
        style={{ color: "var(--col-text3)" }}
        title={t.open}
      >
        <Plus size={14} />
      </button>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={[
            { label: t.showInFinder, onSelect: () => onShowInFinder(menu.tab.filePath) },
            {
              label: t.copyPath,
              onSelect: () =>
                void navigator.clipboard.writeText(menu.tab.filePath).catch(console.error),
            },
            { label: t.close, separated: true, onSelect: () => onClose(menu.tab.id) },
          ]}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
