import { FolderOpen, Search, ArrowUpDown, Filter, PanelRight, Download } from "lucide-react";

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
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm font-medium hover:bg-white transition-colors"
        style={{ color: "var(--col-text)" }}
        title="Open file (⌘O)"
      >
        <FolderOpen size={14} />
        Open
      </button>

      <div className="w-px h-5 mx-1" style={{ background: "var(--col-border)" }} />

      <button
        onClick={onSearch}
        disabled={!hasFile}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm hover:bg-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ color: "var(--col-text)" }}
        title="Search (⌘F)"
      >
        <Search size={14} />
        Search
      </button>

      <button
        onClick={onClearSort}
        disabled={!hasSort}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm hover:bg-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ color: "var(--col-text)" }}
        title={hasSort ? "Clear sort" : "Sort — click a column header"}
      >
        <ArrowUpDown size={14} />
        Sort
      </button>

      <button
        onClick={onFilter}
        disabled={!hasFile}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm hover:bg-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ color: "var(--col-text)" }}
        title="Filter"
      >
        <Filter size={14} />
        Filter
      </button>

      <button
        onClick={onToggleDetail}
        disabled={!hasFile}
        aria-pressed={isDetailOpen}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm hover:bg-white aria-pressed:bg-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ color: "var(--col-text)" }}
        title="Show the selected row's values in full (⌘I)"
      >
        <PanelRight size={14} />
        Details
      </button>

      <button
        onClick={onExport}
        disabled={!hasFile}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-sm hover:bg-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ color: "var(--col-text)" }}
        title="Save the rows shown to a new file (⌘E)"
      >
        <Download size={14} />
        Export
      </button>
    </div>
  );
}
