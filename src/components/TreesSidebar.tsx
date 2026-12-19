import { Gift, KeyRound, Plus, Trash2, TreePine, User, X } from 'lucide-react';
import { getCopy } from '../i18n';
import type { SavedTreeSummary } from '../storage';
import type { Locale } from '../types';

interface TreesSidebarProps {
  locale: Locale;
  trees: SavedTreeSummary[];
  activeCode: string | null;
  loadingCode: string | null;
  onSelectTree: (code: string) => void;
  onRemoveTree: (code: string) => void;
  onCreateTree: () => void;
  onJoinWithCode: () => void;
  onClose: () => void;
}

export function TreesSidebar({
  locale,
  trees,
  activeCode,
  loadingCode,
  onSelectTree,
  onRemoveTree,
  onCreateTree,
  onJoinWithCode,
  onClose,
}: TreesSidebarProps) {
  const t = getCopy(locale);

  return (
    <div
      className="sidebar-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="trees-sidebar" aria-label={t.treesSidebarTitle}>
        <div className="trees-sidebar__header">
          <div className="trees-sidebar__heading">
            <TreePine size={18} className="trees-sidebar__heading-icon" />
            <h2 className="panel__title">{t.treesSidebarTitle}</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label={t.done}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="trees-sidebar__body">
          {trees.length === 0 ? (
            <div className="trees-sidebar__empty">
              <div className="trees-sidebar__empty-icon">
                <TreePine size={22} />
              </div>
              <p>{t.treesSidebarEmpty}</p>
            </div>
          ) : (
            <div className="trees-sidebar__list">
              {trees.map((entry) => {
                const isActive = activeCode === entry.code;
                const isLoading = loadingCode === entry.code;
                const roleLabel =
                  entry.role === 'created' ? t.treesSidebarCreated : t.treesSidebarInvited;

                return (
                  <div
                    key={entry.code}
                    className={`tree-list-item${isActive ? ' is-active' : ''}${isLoading ? ' is-loading' : ''}`}
                  >
                    <button
                      type="button"
                      className="tree-list-item__main"
                      disabled={isLoading}
                      onClick={() => onSelectTree(entry.code)}
                    >
                      <span className="tree-list-item__avatar" aria-hidden="true">
                        <TreePine size={17} />
                      </span>
                      <span className="tree-list-item__content">
                        <span className="tree-list-item__top">
                          <span className="tree-list-item__name">{entry.name}</span>
                          {isActive && (
                            <span className="tree-list-item__badge tree-list-item__badge--active">
                              {t.treesSidebarActive}
                            </span>
                          )}
                        </span>
                        <span className="tree-list-item__meta">
                          <span className="tree-list-item__code">{entry.code}</span>
                          <span aria-hidden="true">·</span>
                          <span>{roleLabel}</span>
                        </span>
                        {(entry.memberName || entry.giftCount > 0) && (
                          <span className="tree-list-item__stats">
                            {entry.memberName && (
                              <span className="tree-list-item__stat">
                                <User size={11} />
                                <span>{entry.memberName}</span>
                              </span>
                            )}
                            {entry.giftCount > 0 && (
                              <span className="tree-list-item__stat">
                                <Gift size={11} />
                                <span>{t.giftsCount(entry.giftCount)}</span>
                              </span>
                            )}
                          </span>
                        )}
                      </span>
                    </button>

                    <button
                      type="button"
                      className="tree-list-item__remove"
                      aria-label={t.treesSidebarRemove}
                      title={t.treesSidebarRemove}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveTree(entry.code);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="trees-sidebar__footer">
          <button
            type="button"
            className="btn btn--spruce btn--sm"
            style={{ width: '100%' }}
            onClick={() => {
              onClose();
              onCreateTree();
            }}
          >
            <Plus size={15} />
            <span>{t.treesSidebarCreate}</span>
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            style={{ width: '100%' }}
            onClick={() => {
              onClose();
              onJoinWithCode();
            }}
          >
            <KeyRound size={14} />
            <span>{t.treesSidebarJoin}</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
