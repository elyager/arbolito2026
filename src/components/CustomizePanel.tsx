import { FormEvent, useState } from 'react';
import { Box, Gift, ImagePlus, Loader2, Plus, Search, Trash2, X } from 'lucide-react';
import { getCopy } from '../i18n';
import {
  searchSketchfabModels,
  type OrnamentGenerationStage,
  type SketchfabModelItem,
} from '../ornamentApi';
import {
  CustomOrnament,
  Locale,
  POLAROID_CAPTION_MAX_LENGTH,
  PolaroidFrameStyle,
  PolaroidPhoto,
} from '../types';

export type PanelTab = 'photos' | 'ornaments3d';

interface CustomizePanelProps {
  locale: Locale;
  tab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  polaroids: PolaroidPhoto[];
  selectedPolaroidId: string | null;
  onSelectPolaroid: (id: string | null) => void;
  onUpdatePolaroid: (id: string, patch: Partial<PolaroidPhoto>) => void;
  onDeletePolaroid: (id: string) => void;
  customOrnaments: CustomOrnament[];
  selectedOrnamentId: string | null;
  onSelectOrnament: (id: string | null) => void;
  onUpdateOrnament: (id: string, patch: Partial<CustomOrnament>) => void;
  onDeleteOrnament: (id: string) => void;
  ornamentGenStage: OrnamentGenerationStage | null;
  ornamentGenError: string | null;
  hasUsed2dTo3d: boolean;
  onTriggerUpload3d: () => void;
  importingSketchfabUid: string | null;
  onImportSketchfab: (item: SketchfabModelItem) => Promise<void>;
  photoCredits: number;
  onTriggerUpload: () => void;
  onOpenGiftModal: () => void;
  onClose: () => void;
}

const FRAME_SWATCHES: { id: PolaroidFrameStyle; color: string }[] = [
  { id: 'classic', color: '#fbfaf7' },
  { id: 'cream', color: '#f1eadc' },
  { id: 'linen', color: '#e3ded2' },
  { id: 'brass', color: '#c7a463' },
];

export function CustomizePanel({
  locale,
  tab,
  onTabChange,
  polaroids,
  selectedPolaroidId,
  onSelectPolaroid,
  onUpdatePolaroid,
  onDeletePolaroid,
  customOrnaments,
  selectedOrnamentId,
  onSelectOrnament,
  onUpdateOrnament,
  onDeleteOrnament,
  ornamentGenStage,
  ornamentGenError,
  hasUsed2dTo3d,
  onTriggerUpload3d,
  importingSketchfabUid,
  onImportSketchfab,
  photoCredits,
  onTriggerUpload,
  onOpenGiftModal,
  onClose,
}: CustomizePanelProps) {
  const t = getCopy(locale);
  const selectedPhoto = polaroids.find((p) => p.id === selectedPolaroidId) ?? null;
  const selectedOrnament = customOrnaments.find((o) => o.id === selectedOrnamentId) ?? null;

  const SF_PAGE_SIZE = 4;
  const [sfQuery, setSfQuery] = useState('');
  const [sfSubmittedQuery, setSfSubmittedQuery] = useState('');
  const [sfCharactersOnly, setSfCharactersOnly] = useState(false);
  const [sfResults, setSfResults] = useState<SketchfabModelItem[]>([]);
  const [sfVisibleCount, setSfVisibleCount] = useState(SF_PAGE_SIZE);
  const [sfNextCursor, setSfNextCursor] = useState<string | null>(null);
  const [sfSearching, setSfSearching] = useState(false);
  const [sfLoadingMore, setSfLoadingMore] = useState(false);
  const [sfError, setSfError] = useState<string | null>(null);

  const runSfSearch = async (q: string, charactersOnly: boolean) => {
    setSfSearching(true);
    setSfError(null);
    setSfSubmittedQuery(q);
    setSfVisibleCount(SF_PAGE_SIZE);
    try {
      const data = await searchSketchfabModels(q, null, { charactersOnly });
      setSfResults(data.results);
      setSfNextCursor(data.nextCursor);
    } catch (err) {
      setSfError(err instanceof Error ? err.message : t.sketchfabErrorToast);
      setSfResults([]);
      setSfNextCursor(null);
    } finally {
      setSfSearching(false);
    }
  };

  const handleSfSearch = async (e: FormEvent) => {
    e.preventDefault();
    const q = sfQuery.trim();
    if (!q || sfSearching) return;
    await runSfSearch(q, sfCharactersOnly);
  };

  const handleToggleSfCharactersOnly = () => {
    const next = !sfCharactersOnly;
    setSfCharactersOnly(next);
    const activeQuery = sfSubmittedQuery || sfQuery.trim();
    if (activeQuery && sfSubmittedQuery && !sfSearching) {
      void runSfSearch(activeQuery, next);
    }
  };

  const handleSfLoadMore = async () => {
    if (sfLoadingMore) return;
    // Reveal next 4 from already-fetched buffer first
    if (sfVisibleCount < sfResults.length) {
      setSfVisibleCount((prev) => prev + SF_PAGE_SIZE);
      return;
    }
    if (!sfSubmittedQuery || !sfNextCursor) return;
    setSfLoadingMore(true);
    setSfError(null);
    try {
      const data = await searchSketchfabModels(sfSubmittedQuery, sfNextCursor, {
        charactersOnly: sfCharactersOnly,
      });
      setSfResults((prev) => {
        const seen = new Set(prev.map((m) => m.uid));
        return [...prev, ...data.results.filter((m) => !seen.has(m.uid))];
      });
      setSfNextCursor(data.nextCursor);
      setSfVisibleCount((prev) => prev + SF_PAGE_SIZE);
    } catch (err) {
      setSfError(err instanceof Error ? err.message : t.sketchfabErrorToast);
    } finally {
      setSfLoadingMore(false);
    }
  };

  const visibleSfResults = sfResults.slice(0, sfVisibleCount);
  const hasMoreSfResults = sfVisibleCount < sfResults.length || Boolean(sfNextCursor);

  const stageLabel = ornamentGenStage
    ? {
        preparing: t.generating3dPreparing,
        uploading: t.generating3dUploading,
        starting: t.generating3dStarting,
        processing: t.generating3dProcessing,
        saving: t.generating3dSaving,
      }[ornamentGenStage]
    : null;

  return (
    <aside className="panel" aria-label={t.customizeTitle}>
      <div className="panel__header">
        <h2 className="panel__title">{t.customizeTitle}</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t.done}>
          <X size={18} />
        </button>
      </div>

      <div className="panel__tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'photos'}
          className={`tab-btn ${tab === 'photos' ? 'is-active' : ''}`}
          onClick={() => onTabChange('photos')}
        >
          {t.tabPhotos} ({polaroids.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'ornaments3d'}
          className={`tab-btn ${tab === 'ornaments3d' ? 'is-active' : ''}`}
          onClick={() => onTabChange('ornaments3d')}
        >
          {t.tabOrnaments3d} ({customOrnaments.length})
        </button>
      </div>

      <div className="panel__body">
        {tab === 'photos' && (
          <>
            {photoCredits > 0 ? (
              <>
                <button type="button" className="btn btn--spruce" onClick={onTriggerUpload}>
                  <ImagePlus size={17} />
                  <span>
                    {t.uploadPhotoBtn} ({photoCredits})
                  </span>
                </button>
                <p className="modal__sub" style={{ marginTop: -8 }}>
                  {t.uploadPhotoTip}
                </p>
              </>
            ) : (
              <>
                <p className="modal__sub" style={{ margin: 0 }}>
                  {t.photoLockedNotice}
                </p>
                <button type="button" className="btn btn--spruce" onClick={onOpenGiftModal}>
                  <Gift size={17} />
                  <span>{t.leaveGift}</span>
                </button>
              </>
            )}

            {selectedPhoto && (
              <div
                style={{
                  padding: 14,
                  borderRadius: 14,
                  border: '1px solid var(--spruce)',
                  background: '#ffffff',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <strong style={{ fontSize: 13 }}>{t.editPolaroidTitle}</strong>
                  <button
                    type="button"
                    className="btn btn--danger-ghost btn--sm"
                    onClick={() => onDeletePolaroid(selectedPhoto.id)}
                  >
                    <Trash2 size={14} />
                    <span>{t.deletePhoto}</span>
                  </button>
                </div>

                <label className="field">
                  <span className="field__label">
                    <span>{t.captionLabel}</span>
                    <span>
                      {selectedPhoto.caption.length}/{POLAROID_CAPTION_MAX_LENGTH}
                    </span>
                  </span>
                  <input
                    className="input"
                    value={selectedPhoto.caption}
                    maxLength={POLAROID_CAPTION_MAX_LENGTH}
                    placeholder={t.captionPlaceholder}
                    onChange={(e) =>
                      onUpdatePolaroid(selectedPhoto.id, {
                        caption: e.target.value.slice(0, POLAROID_CAPTION_MAX_LENGTH),
                      })
                    }
                  />
                </label>

                <div className="control-group">
                  <span className="control-label">{t.frameLabel}</span>
                  <div className="option-grid option-grid--4">
                    {FRAME_SWATCHES.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`opt-btn ${selectedPhoto.frameStyle === item.id ? 'is-selected' : ''}`}
                        onClick={() => onUpdatePolaroid(selectedPhoto.id, { frameStyle: item.id })}
                      >
                        <span className="swatch" style={{ background: item.color }} />
                        <span>{t.options.frame[item.id]}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {polaroids.length === 0 ? (
              <p className="modal__sub">{t.noPhotosYet}</p>
            ) : (
              <div className="polaroid-thumb-list">
                {polaroids.map((photo, idx) => (
                  <button
                    key={photo.id}
                    type="button"
                    className={`polaroid-thumb-row ${photo.id === selectedPolaroidId ? 'is-selected' : ''}`}
                    onClick={() => onSelectPolaroid(photo.id === selectedPolaroidId ? null : photo.id)}
                  >
                    <div className="polaroid-thumb-img">
                      <img src={photo.dataUrl} alt={photo.caption || `Polaroid ${idx + 1}`} />
                    </div>
                    <div className="polaroid-thumb-meta">
                      <div className="polaroid-thumb-caption">{photo.caption || `Polaroid #${idx + 1}`}</div>
                      <div className="polaroid-thumb-sub">
                        {t.options.frame[photo.frameStyle]} · {Math.round(photo.heightRatio * 100)}%
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'ornaments3d' && (
          <>
            <div className="control-group">
              <span className="control-label">{t.sketchfabLabel}</span>
              <form className="sf-search-form" onSubmit={handleSfSearch}>
                <input
                  type="search"
                  className="input sf-search-input"
                  value={sfQuery}
                  onChange={(e) => setSfQuery(e.target.value)}
                  placeholder={t.sketchfabPlaceholder}
                />
                <button
                  type="submit"
                  className="btn btn--spruce btn--sm sf-search-btn"
                  disabled={sfSearching || !sfQuery.trim()}
                  aria-label={t.sketchfabSearchBtn}
                >
                  {sfSearching ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
                </button>
              </form>

              <div className="sf-filter-row">
                <button
                  type="button"
                  className={`sf-filter-chip ${sfCharactersOnly ? 'is-active' : ''}`}
                  aria-pressed={sfCharactersOnly}
                  disabled={sfSearching}
                  onClick={handleToggleSfCharactersOnly}
                >
                  {t.sketchfabCharactersOnly}
                </button>
              </div>

              {sfError && (
                <p className="modal__sub" style={{ color: '#b43b3b', margin: 0, fontWeight: 500 }}>
                  {sfError}
                </p>
              )}

              {visibleSfResults.length > 0 && (
                <div className="sf-results-grid">
                  {visibleSfResults.map((item) => {
                    const isImporting = importingSketchfabUid === item.uid;
                    const sizeMb = item.glbSize ? `${(item.glbSize / (1024 * 1024)).toFixed(1)} MB` : null;
                    return (
                      <button
                        key={item.uid}
                        type="button"
                        className="sf-card"
                        disabled={importingSketchfabUid !== null}
                        onClick={() => void onImportSketchfab(item)}
                        title={`${item.name} — ${item.author}`}
                      >
                        <div className="sf-card__thumb">
                          {item.thumbUrl ? (
                            <img src={item.thumbUrl} alt={item.name} loading="lazy" />
                          ) : (
                            <Box size={20} style={{ opacity: 0.5 }} />
                          )}
                          <span className="sf-card__badge">
                            {isImporting ? <Loader2 size={13} className="spin" /> : <Plus size={13} />}
                          </span>
                        </div>
                        <div className="sf-card__meta">
                          <div className="sf-card__name">{item.name}</div>
                          <div className="sf-card__sub">
                            {isImporting
                              ? t.sketchfabImporting
                              : sizeMb
                                ? `${item.author} · ${sizeMb}`
                                : item.author}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {sfSubmittedQuery && !sfSearching && sfResults.length === 0 && !sfError && (
                <p className="modal__sub" style={{ margin: 0 }}>
                  {t.sketchfabNoResults}
                </p>
              )}

              {hasMoreSfResults && visibleSfResults.length > 0 && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  disabled={sfLoadingMore}
                  onClick={() => void handleSfLoadMore()}
                >
                  {sfLoadingMore ? <Loader2 size={14} className="spin" /> : null}
                  <span>{sfLoadingMore ? t.sketchfabSearching : t.sketchfabLoadMore}</span>
                </button>
              )}
            </div>

            <div className="control-group">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span className="control-label">{t.orGenerateLabel}</span>
                <span className="control-label" style={{ opacity: 0.85 }}>
                  {hasUsed2dTo3d ? '0/1' : '1/1'}
                </span>
              </div>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={ornamentGenStage !== null || hasUsed2dTo3d}
                onClick={onTriggerUpload3d}
              >
                {ornamentGenStage !== null ? (
                  <Loader2 size={17} className="spin" />
                ) : (
                  <Box size={17} />
                )}
                <span>
                  {stageLabel ?? (hasUsed2dTo3d ? t.upload3dLimitBtn : t.upload3dBtn)}
                </span>
              </button>
              <p className="modal__sub" style={{ margin: 0 }}>
                {hasUsed2dTo3d ? t.upload3dLimitReached : t.upload3dTip}
              </p>
            </div>

            {customOrnaments.some((o) => o.status === 'pending') && (
              <div className="ornament-bg-status" role="status" aria-live="polite">
                <Loader2 size={16} className="spin ornament-bg-status__icon" />
                <div className="ornament-bg-status__body">
                  <strong>{t.generating3dBgBannerTitle}</strong>
                  <span>{t.generating3dBgBannerSub}</span>
                </div>
              </div>
            )}

            {ornamentGenError && (
              <p
                className="modal__sub"
                style={{ color: '#b43b3b', marginTop: -4, fontWeight: 500 }}
              >
                {ornamentGenError}
              </p>
            )}

            {selectedOrnament && (
              <div
                style={{
                  padding: 14,
                  borderRadius: 14,
                  border: '1px solid var(--spruce)',
                  background: '#ffffff',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <strong style={{ fontSize: 13 }}>{t.editOrnament3dTitle}</strong>
                  <button
                    type="button"
                    className="btn btn--danger-ghost btn--sm"
                    onClick={() => onDeleteOrnament(selectedOrnament.id)}
                  >
                    <Trash2 size={14} />
                    <span>{t.deleteOrnament3d}</span>
                  </button>
                </div>

                <label className="field">
                  <span className="field__label">
                    <span>{t.ornamentNameLabel}</span>
                  </span>
                  <input
                    className="input"
                    value={selectedOrnament.name}
                    maxLength={32}
                    placeholder={t.ornamentNamePlaceholder}
                    onChange={(e) =>
                      onUpdateOrnament(selectedOrnament.id, {
                        name: e.target.value.slice(0, 32),
                      })
                    }
                  />
                </label>
              </div>
            )}

            {customOrnaments.length === 0 ? (
              <p className="modal__sub">{t.noOrnaments3dYet}</p>
            ) : (
              <div className="polaroid-thumb-list">
                {customOrnaments.map((ornament, idx) => {
                  const isPending = ornament.status === 'pending';
                  const isFailed = ornament.status === 'failed';
                  return (
                    <button
                      key={ornament.id}
                      type="button"
                      className={`polaroid-thumb-row ${ornament.id === selectedOrnamentId ? 'is-selected' : ''}`}
                      onClick={() => onSelectOrnament(ornament.id === selectedOrnamentId ? null : ornament.id)}
                    >
                      <div
                        className="polaroid-thumb-img"
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                      >
                        {ornament.thumbDataUrl ? (
                          <img src={ornament.thumbDataUrl} alt={ornament.name || `3D #${idx + 1}`} />
                        ) : (
                          <Box size={18} style={{ opacity: 0.65 }} />
                        )}
                      </div>
                      <div className="polaroid-thumb-meta">
                        <div className="polaroid-thumb-caption">{ornament.name || `3D #${idx + 1}`}</div>
                        <div
                          className="polaroid-thumb-sub"
                          style={
                            isFailed
                              ? { color: '#b43b3b' }
                              : isPending
                                ? { display: 'flex', alignItems: 'center', gap: 5 }
                                : undefined
                          }
                        >
                          {isPending ? (
                            <>
                              <Loader2 size={12} className="spin" />
                              <span>{t.generating3dBackground}</span>
                            </>
                          ) : isFailed ? (
                            <span>{ornament.error || t.ornament3dErrorToast}</span>
                          ) : (
                            <span>3D · {Math.round(ornament.heightRatio * 100)}%</span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
