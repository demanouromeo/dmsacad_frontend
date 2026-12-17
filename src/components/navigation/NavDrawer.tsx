import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronRight, LayoutGrid, X } from "lucide-react";
import { useAuth } from "../../auth/useAuth";
import { useLanguage } from "../../i18n/useLanguage";
import { navDrawerTranslations } from "../../i18n/translations";
import SearchInput from "../sharedcomp/SearchInput";
import { buildNavTree, type NavNode } from "./navTree";

// Keeps a node when it (or any descendant) matches; a matching descendant keeps its ancestors.
const filterTree = (nodes: NavNode[], query: string): NavNode[] =>
  nodes.flatMap((node) => {
    if (node.label.toLowerCase().includes(query)) {
      return [node];
    }
    const children = node.children ? filterTree(node.children, query) : [];
    return children.length > 0 ? [{ ...node, children }] : [];
  });

interface NavItemProps {
  node: NavNode;
  depth: number;
  pathname: string;
  expanded: Set<string>;
  currentGroupIds: Set<string>;
  forceExpand: boolean;
  onToggle: (id: string) => void;
  onNavigate: () => void;
  expandLabel: string;
  collapseLabel: string;
}

const NavItem = ({ node, depth, pathname, expanded, currentGroupIds, forceExpand, onToggle, onNavigate, expandLabel, collapseLabel }: NavItemProps) => {
  const hasChildren = (node.children?.length ?? 0) > 0;
  const isOpen = hasChildren && (forceExpand || expanded.has(node.id) !== currentGroupIds.has(node.id));
  const isActive = pathname === node.to;
  return (
    <li>
      <div
        className={`flex items-center rounded-xl ${isActive ? "bg-primary/10 text-primary" : "hover:bg-base-200"}`}
        style={{ marginLeft: depth * 12 }}
      >
        <Link to={node.to} onClick={onNavigate} className="flex items-center gap-3 grow min-w-0 px-3 py-2.5">
          <img src={node.icon} alt="" className={`object-contain shrink-0 ${depth === 0 ? "w-6 h-6" : "w-5 h-5"}`} />
          <span className={`truncate ${depth === 0 ? "font-medium" : "text-sm"}`}>{node.label}</span>
        </Link>
        {hasChildren && (
          <button
            type="button"
            className="btn btn-ghost btn-xs btn-circle mr-2 shrink-0"
            onClick={() => onToggle(node.id)}
            aria-expanded={isOpen}
            aria-label={isOpen ? collapseLabel : expandLabel}
            title={isOpen ? collapseLabel : expandLabel}
          >
            <ChevronRight className={`w-4 h-4 transition-transform ${isOpen ? "rotate-90" : ""}`} />
          </button>
        )}
      </div>
      {isOpen && (
        <ul className="mt-1 space-y-1">
          {node.children!.map((child) => (
            <NavItem
              key={child.id}
              node={child}
              depth={depth + 1}
              pathname={pathname}
              expanded={expanded}
              currentGroupIds={currentGroupIds}
              forceExpand={forceExpand}
              onToggle={onToggle}
              onNavigate={onNavigate}
              expandLabel={expandLabel}
              collapseLabel={collapseLabel}
            />
          ))}
        </ul>
      )}
    </li>
  );
};

// Floating "show menus" button (left of the assistant's button, same line) that opens a left drawer
// listing every menu the role can reach, with sub-menus. Hidden on the dashboards, which already show
// every menu. The drawer sits below the top banner and doesn't cover the page: an invisible layer
// behind it catches outside clicks to close it.
const NavDrawer = () => {
  const { authPayload } = useAuth();
  const [language] = useLanguage();
  const t = navDrawerTranslations[language];
  const { pathname } = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const role = authPayload?.role;
  const tree = useMemo(() => buildNavTree(role, language), [role, language]);
  const normalizedQuery = query.trim().toLowerCase();
  const visibleTree = normalizedQuery === "" ? tree : filterTree(tree, normalizedQuery);

  const close = () => {
    setIsOpen(false);
    setQuery("");
  };

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  // Groups containing the current page are shown unfolded (derived, not stored).
  const currentGroupIds = useMemo(() => {
    const ids = new Set<string>();
    const visit = (nodes: NavNode[]): boolean =>
      nodes.some((node) => {
        const inChildren = node.children ? visit(node.children) : false;
        if (inChildren) {
          ids.add(node.id);
        }
        return inChildren || pathname === node.to;
      });
    visit(tree);
    return ids;
  }, [tree, pathname]);

  const onDashboard = pathname === "/dashboard" || pathname === "/parent/dashboard";
  if (onDashboard || tree.length === 0) {
    return null;
  }

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });

  return (
    <>
      <button
        type="button"
        className="fixed z-50 btn btn-circle btn-lg border border-base-content/10 bg-base-100/80 backdrop-blur-md shadow-lg hover:scale-110 transition-transform duration-300 bottom-[calc(1.5rem+var(--safe-bottom))] right-[calc(6.25rem+var(--safe-right))]"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={t.showMenus}
        title={t.showMenus}
      >
        <LayoutGrid className="w-6 h-6" />
      </button>
      {isOpen && (
        <>
          <div className="fixed inset-0 z-[55]" onClick={close} aria-hidden="true" />
          <aside
            className="fixed left-0 bottom-0 top-[calc(4rem+var(--safe-top))] z-[56] w-72 max-w-[85vw] bg-base-100 border-r border-base-content/10 shadow-2xl flex flex-col"
            role="dialog"
            aria-label={t.title}
          >
            <div className="flex items-center gap-2 p-3 border-b border-base-content/10">
              <SearchInput value={query} onChange={setQuery} placeholder={t.searchPlaceholder} className="grow input-sm" />
              <button type="button" className="btn btn-ghost btn-sm btn-circle" onClick={close} aria-label={t.close} title={t.close}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="grow overflow-y-auto p-2">
              {visibleTree.length === 0 ? (
                <p className="opacity-60 text-center py-8 text-sm">{t.noResults}</p>
              ) : (
                <ul className="space-y-1">
                  {visibleTree.map((node) => (
                    <NavItem
                      key={node.id}
                      node={node}
                      depth={0}
                      pathname={pathname}
                      expanded={expanded}
                      currentGroupIds={currentGroupIds}
                      forceExpand={normalizedQuery !== ""}
                      onToggle={toggle}
                      onNavigate={close}
                      expandLabel={t.expand}
                      collapseLabel={t.collapse}
                    />
                  ))}
                </ul>
              )}
            </nav>
          </aside>
        </>
      )}
    </>
  );
};

export default NavDrawer;
