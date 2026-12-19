import { ChangeEvent, ComponentType, DragEvent, lazy, LazyExoticComponent, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronUp,
  Gift,
  HelpCircle,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  MoreHorizontal,
  PanelLeft,
  Share2,
  SkipForward,
  Sparkles,
  Vibrate,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { PanelTab } from './components/CustomizePanel';
const CustomizePanel = lazy(() =>
  import('./components/CustomizePanel').then((m) => ({ default: m.CustomizePanel }))
);
const TreesSidebar = lazy(() =>
  import('./components/TreesSidebar').then((m) => ({ default: m.TreesSidebar }))
);
type ModalsModule = typeof import('./components/Modals');
const lazyModal = <K extends keyof ModalsModule>(key: K) =>
  lazy(() =>
    import('./components/Modals').then((m) => ({ default: m[key] as ComponentType<any> }))
  ) as unknown as LazyExoticComponent<ModalsModule[K]>;

const CreateTreeModal = lazyModal('CreateTreeModal');
const ConfirmOrnament3dModal = lazyModal('ConfirmOrnament3dModal');
const EnterCodeModal = lazyModal('EnterCodeModal');
const HelpModal = lazyModal('HelpModal');
const InspectGiftModal = lazyModal('InspectGiftModal');
const JoinMemberModal = lazyModal('JoinMemberModal');
const LeaveGiftModal = lazyModal('LeaveGiftModal');
const MyKeyModal = lazyModal('MyKeyModal');
const PolaroidLightbox = lazyModal('PolaroidLightbox');
const ShareModal = lazyModal('ShareModal');
import {
  formatLanguageOption,
  getCopy,
  isRtlLocale,
  isValidLocale,
  LANGUAGES,
  loadLocale,
} from './i18n';
import type { TreeStageHandle } from './scene/TreeStage';
import { MusicTrack, sound } from './sound';

const TreeStage = lazy(() => import('./scene/TreeStage'));
import {
  clearMemberSession,
  loadMemberSession,
  MemberSession,
  normalizePersonName,
  parseUnlockFromUrl,
  saveMemberSession,
} from './giftCrypto';
import {
  cleanupLegacyLocalTrees,
  createEmptyTree,
  createTestTree,
  generateTreeCode,
  getDaysUntilChristmas,
  getOrCreateUserId,
  hasReached2dTo3dLimit,
  listSavedTrees,
  loadPhotoCredits,
  loadTree,
  processImageFile,
  record2dTo3dUsage,
  refund2dTo3dUsage,
  removeSavedTree,
  SavedTreeSummary,
  savePhotoCredits,
  saveTree,
  upsertSavedTree,
} from './storage';
import type { OrnamentGenerationStage, SketchfabModelItem } from './ornamentApi';
const loadOrnamentApi = () => import('./ornamentApi');
import {
  CustomOrnament,
  DEFAULT_POLAROID_SCALE,
  DEFAULT_TREE_CONFIG,
  GiftItem,
  Locale,
  POLAROID_CAPTION_MAX_LENGTH,
  PolaroidPhoto,
  TreeMember,
  TreeRecord,
} from './types';

type ViewMode = 'home' | 'tree';

const LOCALE_STORAGE_KEY = 'noel-locale';

export function App() {
  const [locale, setLocale] = useState<Locale>('es');
  const handleLocaleChange = useCallback((next: Locale) => {
    void loadLocale(next).then(() => {
      try {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      setLocale(next);
    });
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (saved && saved !== 'es' && isValidLocale(saved)) {
        void loadLocale(saved).then(() => setLocale(saved));
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const [view, setView] = useState<ViewMode>('home');
  const [tree, setTree] = useState<TreeRecord>(() => {
    cleanupLegacyLocalTrees();
    const params = new URLSearchParams(window.location.search);
    const demoGiftsParam = Number(params.get('demoGifts'));
    const demoOrnamentsParam = Number(params.get('demoOrnaments'));
    const demoModelParam = params.get('demoModel') || '';
    if (
      (Number.isFinite(demoGiftsParam) && demoGiftsParam > 0) ||
      (Number.isFinite(demoOrnamentsParam) && demoOrnamentsParam > 0)
    ) {
      return createEmptyTree(
        Number.isFinite(demoGiftsParam) && demoGiftsParam > 0 ? Math.min(250, Math.round(demoGiftsParam)) : 0,
        Number.isFinite(demoOrnamentsParam) && demoOrnamentsParam > 0
          ? Math.min(200, Math.round(demoOrnamentsParam))
          : 0,
        demoModelParam
      );
    }
    const code = params.get('code');
    if (code) {
      const existing = loadTree(code);
      if (existing) return existing;
    }
    return createEmptyTree();
  });

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = isRtlLocale(locale) ? 'rtl' : 'ltr';
    const copy = getCopy(locale);
    document.title =
      view === 'tree' && tree.name
        ? `${tree.name} — ${copy.heroTitle}`
        : `Navidad — ${copy.heroTitle}`;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute('content', copy.heroLede);
    }
  }, [locale, view, tree.name]);

  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>('ornaments3d');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [savedTrees, setSavedTrees] = useState<SavedTreeSummary[]>(() => listSavedTrees());
  const [switchingTreeCode, setSwitchingTreeCode] = useState<string | null>(null);
  const [topMenuOpen, setTopMenuOpen] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [selectedPolaroidId, setSelectedPolaroidId] = useState<string | null>(null);
  const [selectedOrnamentId, setSelectedOrnamentId] = useState<string | null>(null);
  const [ornamentGenStage, setOrnamentGenStage] = useState<OrnamentGenerationStage | null>(null);
  const [ornamentGenError, setOrnamentGenError] = useState<string | null>(null);
  const [pendingOrnamentUpload, setPendingOrnamentUpload] = useState<{
    file: File;
    previewUrl: string;
    name: string;
  } | null>(null);
  const [hasUsed2dTo3d, setHasUsed2dTo3d] = useState<boolean>(() => hasReached2dTo3dLimit());
  const [importingSketchfabUid, setImportingSketchfabUid] = useState<string | null>(null);
  const [zoomedPolaroidId, setZoomedPolaroidId] = useState<string | null>(null);
  const [selectedGift, setSelectedGift] = useState<GiftItem | null>(null);
  const [previewUnlocked, setPreviewUnlocked] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEnterModal, setShowEnterModal] = useState(false);
  const [enterError, setEnterError] = useState<string | null>(null);
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showMyKeyModal, setShowMyKeyModal] = useState(false);
  const [memberSession, setMemberSession] = useState<MemberSession | null>(() =>
    loadMemberSession(tree.code)
  );

  const [soundEnabled, setSoundEnabled] = useState(false);
  const [soundVolume, setSoundVolume] = useState(0);
  const [currentTrack, setCurrentTrack] = useState<MusicTrack | null>(null);
  const isMobileDevice =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    (/iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent) ||
      (navigator.maxTouchPoints > 0 &&
        (window.matchMedia?.('(any-pointer: coarse)').matches ?? false)));
  const supportsMotionPermission =
    isMobileDevice &&
    typeof DeviceMotionEvent !== 'undefined' &&
    typeof (DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> })
      .requestPermission === 'function';
  const [shakeEnabled, setShakeEnabled] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [stageMounted, setStageMounted] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return Boolean(
      params.get('code') ||
        params.get('testTree') === '1' ||
        params.get('demoGifts') ||
        params.get('demoOrnaments')
    );
  });

  useEffect(() => {
    if (view === 'tree' && !stageMounted) {
      setStageMounted(true);
    }
  }, [view, stageMounted]);

  useEffect(() => {
    if (stageMounted) return;
    let cancelled = false;
    const mount = () => {
      if (!cancelled) setStageMounted(true);
    };
    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'pointermove',
      'touchstart',
      'wheel',
      'keydown',
    ];
    for (const ev of events) {
      window.addEventListener(ev, mount, { once: true, passive: true });
    }
    const timer = window.setTimeout(mount, 5500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      for (const ev of events) {
        window.removeEventListener(ev, mount);
      }
    };
  }, [stageMounted]);
  const [photoCredits, setPhotoCredits] = useState<number>(() => loadPhotoCredits(tree.code));
  const [isInsideGlobe, setIsInsideGlobe] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('cam') === 'polaroid' || params.get('inside') === '1';
  });

  const stageRef = useRef<TreeStageHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ornament3dInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const lastSyncedTreeJsonRef = useRef<string>('');

  const t = getCopy(locale);
  const pickUi = (map: Partial<Record<Locale, string>>, fallback: string) => map[locale] ?? fallback;
  const menuLabel = locale === 'es' ? 'Menú' : 'Menu';
  const hideLabel = pickUi({ es: 'Ocultar', pt: 'Ocultar', fr: 'Masquer', de: 'Ausblenden', it: 'Nascondi' }, 'Hide');
  const showMenuLabel = pickUi({ es: 'Mostrar menú', pt: 'Mostrar menu', fr: 'Afficher le menu', de: 'Menü anzeigen', it: 'Mostra menu' }, 'Show menu');
  const hideMenuLabel = pickUi({ es: 'Ocultar menú', pt: 'Ocultar menu', fr: 'Masquer le menu', de: 'Menü ausblenden', it: 'Nascondi menu' }, 'Hide menu');
  const enableShakeLabel = pickUi({ es: 'Activar agitar', pt: 'Ativar agitar', fr: 'Activer secousse', de: 'Schütteln aktivieren', it: 'Attiva scuotimento' }, 'Enable shake');
  const shakeBtnLabel = pickUi({ es: 'Agitar', pt: 'Agitar', fr: 'Secouer', de: 'Schütteln', it: 'Scuoti' }, 'Shake');
  const shakeEnabledToast = pickUi({ es: 'Agitar activado', pt: 'Agitar ativado', fr: 'Secousse activée', de: 'Schütteln aktiviert', it: 'Scuotimento attivo' }, 'Shake enabled');
  const editOrnamentLabel = pickUi({ es: 'Editar', pt: 'Editar', fr: 'Modifier', de: 'Bearbeiten', it: 'Modifica' }, 'Edit');

  useEffect(() => {
    if (view === 'tree') {
      setTopMenuOpen(false);
    }
  }, [view]);
  const daysLeft = getDaysUntilChristmas();
  const giftsUnlocked = daysLeft <= 0 || previewUnlocked;
  const giftCardLabels = useMemo(
    () => ({
      toPrefix: t.giftToPrefix,
      fromPrefix: t.giftFromPrefix,
      defaultTo: tree.name,
    }),
    [t.giftToPrefix, t.giftFromPrefix, tree.name]
  );

  // Open tree view automatically if loaded via ?testTree=1, ?code=, or ?demoGifts=
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('testTree') === '1') {
      let cancelled = false;
      void createTestTree().then((testRecord) => {
        if (cancelled) return;
        lastSyncedTreeJsonRef.current = JSON.stringify(testRecord);
        setTree(testRecord);
        setMemberSession(loadMemberSession(testRecord.code));
        setView('tree');
        setIsInsideGlobe(true);
      });
      return () => {
        cancelled = true;
      };
    }

    const demoGiftsParam = Number(params.get('demoGifts'));
    const demoOrnamentsParam = Number(params.get('demoOrnaments'));
    if (
      (Number.isFinite(demoGiftsParam) && demoGiftsParam > 0) ||
      (Number.isFinite(demoOrnamentsParam) && demoOrnamentsParam > 0)
    ) {
      setView('tree');
      return;
    }
    const code = params.get('code')?.trim().toUpperCase();
    if (!code) return;

    const { person: urlPerson, giftId: urlGiftId, secret: urlSecret } = parseUnlockFromUrl();
    if (urlSecret && urlPerson) {
      const normalizedSecret = urlSecret.toUpperCase();
      saveMemberSession(code, urlPerson, normalizedSecret);
      setMemberSession({ name: urlPerson, secretCode: normalizedSecret });
      window.history.replaceState({}, '', `?code=${encodeURIComponent(code)}`);
      showToast(getCopy(locale).giftSecretSavedToast);
    }

    const pickTargetGift = (record: TreeRecord): GiftItem | null => {
      if (urlGiftId) {
        return record.gifts.find((g) => g.id === urlGiftId) ?? null;
      }
      if (urlPerson) {
        return (
          record.gifts.find(
            (g) => normalizePersonName(g.to) === normalizePersonName(urlPerson)
          ) ?? null
        );
      }
      return null;
    };

    let cancelled = false;
    const localCached = loadTree(code);
    if (localCached) {
      setSavedTrees(upsertSavedTree(localCached, { role: 'invited' }));
      setView('tree');
      const matched = pickTargetGift(localCached);
      if (matched) {
        setIsInsideGlobe(true);
        setSelectedGift(matched);
      }
    }

    void loadOrnamentApi()
      .then((api) => api.fetchRemoteTree(code))
      .then((remote) => {
        if (cancelled) return;
        if (remote) {
          lastSyncedTreeJsonRef.current = JSON.stringify(remote);
          saveTree(remote);
          setSavedTrees(upsertSavedTree(remote, { role: 'invited' }));
          setTree(remote);
          setView('tree');
          const matched = pickTargetGift(remote);
          if (matched) {
            setIsInsideGlobe(true);
            setSelectedGift(matched);
          }
        } else if (!localCached) {
          window.history.replaceState({}, '', window.location.pathname);
          showToast(getCopy(locale).enterNotFound);
        }
      })
      .catch(() => {
        // Offline / transient network error — keep local cache if available
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Background polling for any pending 3D ornament jobs (survives refreshes and long 5+ min runs)
  const pendingPredictionsKey = (tree.customOrnaments ?? [])
    .filter((o) => o.status === 'pending' && o.predictionId)
    .map((o) => `${o.id}:${o.predictionId}`)
    .join(',');

  useEffect(() => {
    if (!pendingPredictionsKey) return;
    let cancelled = false;
    const entries = pendingPredictionsKey.split(',').map((pair) => {
      const [id, predictionId] = pair.split(':');
      return { id, predictionId };
    });

    const pollOnce = async () => {
      for (const { id, predictionId } of entries) {
        if (cancelled) return;
        try {
          const api = await loadOrnamentApi();
          const res = await api.checkCustomOrnamentStatus(predictionId);
          if (cancelled) return;
          if (res.status === 'succeeded' && res.modelUrl) {
            setTree((prev) => ({
              ...prev,
              customOrnaments: (prev.customOrnaments ?? []).map((o) =>
                o.id === id ? { ...o, status: 'ready', modelUrl: res.modelUrl!, error: undefined } : o
              ),
            }));
            showToast(t.ornament3dCreatedToast);
            sound.playPhotoHang();
          } else if (res.status === 'failed' || res.status === 'canceled') {
            refund2dTo3dUsage(predictionId);
            setHasUsed2dTo3d(hasReached2dTo3dLimit());
            setTree((prev) => ({
              ...prev,
              customOrnaments: (prev.customOrnaments ?? []).map((o) =>
                o.id === id
                  ? { ...o, status: 'failed', error: res.error || t.ornament3dErrorToast }
                  : o
              ),
            }));
            showToast(t.ornament3dErrorToast);
          }
        } catch {
          // Transient network error — retry on next interval without losing the job
        }
      }
    };

    void pollOnce();
    const timer = window.setInterval(() => {
      void pollOnce();
    }, 5000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pendingPredictionsKey]);

  // Persist user's tree locally and sync to Cloudflare R2 whenever it changes in tree view
  useEffect(() => {
    if (view !== 'tree' || tree.code === 'NOEL-HOME' || tree.code === 'NOEL-TEST') return;
    saveTree(tree);
    setSavedTrees(upsertSavedTree(tree, { touchTimestamp: false }));
    const serialized = JSON.stringify(tree);
    if (serialized === lastSyncedTreeJsonRef.current) return;

    const timer = window.setTimeout(() => {
      void loadOrnamentApi()
        .then((api) => api.saveRemoteTree(tree))
        .then(() => {
          lastSyncedTreeJsonRef.current = serialized;
        })
        .catch(() => {
          // Keep local copy; next change will retry remote sync
        });
    }, 450);

    return () => window.clearTimeout(timer);
  }, [tree, view]);

  // Sync photo credits and member session whenever switching to a different tree code
  useEffect(() => {
    setPhotoCredits(loadPhotoCredits(tree.code));
    setMemberSession(loadMemberSession(tree.code));
  }, [tree.code]);

  const updatePhotoCredits = (next: number) => {
    const clamped = Math.max(0, next);
    setPhotoCredits(clamped);
    savePhotoCredits(tree.code, clamped);
  };

  // Escape key closes sidebar, clears active 3D ornament selection, or smoothly exits the snow globe
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pendingOrnamentUpload) return;
      if (sidebarOpen) {
        setSidebarOpen(false);
        return;
      }
      const anyModalOpen = Boolean(
        selectedGift || zoomedPolaroidId || showCreateModal || showEnterModal || showGiftModal || showShareModal || showHelpModal
      );
      if ((selectedOrnamentId || selectedPolaroidId) && !anyModalOpen) {
        setSelectedOrnamentId(null);
        setSelectedPolaroidId(null);
        return;
      }
      if (isInsideGlobe && !panelOpen && !anyModalOpen) {
        setIsInsideGlobe(false);
        sound.playChime(523.25, 0.035);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    sidebarOpen,
    isInsideGlobe,
    panelOpen,
    selectedOrnamentId,
    selectedPolaroidId,
    selectedGift,
    zoomedPolaroidId,
    showCreateModal,
    showEnterModal,
    showGiftModal,
    showShareModal,
    showHelpModal,
    pendingOrnamentUpload,
  ]);

  const handleEnterGlobe = () => {
    setIsInsideGlobe(true);
    sound.playChime(783.99, 0.04);
  };

  const handleExitGlobe = () => {
    setPanelOpen(false);
    setSelectedPolaroidId(null);
    setSelectedOrnamentId(null);
    setZoomedPolaroidId(null);
    setSelectedGift(null);
    setIsInsideGlobe(false);
    sound.playChime(523.25, 0.035);
  };

  const showToast = (msg: string, durationMs = 2400) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, durationMs);
  };

  useEffect(() => {
    const previewUrl = pendingOrnamentUpload?.previewUrl;
    if (!previewUrl) return;
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [pendingOrnamentUpload?.previewUrl]);

  useEffect(() => sound.subscribe(setCurrentTrack), []);

  const handleToggleSound = () => {
    const next = sound.toggle();
    setSoundEnabled(next);
    setSoundVolume(Math.round(sound.getVolume() * 100));
  };

  const handleVolumeChange = (e: ChangeEvent<HTMLInputElement>) => {
    const percent = Number(e.target.value);
    const nextEnabled = sound.setVolume(percent / 100);
    setSoundEnabled(nextEnabled);
    setSoundVolume(percent);
  };

  const handleNextTrack = () => {
    const track = sound.nextTrack();
    if (track) showToast(track.title);
  };

  const handleEnableShake = () => {
    const dm = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof dm === 'undefined' || typeof dm.requestPermission !== 'function') return;
    void dm
      .requestPermission()
      .then((res) => {
        if (res === 'granted') {
          setShakeEnabled(true);
          showToast(shakeEnabledToast);
        }
      })
      .catch(() => {
        // Ignore if dismissed or blocked
      });
  };

  const handleCreateTree = (name: string) => {
    const newRecord: TreeRecord = {
      code: generateTreeCode(),
      name,
      config: { ...DEFAULT_TREE_CONFIG },
      polaroids: [],
      gifts: [],
      customOrnaments: [],
    };
    const serialized = JSON.stringify(newRecord);
    saveTree(newRecord);
    setSavedTrees(upsertSavedTree(newRecord, { role: 'created' }));
    setTree(newRecord);
    setShowCreateModal(false);
    setView('tree');
    setIsInsideGlobe(true);
    setPanelOpen(false);
    window.history.replaceState({}, '', `?code=${encodeURIComponent(newRecord.code)}`);
    sound.playGiftPlace();
    void loadOrnamentApi()
      .then((api) => api.saveRemoteTree(newRecord))
      .then(() => {
        lastSyncedTreeJsonRef.current = serialized;
      })
      .catch(() => {
        // Retry on subsequent edits
      });
  };

  const handleEnterCode = async (code: string) => {
    const normalized = code.trim().toUpperCase();
    setEnterError(null);
    try {
      const api = await loadOrnamentApi();
      const remote = await api.fetchRemoteTree(normalized);
      if (!remote) {
        setEnterError(t.enterNotFound);
        return;
      }
      lastSyncedTreeJsonRef.current = JSON.stringify(remote);
      saveTree(remote);
      setSavedTrees(upsertSavedTree(remote, { role: 'invited' }));
      setTree(remote);
      setShowEnterModal(false);
      setView('tree');
      window.history.replaceState({}, '', `?code=${encodeURIComponent(remote.code)}`);
    } catch {
      const localFallback = loadTree(normalized);
      if (localFallback) {
        setSavedTrees(upsertSavedTree(localFallback, { role: 'invited' }));
        setTree(localFallback);
        setShowEnterModal(false);
        setView('tree');
        window.history.replaceState({}, '', `?code=${encodeURIComponent(localFallback.code)}`);
      } else {
        setEnterError(t.enterNotFound);
      }
    }
  };

  const handleSelectSavedTree = async (code: string) => {
    const normalized = code.trim().toUpperCase();
    if (!normalized) return;

    if (view === 'tree' && tree.code === normalized) {
      setSidebarOpen(false);
      return;
    }

    const applyTree = (record: TreeRecord) => {
      setPanelOpen(false);
      setSelectedPolaroidId(null);
      setSelectedOrnamentId(null);
      setZoomedPolaroidId(null);
      setSelectedGift(null);
      setPreviewUnlocked(false);
      setTree(record);
      setView('tree');
      window.history.replaceState({}, '', `?code=${encodeURIComponent(record.code)}`);
    };

    const localCached = loadTree(normalized);
    if (localCached) {
      applyTree(localCached);
      setSavedTrees(upsertSavedTree(localCached));
      setSidebarOpen(false);
      sound.playChime(659.25, 0.035);
      void loadOrnamentApi()
        .then((api) => api.fetchRemoteTree(normalized))
        .then((remote) => {
          if (!remote) return;
          lastSyncedTreeJsonRef.current = JSON.stringify(remote);
          saveTree(remote);
          setSavedTrees(upsertSavedTree(remote));
          setTree((prev) => (prev.code === remote.code ? remote : prev));
        })
        .catch(() => {
          // Offline / transient network error — keep cached tree
        });
      return;
    }

    setSwitchingTreeCode(normalized);
    try {
      const api = await loadOrnamentApi();
      const remote = await api.fetchRemoteTree(normalized);
      if (!remote) {
        showToast(t.enterNotFound);
        return;
      }
      lastSyncedTreeJsonRef.current = JSON.stringify(remote);
      saveTree(remote);
      setSavedTrees(upsertSavedTree(remote));
      applyTree(remote);
      setSidebarOpen(false);
      sound.playChime(659.25, 0.035);
    } catch {
      showToast(t.enterNotFound);
    } finally {
      setSwitchingTreeCode(null);
    }
  };

  const handleRemoveSavedTree = (code: string) => {
    const normalized = code.trim().toUpperCase();
    setSavedTrees(removeSavedTree(normalized));
    if (view === 'tree' && tree.code === normalized) {
      setPanelOpen(false);
      setSelectedPolaroidId(null);
      setSelectedOrnamentId(null);
      setZoomedPolaroidId(null);
      setSelectedGift(null);
      setPreviewUnlocked(false);
      setTree(createEmptyTree());
      setView('home');
      setIsInsideGlobe(false);
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const requestAddPhoto = () => {
    if (!isInsideGlobe) setIsInsideGlobe(true);
    if (photoCredits <= 0) {
      showToast(t.photoLockedToast);
      setShowGiftModal(true);
      return;
    }
    fileInputRef.current?.click();
  };

  const addPolaroidFromFiles = async (files: FileList | File[], dropClientPos?: { x: number; y: number }) => {
    if (photoCredits <= 0) {
      showToast(t.photoLockedToast);
      setIsInsideGlobe(true);
      setShowGiftModal(true);
      return;
    }
    const imageFiles = Array.from(files)
      .filter((f) => f.type.startsWith('image/'))
      .slice(0, photoCredits);
    if (imageFiles.length === 0) return;

    const newPhotos: PolaroidPhoto[] = [];

    for (let i = 0; i < imageFiles.length; i++) {
      const file = imageFiles[i];
      try {
        const { dataUrl, fullDataUrl } = await processImageFile(file);
        const projected =
          i === 0 && dropClientPos && stageRef.current
            ? stageRef.current.projectDropPoint(dropClientPos.x, dropClientPos.y)
            : stageRef.current
              ? stageRef.current.projectDropPoint(-100, -100)
              : { heightRatio: 0.36 + Math.random() * 0.32, angle: Math.random() * Math.PI * 2 };

        const cleanName = file.name
          .replace(/\.[^/.]+$/, '')
          .replace(/[-_]+/g, ' ')
          .trim()
          .slice(0, POLAROID_CAPTION_MAX_LENGTH);
        newPhotos.push({
          id: `pol-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          dataUrl,
          fullDataUrl,
          caption: cleanName || 'Navidad 2026',
          frameStyle: 'classic',
          heightRatio: projected.heightRatio,
          angle: projected.angle + i * 0.45,
          tilt: (Math.random() - 0.5) * 0.22,
          spin: 0,
          scale: DEFAULT_POLAROID_SCALE,
        });
      } catch {
        // Skip unreadable image files
      }
    }

    if (newPhotos.length > 0) {
      setTree((prev) => ({
        ...prev,
        polaroids: [...prev.polaroids, ...newPhotos],
      }));
      updatePhotoCredits(photoCredits - newPhotos.length);
      const lastAddedId = newPhotos[newPhotos.length - 1].id;
      setSelectedOrnamentId(null);
      setSelectedPolaroidId(lastAddedId);
      setView('tree');
      setIsInsideGlobe(true);
      setPanelOpen(true);
      setPanelTab('photos');
      stageRef.current?.focusPolaroid(lastAddedId);
      sound.playPhotoHang();
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void addPolaroidFromFiles(e.target.files);
      e.target.value = '';
    }
  };

  // Global drag-and-drop handlers for hanging 3D Polaroids right onto the tree
  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFile(true);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void addPolaroidFromFiles(e.dataTransfer.files, { x: e.clientX, y: e.clientY });
    }
  };

  const handleUpdatePolaroid = (id: string, patch: Partial<PolaroidPhoto>) => {
    setTree((prev) => ({
      ...prev,
      polaroids: prev.polaroids.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  };

  const handleDeletePolaroid = (id: string) => {
    setTree((prev) => ({
      ...prev,
      polaroids: prev.polaroids.filter((p) => p.id !== id),
    }));
    setSelectedPolaroidId((prev) => (prev === id ? null : prev));
  };

  const requestOpenOrnaments3dPanel = () => {
    if (!isInsideGlobe) setIsInsideGlobe(true);
    if (panelOpen && panelTab === 'ornaments3d') {
      setPanelOpen(false);
      handleClearSelection();
      return;
    }
    setPanelOpen(true);
    setPanelTab('ornaments3d');
  };

  const requestAddOrnament3d = () => {
    if (ornamentGenStage !== null) return;
    if (hasUsed2dTo3d || hasReached2dTo3dLimit()) {
      setHasUsed2dTo3d(true);
      showToast(t.ornament3dLimitToast);
      return;
    }
    if (!isInsideGlobe) setIsInsideGlobe(true);
    setPanelOpen(true);
    setPanelTab('ornaments3d');
    ornament3dInputRef.current?.click();
  };

  const handleImportSketchfabOrnament = async (item: SketchfabModelItem) => {
    if (importingSketchfabUid !== null) return;
    setOrnamentGenError(null);
    setImportingSketchfabUid(item.uid);

    try {
      const api = await loadOrnamentApi();
      const imported = await api.importSketchfabModel(item.uid);
      const projected = stageRef.current
        ? stageRef.current.projectDropPoint(-100, -100)
        : { heightRatio: 0.36 + Math.random() * 0.32, angle: Math.random() * Math.PI * 2 };

      const nextOrnament: CustomOrnament = {
        id: `orn-${imported.id}-${Date.now().toString(36).slice(-4)}`,
        status: 'ready',
        name: (item.name || '3D Figure').trim().slice(0, 32),
        modelUrl: imported.modelUrl,
        thumbDataUrl: item.thumbUrl,
        heightRatio: projected.heightRatio,
        angle: projected.angle,
        scale: 1.15,
        spin: 0,
        createdAt: Date.now(),
      };

      setTree((prev) => ({
        ...prev,
        customOrnaments: [...(prev.customOrnaments ?? []), nextOrnament],
      }));
      setView('tree');
      setIsInsideGlobe(true);
      setPanelOpen(false);
      setZoomedPolaroidId(null);
      setSelectedPolaroidId(null);
      setSelectedOrnamentId(nextOrnament.id);
      stageRef.current?.focusOrnament(nextOrnament.id);
      showToast(t.sketchfabAddedToast);
      sound.playPhotoHang();
    } catch (err) {
      const message = err instanceof Error ? err.message : t.sketchfabErrorToast;
      setOrnamentGenError(message);
      showToast(t.sketchfabErrorToast);
    } finally {
      setImportingSketchfabUid(null);
    }
  };

  const handleOrnament3dInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    if (hasUsed2dTo3d || hasReached2dTo3dLimit()) {
      setHasUsed2dTo3d(true);
      showToast(t.ornament3dLimitToast);
      return;
    }

    setOrnamentGenError(null);
    setPendingOrnamentUpload({
      file,
      previewUrl: URL.createObjectURL(file),
      name: file.name,
    });
  };

  const handleCancelOrnament3dConfirm = useCallback(() => {
    setPendingOrnamentUpload(null);
  }, []);

  const startOrnament3dFromFile = async (file: File, turnstileToken?: string) => {
    if (hasUsed2dTo3d || hasReached2dTo3dLimit()) {
      setHasUsed2dTo3d(true);
      showToast(t.ornament3dLimitToast);
      return;
    }

    setOrnamentGenError(null);
    setOrnamentGenStage('preparing');
    setView('tree');
    setIsInsideGlobe(true);
    setPanelOpen(true);
    setPanelTab('ornaments3d');

    try {
      const api = await loadOrnamentApi();
      const { uploadDataUrl, thumbDataUrl } = await api.prepareOrnamentImage(file);
      setOrnamentGenStage('uploading');
      const started = await api.startCustomOrnamentGeneration(
        uploadDataUrl,
        getOrCreateUserId(),
        turnstileToken
      );
      record2dTo3dUsage(started.id);
      setHasUsed2dTo3d(true);
      const isInstantReady = started.status === 'succeeded' && Boolean(started.modelUrl);

      const projected = stageRef.current
        ? stageRef.current.projectDropPoint(-100, -100)
        : { heightRatio: 0.36 + Math.random() * 0.32, angle: Math.random() * Math.PI * 2 };

      const cleanName = file.name
        .replace(/\.[^/.]+$/, '')
        .replace(/[-_]+/g, ' ')
        .trim()
        .slice(0, 32);

      const nextOrnament: CustomOrnament = {
        id: `orn-${started.id}-${Date.now().toString(36).slice(-4)}`,
        predictionId: started.id,
        status: isInstantReady ? 'ready' : 'pending',
        name: cleanName || '3D Ornament',
        modelUrl: started.modelUrl || '',
        thumbDataUrl,
        heightRatio: projected.heightRatio,
        angle: projected.angle,
        scale: 1.15,
        spin: 0,
        createdAt: Date.now(),
      };

      setTree((prev) => ({
        ...prev,
        customOrnaments: [...(prev.customOrnaments ?? []), nextOrnament],
      }));
      setView('tree');
      setIsInsideGlobe(true);
      setPanelOpen(false);
      setZoomedPolaroidId(null);
      setSelectedPolaroidId(null);
      setSelectedOrnamentId(nextOrnament.id);
      stageRef.current?.focusOrnament(nextOrnament.id);
      if (isInstantReady) {
        showToast(t.ornament3dCreatedToast);
        sound.playPhotoHang();
      } else {
        sound.playChime(740, 0.035);
      }
    } catch (err) {
      const isLimitErr =
        err instanceof Error &&
        (err.name === 'OrnamentLimitError' ||
          (err as Error & { code?: string }).code === 'LIMIT_REACHED');
      if (isLimitErr) {
        record2dTo3dUsage();
        setHasUsed2dTo3d(true);
        setOrnamentGenError(null);
        showToast(t.ornament3dLimitToast);
      } else {
        const message = err instanceof Error ? err.message : t.ornament3dErrorToast;
        setOrnamentGenError(message);
        showToast(t.ornament3dErrorToast);
      }
    } finally {
      setOrnamentGenStage(null);
    }
  };

  const handleConfirmOrnament3d = (turnstileToken?: string) => {
    if (!pendingOrnamentUpload) return;
    const { file } = pendingOrnamentUpload;
    setPendingOrnamentUpload(null);
    void startOrnament3dFromFile(file, turnstileToken);
  };

  const handleUpdateOrnament = (id: string, patch: Partial<CustomOrnament>) => {
    setTree((prev) => ({
      ...prev,
      customOrnaments: (prev.customOrnaments ?? []).map((o) => (o.id === id ? { ...o, ...patch } : o)),
    }));
  };

  const handleDeleteOrnament = (id: string) => {
    setTree((prev) => ({
      ...prev,
      customOrnaments: (prev.customOrnaments ?? []).filter((o) => o.id !== id),
    }));
    setSelectedOrnamentId((prev) => (prev === id ? null : prev));
  };

  const handleSelectOrnamentIn3D = (id: string) => {
    setSelectedOrnamentId(id);
    setSelectedPolaroidId(null);
    setView('tree');
    setIsInsideGlobe(true);
    if (panelOpen) {
      setPanelTab('ornaments3d');
    }
    sound.playChime(880, 0.04);
  };

  const handleMemberJoined = (member: TreeMember, secretCode: string) => {
    saveMemberSession(tree.code, member.name, secretCode);
    setMemberSession({ name: member.name, secretCode });
    setSavedTrees(listSavedTrees());
    setTree((prev) => ({
      ...prev,
      members: [...(prev.members ?? []), member],
    }));
    sound.playChime(783.99, 0.04);
  };

  const handleMemberRecovered = (memberName: string, secretCode: string) => {
    saveMemberSession(tree.code, memberName, secretCode);
    setMemberSession({ name: memberName, secretCode });
    setSavedTrees(listSavedTrees());
    showToast(t.giftSecretSavedToast);
    sound.playChime(783.99, 0.04);
  };

  const handleAddGift = (payload: Omit<GiftItem, 'id' | 'createdAt' | 'angle' | 'radius'>) => {
    const idx = tree.gifts.length;
    const angle = idx * 1.48 + 0.35;
    const radius = 1.3 + (idx % 3) * 0.14;
    const newGift: GiftItem = {
      ...payload,
      id: `gift-${Date.now()}`,
      createdAt: Date.now(),
      angle,
      radius,
    };
    setTree((prev) => ({
      ...prev,
      gifts: [...prev.gifts, newGift],
    }));
    updatePhotoCredits(photoCredits + 1);
    showToast(t.giftUnlockedPhotoToast);
    sound.playGiftPlace();
  };

  const handleClearSelection = () => {
    setSelectedOrnamentId(null);
    setSelectedPolaroidId(null);
  };

  const handleSelectPolaroidIn3D = (id: string) => {
    setSelectedPolaroidId(id);
    setSelectedOrnamentId(null);
    setZoomedPolaroidId(id);
    sound.playChime(880, 0.04);
  };

  const zoomedPolaroid = tree.polaroids.find((p) => p.id === zoomedPolaroidId) ?? null;

  const stageLoading = (
    <div className="stage-wrap stage-placeholder" role="status" aria-live="polite">
      <div className="stage-loading">
        <Loader2 size={18} className="spin" aria-hidden="true" />
        <span>{t.loadingTree}</span>
      </div>
    </div>
  );

  return (
    <main
      style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Fullscreen Interactive 3D Stage (progressive hydration after first paint/interaction) */}
      {stageMounted ? (
      <Suspense fallback={stageLoading}>
        <TreeStage
          ref={stageRef}
          groupName={tree.name}
          config={DEFAULT_TREE_CONFIG}
          polaroids={tree.polaroids}
          customOrnaments={tree.customOrnaments ?? []}
          gifts={tree.gifts}
          giftCardLabels={giftCardLabels}
          selectedPolaroidId={selectedPolaroidId}
          selectedOrnamentId={selectedOrnamentId}
          focusedPolaroidId={zoomedPolaroidId}
          autoRotate={
            !sidebarOpen &&
            !panelOpen &&
            !selectedOrnamentId &&
            !selectedPolaroidId &&
            !selectedGift &&
            !zoomedPolaroid &&
            !showGiftModal &&
            !showCreateModal
          }
          isInsideGlobe={isInsideGlobe}
          onEnterGlobe={handleEnterGlobe}
          onExitGlobe={handleExitGlobe}
          onSelectPolaroid={handleSelectPolaroidIn3D}
          onUpdatePolaroid={handleUpdatePolaroid}
          onDeletePolaroid={handleDeletePolaroid}
          onSelectOrnament={handleSelectOrnamentIn3D}
          onUpdateOrnament={handleUpdateOrnament}
          onDeleteOrnament={handleDeleteOrnament}
          onSelectGift={(gift) => {
            handleClearSelection();
            setSelectedGift(gift);
            sound.playChime(659.25, 0.045);
          }}
          onClearSelection={handleClearSelection}
          editOrnamentLabel={editOrnamentLabel}
        />
      </Suspense>
      ) : (
        stageLoading
      )}

      {/* Hidden File Input for Polaroid Upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={handleFileInputChange}
      />

      {/* Hidden File Input for 2D -> 3D Ornament Upload */}
      <input
        ref={ornament3dInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleOrnament3dInputChange}
      />

      {/* Top Navigation Bar */}
      <header className={`topbar${view === 'tree' && topMenuOpen ? ' topbar--menu-open' : ''}`}>
        <div className="topbar__start">
          <button
            type="button"
            className="trees-trigger"
            aria-expanded={sidebarOpen}
            aria-label={t.myTrees}
            title={t.myTrees}
            onClick={() => setSidebarOpen(true)}
          >
            <PanelLeft size={17} />
            <span className="trees-trigger__label">
              {view === 'tree' ? tree.name : t.myTrees}
            </span>
            {savedTrees.length > 0 && (
              <span className="trees-trigger__count">{savedTrees.length}</span>
            )}
          </button>
        </div>

        <div className="topbar__end">
          {(view !== 'tree' || topMenuOpen) && (
            <div className={`topbar__items${view === 'tree' ? ' topbar__items--animated' : ''}`}>
              {view === 'tree' && tree.code !== 'NOEL-HOME' && memberSession && (
                <button
                  type="button"
                  className="lang-toggle member-chip"
                  onClick={() => setShowMyKeyModal(true)}
                  title={t.myKeyTitle}
                >
                  <KeyRound size={14} />
                  <span>{memberSession.name}</span>
                </button>
              )}

              {supportsMotionPermission && !shakeEnabled && (
                <button
                  type="button"
                  className="lang-toggle shake-btn"
                  aria-label={enableShakeLabel}
                  title={enableShakeLabel}
                  onClick={handleEnableShake}
                >
                  <Vibrate size={15} />
                  <span>{shakeBtnLabel}</span>
                </button>
              )}

              <button
                type="button"
                className="icon-btn"
                aria-label={t.help}
                onClick={() => setShowHelpModal(true)}
              >
                <HelpCircle size={18} />
              </button>

              <label className="lang-toggle" aria-label="Language">
                <span>{locale.toUpperCase()}</span>
                <select
                  value={locale}
                  onChange={(e) => handleLocaleChange(e.target.value as Locale)}
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {formatLanguageOption(lang)}
                    </option>
                  ))}
                </select>
              </label>

              {soundEnabled && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={currentTrack ? `Next: ${currentTrack.title}` : 'Next'}
                  title={currentTrack ? currentTrack.title : undefined}
                  onClick={handleNextTrack}
                >
                  <SkipForward size={18} />
                </button>
              )}

              <div className="sound-control">
                <button
                  type="button"
                  className="icon-btn"
                  aria-pressed={soundEnabled}
                  aria-label={soundEnabled ? t.soundOff : t.soundOn}
                  title={soundEnabled && currentTrack ? currentTrack.title : undefined}
                  onClick={handleToggleSound}
                >
                  {!soundEnabled || soundVolume === 0 ? (
                    <VolumeX size={18} />
                  ) : soundVolume < 50 ? (
                    <Volume1 size={18} />
                  ) : (
                    <Volume2 size={18} />
                  )}
                </button>

                <div className="sound-popover" role="group" aria-label={soundEnabled ? t.soundOff : t.soundOn}>
                  <div className="sound-popover__pill">
                    <button
                      type="button"
                      className="sound-popover__mute"
                      aria-label={soundEnabled ? t.soundOff : t.soundOn}
                      onClick={handleToggleSound}
                    >
                      {!soundEnabled || soundVolume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
                    </button>
                    <input
                      type="range"
                      className="sound-popover__slider"
                      min={0}
                      max={100}
                      value={soundEnabled ? soundVolume : 0}
                      aria-label={soundEnabled ? t.soundOff : t.soundOn}
                      onChange={handleVolumeChange}
                    />
                    <span className="sound-popover__value">{soundEnabled ? soundVolume : 0}%</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {view === 'tree' && (
            <button
              type="button"
              className="icon-btn topbar__toggle"
              aria-expanded={topMenuOpen}
              aria-label={topMenuOpen ? hideMenuLabel : showMenuLabel}
              title={topMenuOpen ? hideMenuLabel : showMenuLabel}
              onClick={() => setTopMenuOpen((prev) => !prev)}
            >
              {topMenuOpen ? <X size={18} /> : <MoreHorizontal size={18} />}
            </button>
          )}
        </div>
      </header>

      {/* Home Overlay */}
      {view === 'home' && (
        <>
          <div className="home-top">
            <h1 className="display">{t.heroTitle}</h1>
            <p className="home-lede">{t.heroLede}</p>
          </div>

          <div className="home-bottom">
            {!isInsideGlobe && (
              <div className="drop-hint">
                <Sparkles size={14} />
                <span>{t.globeOutsideHint}</span>
              </div>
            )}
            <button
              type="button"
              className="btn btn--spruce btn--hero"
              onClick={() => setShowCreateModal(true)}
            >
              {t.createCta}
            </button>
            <button
              type="button"
              className="have-tree"
              onClick={() => {
                setEnterError(null);
                setShowEnterModal(true);
              }}
            >
              <KeyRound size={14} />
              <span>
                {t.haveTreePrefix} <strong>{t.haveTreeBold}</strong>
              </span>
            </button>
          </div>
        </>
      )}

      {/* Active Tree View Overlay */}
      {view === 'tree' && (
        <>
          <div className="tree-header">
            <button
              type="button"
              className="countdown-pill"
              onClick={() => setPreviewUnlocked((prev) => !prev)}
            >
              <Sparkles size={17} />
              <span>{giftsUnlocked ? t.lockAgain : t.unlockCountdown(daysLeft)}</span>
            </button>

            {(tree.customOrnaments ?? []).some((o) => o.status === 'pending') && (
              <button
                type="button"
                className="bg-gen-pill"
                role="status"
                aria-live="polite"
                onClick={() => {
                  if (!isInsideGlobe) setIsInsideGlobe(true);
                  setPanelOpen(true);
                  setPanelTab('ornaments3d');
                }}
              >
                <Loader2 size={15} className="spin" />
                <span className="bg-gen-pill__text">
                  <strong>{t.generating3dBgBannerTitle}</strong>
                  <span>{t.generating3dBgBannerSub}</span>
                </span>
              </button>
            )}
          </div>

          <div className={`dock${dockOpen ? '' : ' dock--collapsed'}`}>
            {dockOpen ? (
              <>
                <div className="drop-hint">
                  {photoCredits > 0 ? <ImagePlus size={14} /> : <Gift size={14} />}
                  <span>
                    {isInsideGlobe ? (photoCredits > 0 ? t.dropHintUnlocked : t.dropHint) : t.globeOutsideHint}
                  </span>
                </div>
                <div className="dock__bar">
                  <button
                    type="button"
                    className="btn btn--spruce btn--sm"
                    onClick={() => {
                      if (!isInsideGlobe) setIsInsideGlobe(true);
                      setShowGiftModal(true);
                    }}
                  >
                    <Gift size={15} />
                    <span>{t.leaveGift}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={requestAddPhoto}
                  >
                    {photoCredits > 0 ? <ImagePlus size={15} /> : <Lock size={14} />}
                    <span>{photoCredits > 0 ? `${t.addPhoto} (${photoCredits})` : t.addPhoto}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={requestOpenOrnaments3dPanel}
                  >
                    <Box size={15} />
                    <span>{t.tabOrnaments3d}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => setShowShareModal(true)}
                  >
                    <Share2 size={15} />
                    <span>{t.share}</span>
                  </button>

                  <span className="dock__divider" aria-hidden="true" />

                  <button
                    type="button"
                    className="dock__hide-btn"
                    aria-label={hideMenuLabel}
                    title={hideMenuLabel}
                    onClick={() => setDockOpen(false)}
                  >
                    <ChevronDown size={16} />
                    <span className="dock__hide-label">{hideLabel}</span>
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                className="dock__collapsed-btn"
                aria-expanded={false}
                aria-label={showMenuLabel}
                onClick={() => setDockOpen(true)}
              >
                <ChevronUp size={16} />
                <span>{menuLabel}</span>
              </button>
            )}
          </div>
        </>
      )}

      {/* Tree Customizer & Polaroid Editor Panel */}
      <Suspense fallback={null}>
      {panelOpen && (
        <CustomizePanel
          locale={locale}
          tab={panelTab}
          onTabChange={(nextTab) => {
            setPanelTab(nextTab);
            if (nextTab !== 'ornaments3d') setSelectedOrnamentId(null);
            if (nextTab !== 'photos') setSelectedPolaroidId(null);
          }}
          polaroids={tree.polaroids}
          selectedPolaroidId={selectedPolaroidId}
          onSelectPolaroid={(id) => {
            setSelectedPolaroidId(id);
            if (id) {
              setSelectedOrnamentId(null);
              stageRef.current?.focusPolaroid(id);
            }
          }}
          onUpdatePolaroid={handleUpdatePolaroid}
          onDeletePolaroid={handleDeletePolaroid}
          customOrnaments={tree.customOrnaments ?? []}
          selectedOrnamentId={selectedOrnamentId}
          onSelectOrnament={setSelectedOrnamentId}
          onUpdateOrnament={handleUpdateOrnament}
          onDeleteOrnament={handleDeleteOrnament}
          ornamentGenStage={ornamentGenStage}
          ornamentGenError={ornamentGenError}
          hasUsed2dTo3d={hasUsed2dTo3d}
          onTriggerUpload3d={requestAddOrnament3d}
          importingSketchfabUid={importingSketchfabUid}
          onImportSketchfab={handleImportSketchfabOrnament}
          photoCredits={photoCredits}
          onTriggerUpload={requestAddPhoto}
          onOpenGiftModal={() => {
            if (!isInsideGlobe) setIsInsideGlobe(true);
            setShowGiftModal(true);
          }}
          onClose={() => {
            setPanelOpen(false);
            handleClearSelection();
          }}
        />
      )}

      {/* Drag & Drop Fullscreen Indicator */}
      {isDraggingFile && (
        <div className="drop-overlay">
          <div className="drop-overlay__card">
            <div className="drop-overlay__icon">
              {photoCredits > 0 ? <ImagePlus size={24} /> : <Lock size={24} />}
            </div>
            <h2 className="drop-overlay__title">
              {photoCredits > 0 ? t.dropActiveTitle : t.dropLockedTitle}
            </h2>
            <p className="drop-overlay__sub">
              {photoCredits > 0 ? t.dropActiveSub : t.dropLockedSub}
            </p>
          </div>
        </div>
      )}

      {/* Modals */}
      {showCreateModal && (
        <CreateTreeModal
          locale={locale}
          onCreate={handleCreateTree}
          onClose={() => setShowCreateModal(false)}
        />
      )}

      {showEnterModal && (
        <EnterCodeModal
          locale={locale}
          error={enterError}
          onSubmitCode={handleEnterCode}
          onClose={() => setShowEnterModal(false)}
        />
      )}

      {view === 'tree' &&
        tree.code !== 'NOEL-HOME' &&
        !memberSession &&
        !showCreateModal &&
        !showEnterModal && (
          <JoinMemberModal
            locale={locale}
            members={tree.members ?? []}
            onJoined={handleMemberJoined}
            onRecovered={handleMemberRecovered}
          />
        )}

      {showMyKeyModal && memberSession && (
        <MyKeyModal
          locale={locale}
          treeCode={tree.code}
          session={memberSession}
          onSwitchUser={() => {
            setShowMyKeyModal(false);
            clearMemberSession(tree.code);
            setMemberSession(null);
            setSavedTrees(listSavedTrees());
          }}
          onCopied={showToast}
          onClose={() => setShowMyKeyModal(false)}
        />
      )}

      {showGiftModal && memberSession && (
        <LeaveGiftModal
          locale={locale}
          currentUser={memberSession.name}
          members={tree.members ?? []}
          onAddGift={handleAddGift}
          onOpenShare={() => setShowShareModal(true)}
          onClose={() => setShowGiftModal(false)}
        />
      )}

      {selectedGift && (
        <InspectGiftModal
          locale={locale}
          treeCode={tree.code}
          gift={selectedGift}
          allGifts={tree.gifts}
          members={tree.members ?? []}
          currentSession={memberSession}
          treeName={tree.name}
          unlocked={giftsUnlocked}
          onToggleUnlock={() => setPreviewUnlocked((prev) => !prev)}
          onSessionRestored={(session) => {
            setMemberSession(session);
            setSavedTrees(listSavedTrees());
            showToast(t.giftSecretSavedToast);
          }}
          onClose={() => setSelectedGift(null)}
        />
      )}

      {zoomedPolaroid && (
        <PolaroidLightbox
          locale={locale}
          photos={tree.polaroids}
          activeId={zoomedPolaroid.id}
          onSelectPhoto={(id) => {
            setSelectedPolaroidId(id);
            setZoomedPolaroidId(id);
          }}
          onEdit={() => {
            setZoomedPolaroidId(null);
            setView('tree');
            setPanelOpen(true);
            setPanelTab('photos');
          }}
          onClose={() => {
            setZoomedPolaroidId(null);
            setSelectedPolaroidId(null);
          }}
        />
      )}

      {showShareModal && (
        <ShareModal
          locale={locale}
          code={tree.code}
          onClose={() => setShowShareModal(false)}
          onCopied={showToast}
        />
      )}

      {showHelpModal && <HelpModal locale={locale} onClose={() => setShowHelpModal(false)} />}

      {pendingOrnamentUpload && (
        <ConfirmOrnament3dModal
          locale={locale}
          previewUrl={pendingOrnamentUpload.previewUrl}
          fileName={pendingOrnamentUpload.name}
          onConfirm={handleConfirmOrnament3d}
          onCancel={handleCancelOrnament3dConfirm}
        />
      )}

      {/* Trees Group Sidebar */}
      {sidebarOpen && (
        <TreesSidebar
          locale={locale}
          trees={savedTrees}
          activeCode={view === 'tree' ? tree.code : null}
          loadingCode={switchingTreeCode}
          onSelectTree={(code) => {
            void handleSelectSavedTree(code);
          }}
          onRemoveTree={handleRemoveSavedTree}
          onCreateTree={() => setShowCreateModal(true)}
          onJoinWithCode={() => {
            setEnterError(null);
            setShowEnterModal(true);
          }}
          onClose={() => setSidebarOpen(false)}
        />
      )}
      </Suspense>

      {/* Toast */}
      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}

export default App;
