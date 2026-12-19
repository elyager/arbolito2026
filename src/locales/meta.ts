export interface LanguageMeta {
  readonly code: string;
  readonly nativeName: string;
  readonly englishName: string;
  readonly rtl?: boolean;
}

/**
 * Supported languages (10 core markets, no regional variants).
 */
export const LANGUAGES = [
  { code: 'es', nativeName: 'Español', englishName: 'Spanish' },
  { code: 'en', nativeName: 'English', englishName: 'English' },
  { code: 'pt', nativeName: 'Português', englishName: 'Portuguese' },
  { code: 'fr', nativeName: 'Français', englishName: 'French' },
  { code: 'de', nativeName: 'Deutsch', englishName: 'German' },
  { code: 'it', nativeName: 'Italiano', englishName: 'Italian' },
  { code: 'ja', nativeName: '日本語', englishName: 'Japanese' },
  { code: 'ko', nativeName: '한국어', englishName: 'Korean' },
  { code: 'zh', nativeName: '中文', englishName: 'Chinese' },
  { code: 'tl', nativeName: 'Tagalog', englishName: 'Filipino' },
] as const satisfies readonly LanguageMeta[];

export type Locale = (typeof LANGUAGES)[number]['code'];

const RTL_CODES = new Set<string>(
  (LANGUAGES as readonly LanguageMeta[]).filter((l) => l.rtl).map((l) => l.code),
);

const VALID_LOCALE_CODES = new Set<string>(LANGUAGES.map((l) => l.code));

export function isValidLocale(code: string | null | undefined): code is Locale {
  return Boolean(code && VALID_LOCALE_CODES.has(code));
}

export function isRtlLocale(locale: Locale): boolean {
  return RTL_CODES.has(locale);
}

export function formatLanguageOption(lang: LanguageMeta): string {
  return lang.nativeName === lang.englishName
    ? lang.nativeName
    : `${lang.nativeName} (${lang.englishName})`;
}

export interface LocaleStrings {
  wordmark: string;
  heroTitle: string;
  heroLede: string;
  createCta: string;
  haveTreePrefix: string;
  haveTreeBold: string;
  dropHint: string;
  dropHintUnlocked: string;
  dropActiveTitle: string;
  dropActiveSub: string;
  dropLockedTitle: string;
  dropLockedSub: string;
  customize: string;
  addPhoto: string;
  leaveGift: string;
  share: string;
  copied: string;
  codeCopied: string;
  treeOf: string;
  defaultTreeName: string;
  giftsCountOne: string;
  giftsCountMany: string;
  photosCountOne: string;
  photosCountMany: string;
  photoCreditsOne: string;
  photoCreditsMany: string;
  unlockCountdownReady: string;
  unlockCountdownDays: string;
  previewUnlock: string;
  lockAgain: string;
  helpTitle: string;
  helpSteps: [string, string, string, string];
  enterTitle: string;
  enterSub: string;
  enterPlaceholder: string;
  enterButton: string;
  enterNotFound: string;
  createTitle: string;
  nameLabel: string;
  namePlaceholder: string;
  saveAndContinue: string;
  customizeTitle: string;
  tabTree: string;
  tabDecor: string;
  tabPhotos: string;
  tabOrnaments3d: string;
  upload3dBtn: string;
  upload3dTip: string;
  upload3dLimitBadge?: string;
  upload3dLimitBtn?: string;
  upload3dLimitReached?: string;
  ornament3dLimitToast?: string;
  confirm3dTitle?: string;
  confirm3dBody?: string;
  confirm3dCancel?: string;
  confirm3dConfirm?: string;
  generating3dBgBannerTitle?: string;
  generating3dBgBannerSub?: string;
  generating3dPreparing: string;
  generating3dUploading: string;
  generating3dStarting: string;
  generating3dProcessing: string;
  generating3dSaving: string;
  generating3dBackground: string;
  ornament3dQueuedToast: string;
  ornament3dCreatedToast: string;
  ornament3dErrorToast: string;
  noOrnaments3dYet: string;
  editOrnament3dTitle: string;
  ornamentNameLabel: string;
  ornamentNamePlaceholder: string;
  spinLabel: string;
  deleteOrnament3d: string;
  sketchfabLabel: string;
  sketchfabPlaceholder: string;
  sketchfabSearchBtn: string;
  sketchfabCharactersOnly: string;
  sketchfabSearching: string;
  sketchfabImporting: string;
  sketchfabNoResults: string;
  sketchfabLoadMore: string;
  sketchfabAddedToast: string;
  sketchfabErrorToast: string;
  orGenerateLabel: string;
  foliageLabel: string;
  snowLabel: string;
  topperLabel: string;
  lightsLabel: string;
  ornamentsLabel: string;
  garlandLabel: string;
  potLabel: string;
  uploadPhotoBtn: string;
  uploadPhotoTip: string;
  photoLockedNotice: string;
  photoLockedToast: string;
  giftUnlockedPhotoToast: string;
  noPhotosYet: string;
  editPolaroidTitle: string;
  captionLabel: string;
  captionPlaceholder: string;
  frameLabel: string;
  heightLabel: string;
  angleLabel: string;
  scaleLabel: string;
  deletePhoto: string;
  done: string;
  prevPhoto: string;
  nextPhoto: string;
  editPolaroid: string;
  giftModalTitle: string;
  giftModalSub: string;
  giftFromLabel: string;
  giftFromPlaceholder: string;
  giftToLabel: string;
  giftToPlaceholder: string;
  giftMessageLabel: string;
  giftMessagePlaceholder: string;
  giftWrapLabel: string;
  giftRibbonLabel: string;
  giftSubmit: string;
  giftSecretLabel?: string;
  giftSecretPlaceholder?: string;
  giftSecretHintLabel?: string;
  giftSecretHintPlaceholder?: string;
  giftSecretReuseNotice?: string;
  giftSecretPrompt?: string;
  giftSecretHintPrefix?: string;
  giftSecretInputPlaceholder?: string;
  giftSecretUnlockBtn?: string;
  giftSecretWrong?: string;
  giftSecretSavedNote?: string;
  giftSecretCopyLink?: string;
  giftSecretLinkCopied?: string;
  giftSecretSavedToast?: string;
  giftCreatedTitle?: string;
  giftCreatedSub?: string;
  giftRecipientsLabel?: string;
  giftNoRecipientsYet?: string;
  giftOnlyRecipientBody?: string;
  giftAreYouRecipient?: string;
  joinTitle?: string;
  joinSub?: string;
  joinNameLabel?: string;
  joinNamePlaceholder?: string;
  joinBtn?: string;
  joinNameTaken?: string;
  joinRecoverToggle?: string;
  joinNewToggle?: string;
  joinRecoverSub?: string;
  joinRecoverBtn?: string;
  joinRecoverWrong?: string;
  myKeyTitle?: string;
  myKeySub?: string;
  myKeyCodeLabel?: string;
  myKeySwitchUser?: string;
  myTrees?: string;
  treesSidebarTitle?: string;
  treesSidebarEmpty?: string;
  treesSidebarCreate?: string;
  treesSidebarJoin?: string;
  treesSidebarCreated?: string;
  treesSidebarInvited?: string;
  treesSidebarActive?: string;
  treesSidebarRemove?: string;
  loadingTree?: string;
  giftLockedTitle: string;
  giftLockedBody: string;
  giftFromPrefix: string;
  giftToPrefix: string;
  shareTitle: string;
  shareDesc: string;
  copyLink: string;
  yourCode: string;
  home: string;
  soundOn: string;
  soundOff: string;
  help: string;
  enterGlobe: string;
  exitGlobe: string;
  globeOutsideHint: string;
  options: {
    foliage: { spruce: string; alpine: string; frosted: string; cedar: string };
    snow: { none: string; dusting: string; flocked: string };
    topper: { star: string; finial: string; bow: string; halo: string; none: string };
    lights: { warm: string; candle: string; twinkle: string; multicolor: string; off: string };
    ornaments: { atelier: string; brass: string; crimson: string; ceramic: string; none: string };
    garland: { 'brass-beads': string; ribbon: string; none: string };
    pot: { linen: string; terracotta: string; brass: string };
    frame: { classic: string; cream: string; linen: string; brass: string };
  };
}

export interface Copy extends Omit<
  LocaleStrings,
  | 'giftsCountOne'
  | 'giftsCountMany'
  | 'photosCountOne'
  | 'photosCountMany'
  | 'photoCreditsOne'
  | 'photoCreditsMany'
  | 'unlockCountdownReady'
  | 'unlockCountdownDays'
  | 'giftSecretLabel'
  | 'giftSecretPlaceholder'
  | 'giftSecretHintLabel'
  | 'giftSecretHintPlaceholder'
  | 'giftSecretReuseNotice'
  | 'giftSecretPrompt'
  | 'giftSecretHintPrefix'
  | 'giftSecretInputPlaceholder'
  | 'giftSecretUnlockBtn'
  | 'giftSecretWrong'
  | 'giftSecretSavedNote'
  | 'giftSecretCopyLink'
  | 'giftSecretLinkCopied'
  | 'giftSecretSavedToast'
  | 'giftCreatedTitle'
  | 'giftCreatedSub'
  | 'giftRecipientsLabel'
  | 'giftNoRecipientsYet'
  | 'giftOnlyRecipientBody'
  | 'giftAreYouRecipient'
  | 'joinTitle'
  | 'joinSub'
  | 'joinNameLabel'
  | 'joinNamePlaceholder'
  | 'joinBtn'
  | 'joinNameTaken'
  | 'joinRecoverToggle'
  | 'joinNewToggle'
  | 'joinRecoverSub'
  | 'joinRecoverBtn'
  | 'joinRecoverWrong'
  | 'myKeyTitle'
  | 'myKeySub'
  | 'myKeyCodeLabel'
  | 'myKeySwitchUser'
  | 'myTrees'
  | 'treesSidebarTitle'
  | 'treesSidebarEmpty'
  | 'treesSidebarCreate'
  | 'treesSidebarJoin'
  | 'treesSidebarCreated'
  | 'treesSidebarInvited'
  | 'treesSidebarActive'
  | 'treesSidebarRemove'
> {
  giftSecretLabel: string;
  giftSecretPlaceholder: string;
  giftSecretHintLabel: string;
  giftSecretHintPlaceholder: string;
  giftSecretReuseNotice: string;
  giftSecretPrompt: string;
  giftSecretHintPrefix: string;
  giftSecretInputPlaceholder: string;
  giftSecretUnlockBtn: string;
  giftSecretWrong: string;
  giftSecretSavedNote: string;
  giftSecretCopyLink: string;
  giftSecretLinkCopied: string;
  giftSecretSavedToast: string;
  giftCreatedTitle: string;
  giftCreatedSub: string;
  giftRecipientsLabel: string;
  giftNoRecipientsYet: string;
  giftOnlyRecipientBody: string;
  giftAreYouRecipient: string;
  joinTitle: string;
  joinSub: string;
  joinNameLabel: string;
  joinNamePlaceholder: string;
  joinBtn: string;
  joinNameTaken: string;
  joinRecoverToggle: string;
  joinNewToggle: string;
  joinRecoverSub: string;
  joinRecoverBtn: string;
  joinRecoverWrong: string;
  myKeyTitle: string;
  myKeySub: string;
  myKeyCodeLabel: string;
  myKeySwitchUser: string;
  myTrees: string;
  treesSidebarTitle: string;
  treesSidebarEmpty: string;
  treesSidebarCreate: string;
  treesSidebarJoin: string;
  treesSidebarCreated: string;
  treesSidebarInvited: string;
  treesSidebarActive: string;
  treesSidebarRemove: string;
  loadingTree: string;
  upload3dLimitBadge: string;
  upload3dLimitBtn: string;
  upload3dLimitReached: string;
  ornament3dLimitToast: string;
  confirm3dTitle: string;
  confirm3dBody: string;
  confirm3dCancel: string;
  confirm3dConfirm: string;
  generating3dBgBannerTitle: string;
  generating3dBgBannerSub: string;
  giftsCount: (n: number) => string;
  photosCount: (n: number) => string;
  photoCredits: (n: number) => string;
  unlockCountdown: (days: number) => string;
}

const DEFAULT_SECRET_STRINGS = {
  giftSecretLabel: 'Personal secret code',
  giftSecretPlaceholder: 'e.g. K7M-4P2',
  giftSecretHintLabel: 'Hint (optional)',
  giftSecretHintPlaceholder: 'e.g. Our dog’s name',
  giftSecretReuseNotice: 'Only {name} will be able to open this gift on Dec 25.',
  giftSecretPrompt: 'Enter {name}’s recovery code to open their gifts in this browser.',
  giftSecretHintPrefix: 'Hint',
  giftSecretInputPlaceholder: 'Recovery code…',
  giftSecretUnlockBtn: 'Open gift',
  giftSecretWrong: 'Incorrect recovery code. Try again.',
  giftSecretSavedNote: 'Your session is saved — your gifts will open automatically on Dec 25.',
  giftSecretCopyLink: 'Copy recovery link',
  giftSecretLinkCopied: 'Recovery link copied',
  giftSecretSavedToast: 'Session restored — ready to open your gifts',
  giftCreatedTitle: 'Gift sealed under the tree',
  giftCreatedSub: 'Only {name} can open it on Dec 25.',
  giftRecipientsLabel: 'Choose recipient',
  giftNoRecipientsYet: 'No one else has joined this tree yet. Share the tree link so your friends can join and receive gifts.',
  giftOnlyRecipientBody: 'Only {name} can open this gift.',
  giftAreYouRecipient: 'Are you {name}? Recover with your code',
  joinTitle: 'What’s your name?',
  joinSub: 'A private key is saved in this browser so only you can open your gifts on Dec 25.',
  joinNameLabel: 'Name',
  joinNamePlaceholder: 'e.g. Lucía, Mateo…',
  joinBtn: 'Join tree',
  joinNameTaken: 'That name is already on this tree. Use “Recover session” if it’s you.',
  joinRecoverToggle: 'Already joined? Recover session',
  joinNewToggle: 'New here? Join',
  joinRecoverSub: 'Pick your name and enter your recovery code to restore your session in this browser.',
  joinRecoverBtn: 'Restore session',
  joinRecoverWrong: 'That recovery code doesn’t match {name}.',
  myKeyTitle: 'Recovery key',
  myKeySub: 'Saved for {name} in this browser. Keep this code or link to switch devices.',
  myKeyCodeLabel: 'Recovery code',
  myKeySwitchUser: 'Switch person',
  myTrees: 'My trees',
  treesSidebarTitle: 'My trees',
  treesSidebarEmpty: 'Trees you create or join appear here.',
  treesSidebarCreate: 'Create tree',
  treesSidebarJoin: 'Join with code',
  treesSidebarCreated: 'Created',
  treesSidebarInvited: 'Invited',
  treesSidebarActive: 'Active',
  treesSidebarRemove: 'Remove from list',
  loadingTree: 'Loading tree…',
  upload3dLimitBadge: '1 per person',
  upload3dLimitBtn: 'Limit reached',
  upload3dLimitReached:
    '1 per person. Search above for unlimited 3D models.',
  ornament3dLimitToast: 'Limit reached: 1 image-to-3D per person',
  confirm3dTitle: 'Generate 3D ornament?',
  confirm3dBody:
    'Takes ~3 min in the background. Uses your 1 image-to-3D conversion.',
  confirm3dCancel: 'Cancel',
  confirm3dConfirm: 'Generate',
  generating3dBgBannerTitle: 'Generating 3D ornament…',
  generating3dBgBannerSub: 'Takes ~3 min. You can keep decorating.',
} as const;

export function buildCopy(raw: LocaleStrings): Copy {
  const {
    giftsCountOne,
    giftsCountMany,
    photosCountOne,
    photosCountMany,
    photoCreditsOne,
    photoCreditsMany,
    unlockCountdownReady,
    unlockCountdownDays,
    ...rest
  } = raw;

  return {
    ...DEFAULT_SECRET_STRINGS,
    ...rest,
    giftsCount: (n: number) => (n === 1 ? giftsCountOne : giftsCountMany.replace('{n}', String(n))),
    photosCount: (n: number) => (n === 1 ? photosCountOne : photosCountMany.replace('{n}', String(n))),
    photoCredits: (n: number) =>
      n === 1 ? photoCreditsOne : photoCreditsMany.replace('{n}', String(n)),
    unlockCountdown: (days: number) =>
      days <= 0 ? unlockCountdownReady : unlockCountdownDays.replace('{days}', String(days)),
  };
}
