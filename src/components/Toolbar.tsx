import { FolderOpen, Search, ArrowUpDown, Filter, PanelRight, Download } from "lucide-react";
import { useText } from "../i18n";

interface ToolbarProps {
  onOpen: () => void;
  onSearch: () => void;
  onFilter: () => void;
  onClearSort: () => void;
  onToggleDetail: () => void;
  onExport: () => void;
  isDetailOpen: boolean;
  hasSort: boolean;
  hasFile: boolean;
}

export function Toolbar({
  onOpen,
  onSearch,
  onFilter,
  onClearSort,
  onToggleDetail,
  onExport,
  isDetailOpen,
  hasSort,
  hasFile,
}: ToolbarProps) {
  const t = useText().toolbar;
  return (
    <div
      className="flex items-center gap-1 px-2 border-b"
      style={{
        height: "var(--h-toolbar)",
        background: "var(--col-surface)",
        borderColor: "var(--col-border)",
      }}
    >
      <button
        onClick={onOpen}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm font-medium hover:bg-(--col-button-hover) transition-colors"
        style={{ color: "var(--col-text)" }}
        title={t.openHint}
      >
        <FolderOpen size={14} />
        {t.open}
      </button>

      <div className="w-px h-5 mx-1" style={{ background: "var(--col-border)" }} />

      <button
        onClick={onSearch}
        disabled={!hasFile}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm hover:bg-(--col-button-hover) transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ color: "var(--col-text)" }}
        title={t.searchHint}
      >
        <Search size={14} />
        {t.search}
      </button>

      <button
        onClick={onClearSort}
        disabled={!hasSort}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm hover:bg-(--col-button-hover) transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ color: "var(--col-text)" }}
        title={hasSort ? t.clearSortHint : t.sortHint}
      >
        <ArrowUpDown size={14} />
        {t.sort}
      </button>

      <button
        onClick={onFilter}
        disabled={!hasFile}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm hover:bg-(--col-button-hover) transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ color: "var(--col-text)" }}
        title={t.filter}
      >
        <Filter size={14} />
        {t.filter}
      </button>

      <button
        onClick={onToggleDetail}
        disabled={!hasFile}
        aria-pressed={isDetailOpen}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm hover:bg-(--col-button-hover) aria-pressed:bg-(--col-button-hover) transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ color: "var(--col-text)" }}
        title={t.detailsHint}
      >
        <PanelRight size={14} />
        {t.details}
      </button>

      <button
        onClick={onExport}
        disabled={!hasFile}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm hover:bg-(--col-button-hover) transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ color: "var(--col-text)" }}
        title={t.exportHint}
      >
        <Download size={14} />
        {t.export}
      </button>
    </div>
  );
}
