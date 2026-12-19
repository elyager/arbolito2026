import { FormEvent, PointerEvent as ReactPointerEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box, Check, ChevronLeft, ChevronRight, Copy, Gift, KeyRound, Link2, Lock, Share2, SlidersHorizontal, Sparkles, User, X } from 'lucide-react';
import { getCopy } from '../i18n';
import { pickRandomGiftAppearance } from '../giftStyles';
import {
  buildMemberRecoveryUrl,
  createTreeMember,
  decryptGiftItem,
  encryptGiftForRecipient,
  findTreeMember,
  isGiftProtected,
  loadLegacySecret,
  MemberSession,
  normalizePersonName,
  saveMemberSession,
  verifyMemberSecret,
} from '../giftCrypto';
import { GiftItem, Locale, PolaroidPhoto, TreeMember } from '../types';

export function CreateTreeModal({
  locale,
  onCreate,
  onClose,
}: {
  locale: Locale;
  onCreate: (name: string) => void;
  onClose: () => void;
}) {
  const t = getCopy(locale);
  const [name, setName] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onCreate(name.trim() || t.defaultTreeName);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <div className="modal__head">
          <h2 className="modal__title">{t.createTitle}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.done}>
            <X size={18} />
          </button>
        </div>
        <label className="field">
          <span className="field__label">{t.nameLabel}</span>
          <input
            className="input"
            autoFocus
            maxLength={32}
            placeholder={t.namePlaceholder}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button type="submit" className="btn btn--spruce">
          <Sparkles size={16} />
          <span>{t.saveAndContinue}</span>
        </button>
      </form>
    </div>
  );
}

export function EnterCodeModal({
  locale,
  error,
  onSubmitCode,
  onClose,
}: {
  locale: Locale;
  error: string | null;
  onSubmitCode: (code: string) => void;
  onClose: () => void;
}) {
  const t = getCopy(locale);
  const [code, setCode] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    onSubmitCode(code.trim().toUpperCase());
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <div className="modal__head">
          <h2 className="modal__title">{t.enterTitle}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.done}>
            <X size={18} />
          </button>
        </div>
        <p className="modal__sub">{t.enterSub}</p>
        <label className="field">
          <input
            className="input"
            autoFocus
            placeholder={t.enterPlaceholder}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
        </label>
        {error && <p className="error-text">{error}</p>}
        <button type="submit" className="btn btn--spruce">
          {t.enterButton}
        </button>
      </form>
    </div>
  );
}

export function JoinMemberModal({
  locale,
  members,
  onJoined,
  onRecovered,
  onClose,
}: {
  locale: Locale;
  members: TreeMember[];
  onJoined: (member: TreeMember, secretCode: string) => void;
  onRecovered: (memberName: string, secretCode: string) => void;
  onClose?: () => void;
}) {
  const t = getCopy(locale);
  const [mode, setMode] = useState<'join' | 'recover'>('join');
  const [name, setName] = useState('');
  const [selectedRecoverName, setSelectedRecoverName] = useState(members[0]?.name ?? '');
  const [recoverCode, setRecoverCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || busy) return;

    const existing = findTreeMember(members, trimmed);
    if (existing) {
      setError(t.joinNameTaken);
      setSelectedRecoverName(existing.name);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const { member, secretCode } = await createTreeMember(trimmed);
      onJoined(member, secretCode);
    } finally {
      setBusy(false);
    }
  };

  const handleRecover = async (e: FormEvent) => {
    e.preventDefault();
    const targetName = selectedRecoverName.trim();
    const code = recoverCode.trim();
    if (!targetName || !code || busy) return;

    const member = findTreeMember(members, targetName);
    if (!member) return;

    setBusy(true);
    setError(null);
    try {
      const ok = await verifyMemberSecret(member, code);
      if (!ok) {
        setError(t.joinRecoverWrong.replace('{name}', member.name));
      } else {
        onRecovered(member.name, code.toUpperCase());
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      {mode === 'join' ? (
        <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleJoin}>
          <div className="modal__head">
            <h2 className="modal__title">{t.joinTitle}</h2>
            {onClose && (
              <button type="button" className="icon-btn" onClick={onClose} aria-label={t.done}>
                <X size={18} />
              </button>
            )}
          </div>
          <p className="modal__sub">{t.joinSub}</p>

          <label className="field">
            <span className="field__label">{t.joinNameLabel}</span>
            <input
              className="input"
              autoFocus
              required
              maxLength={32}
              placeholder={t.joinNamePlaceholder}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
            />
          </label>

          {error && <p className="error-text">{error}</p>}

          <button type="submit" className="btn btn--spruce" disabled={busy}>
            <User size={16} />
            <span>{t.joinBtn}</span>
          </button>

          {members.length > 0 && (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                setError(null);
                setMode('recover');
              }}
            >
              <KeyRound size={15} />
              <span>{t.joinRecoverToggle}</span>
            </button>
          )}
        </form>
      ) : (
        <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleRecover}>
          <div className="modal__head">
            <h2 className="modal__title">{t.joinRecoverBtn}</h2>
            {onClose && (
              <button type="button" className="icon-btn" onClick={onClose} aria-label={t.done}>
                <X size={18} />
              </button>
            )}
          </div>
          <p className="modal__sub">{t.joinRecoverSub}</p>

          <div className="field">
            <span className="field__label">{t.joinNameLabel}</span>
            <div className="recipient-chips">
              {members.map((m) => {
                const isSelected =
                  normalizePersonName(selectedRecoverName) === normalizePersonName(m.name);
                return (
                  <button
                    key={m.name}
                    type="button"
                    className={`recipient-chip${isSelected ? ' is-active' : ''}`}
                    onClick={() => {
                      setSelectedRecoverName(m.name);
                      if (error) setError(null);
                    }}
                  >
                    <span>{m.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="field">
            <span className="field__label">{t.myKeyCodeLabel}</span>
            <input
              className="input"
              autoFocus
              required
              maxLength={48}
              placeholder={t.giftSecretPlaceholder}
              value={recoverCode}
              onChange={(e) => {
                setRecoverCode(e.target.value);
                if (error) setError(null);
              }}
            />
          </label>

          {error && <p className="error-text">{error}</p>}

          <button type="submit" className="btn btn--spruce" disabled={busy}>
            <KeyRound size={16} />
            <span>{t.joinRecoverBtn}</span>
          </button>

          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => {
              setError(null);
              setMode('join');
            }}
          >
            {t.joinNewToggle}
          </button>
        </form>
      )}
    </div>
  );
}

export function MyKeyModal({
  locale,
  treeCode,
  session,
  onSwitchUser,
  onCopied,
  onClose,
}: {
  locale: Locale;
  treeCode: string;
  session: MemberSession;
  onSwitchUser: () => void;
  onCopied: (msg: string) => void;
  onClose: () => void;
}) {
  const t = getCopy(locale);
  const [copiedLink, setCopiedLink] = useState(false);

  const recoveryUrl = buildMemberRecoveryUrl(treeCode, session.name, session.secretCode);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(session.secretCode);
      onCopied(t.codeCopied);
    } catch {
      onCopied(session.secretCode);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(recoveryUrl);
      setCopiedLink(true);
      onCopied(t.giftSecretLinkCopied);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      onCopied(recoveryUrl);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__head">
          <h2 className="modal__title">{t.myKeyTitle}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.done}>
            <X size={18} />
          </button>
        </div>
        <p className="modal__sub">{t.myKeySub.replace('{name}', session.name)}</p>

        <div className="field">
          <span className="field__label">{t.myKeyCodeLabel}</span>
          <div className="code-box">
            <span className="code-box__val">{session.secretCode}</span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={copyCode}>
              <Copy size={14} />
            </button>
          </div>
        </div>

        <button type="button" className="btn btn--spruce" onClick={copyLink}>
          {copiedLink ? <Check size={16} /> : <Link2 size={16} />}
          <span>{copiedLink ? t.giftSecretLinkCopied : t.giftSecretCopyLink}</span>
        </button>

        <button type="button" className="btn btn--ghost" onClick={onSwitchUser}>
          <User size={15} />
          <span>{t.myKeySwitchUser}</span>
        </button>
      </div>
    </div>
  );
}

export function LeaveGiftModal({
  locale,
  currentUser,
  members,
  onAddGift,
  onOpenShare,
  onClose,
}: {
  locale: Locale;
  currentUser: string;
  members: TreeMember[];
  onAddGift: (gift: Omit<GiftItem, 'id' | 'createdAt' | 'angle' | 'radius'>) => void;
  onOpenShare: () => void;
  onClose: () => void;
}) {
  const t = getCopy(locale);
  const possibleRecipients = members.filter(
    (m) => normalizePersonName(m.name) !== normalizePersonName(currentUser)
  );

  const [selectedTo, setSelectedTo] = useState(possibleRecipients[0]?.name ?? '');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const targetMember = findTreeMember(possibleRecipients, selectedTo) ?? possibleRecipients[0] ?? null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedMessage = message.trim();
    if (!targetMember || !trimmedMessage || submitting) return;

    setSubmitting(true);
    try {
      const encrypted = await encryptGiftForRecipient(trimmedMessage, targetMember.publicKeyJwk);
      const { shape, wrap, ribbon } = pickRandomGiftAppearance();
      onAddGift({
        from: currentUser,
        to: targetMember.name,
        message: '',
        ...encrypted,
        wrap,
        ribbon,
        shape,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <div className="modal__head">
          <h2 className="modal__title">{t.giftModalTitle}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.done}>
            <X size={18} />
          </button>
        </div>
        <p className="modal__sub">{t.giftModalSub}</p>

        {possibleRecipients.length === 0 ? (
          <>
            <p className="modal__sub" style={{ margin: 0 }}>
              {t.giftNoRecipientsYet}
            </p>
            <button
              type="button"
              className="btn btn--spruce"
              onClick={() => {
                onClose();
                onOpenShare();
              }}
            >
              <Share2 size={16} />
              <span>{t.share}</span>
            </button>
          </>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label className="field">
                <span className="field__label">{t.giftFromLabel}</span>
                <input className="input" value={currentUser} readOnly />
              </label>

              <label className="field">
                <span className="field__label">{t.giftToLabel}</span>
                <select
                  className="input"
                  value={targetMember?.name ?? ''}
                  onChange={(e) => setSelectedTo(e.target.value)}
                >
                  {possibleRecipients.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="recipient-chips">
              {possibleRecipients.map((m) => {
                const isSelected =
                  targetMember &&
                  normalizePersonName(targetMember.name) === normalizePersonName(m.name);
                return (
                  <button
                    key={m.name}
                    type="button"
                    className={`recipient-chip${isSelected ? ' is-active' : ''}`}
                    onClick={() => setSelectedTo(m.name)}
                  >
                    <span>{m.name}</span>
                  </button>
                );
              })}
            </div>

            <label className="field">
              <span className="field__label">{t.giftMessageLabel}</span>
              <textarea
                className="textarea"
                autoFocus
                required
                maxLength={280}
                placeholder={t.giftMessagePlaceholder}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </label>

            {targetMember && (
              <div className="secret-reuse-banner">
                <Lock size={15} />
                <span>{t.giftSecretReuseNotice.replace('{name}', targetMember.name)}</span>
              </div>
            )}

            <button type="submit" className="btn btn--spruce" disabled={submitting}>
              <Gift size={16} />
              <span>{t.giftSubmit}</span>
            </button>
          </>
        )}
      </form>
    </div>
  );
}

export function InspectGiftModal({
  locale,
  treeCode,
  gift,
  allGifts,
  members,
  currentSession,
  treeName,
  unlocked,
  onToggleUnlock,
  onSessionRestored,
  onClose,
}: {
  locale: Locale;
  treeCode: string;
  gift: GiftItem;
  allGifts: GiftItem[];
  members: TreeMember[];
  currentSession: MemberSession | null;
  treeName: string;
  unlocked: boolean;
  onToggleUnlock: () => void;
  onSessionRestored: (session: MemberSession) => void;
  onClose: () => void;
}) {
  const t = getCopy(locale);
  const recipient = gift.to || treeName;
  const protectedGift = isGiftProtected(gift);
  const isMyGift = Boolean(
    currentSession && normalizePersonName(currentSession.name) === normalizePersonName(recipient)
  );

  const [decryptedMessage, setDecryptedMessage] = useState<string | null>(() =>
    protectedGift ? null : gift.message
  );
  const [showRecoverForm, setShowRecoverForm] = useState(false);
  const [enteredCode, setEnteredCode] = useState('');
  const [secretError, setSecretError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  // Auto-open your own gifts on Dec 25 (or preview) using the session saved in this browser
  useEffect(() => {
    setSecretError(null);
    setEnteredCode('');
    setShowRecoverForm(false);

    if (!protectedGift) {
      setDecryptedMessage(gift.message);
      return;
    }

    setDecryptedMessage(null);
    if (!unlocked) return;

    const candidateSecret = isMyGift
      ? currentSession?.secretCode ?? null
      : loadLegacySecret(treeCode, recipient, gift.id);
    if (!candidateSecret) return;

    let cancelled = false;
    void decryptGiftItem(gift, allGifts, candidateSecret, members).then((plain) => {
      if (!cancelled && plain !== null) {
        setDecryptedMessage(plain);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [treeCode, gift, allGifts, members, recipient, protectedGift, unlocked, isMyGift, currentSession]);

  const handleRecoverUnlock = async (e: FormEvent) => {
    e.preventDefault();
    const candidate = enteredCode.trim();
    if (!candidate || !protectedGift || checking) return;

    setChecking(true);
    setSecretError(null);
    try {
      const plain = await decryptGiftItem(gift, allGifts, candidate, members);
      if (plain === null) {
        setSecretError(t.giftSecretWrong);
      } else {
        const normalizedCode = candidate.toUpperCase();
        saveMemberSession(treeCode, recipient, normalizedCode);
        onSessionRestored({ name: recipient, secretCode: normalizedCode });
        setDecryptedMessage(plain);
        setShowRecoverForm(false);
      }
    } finally {
      setChecking(false);
    }
  };

  const isMessageVisible = unlocked && (!protectedGift || decryptedMessage !== null);
  const lockedForOtherRecipient = unlocked && protectedGift && decryptedMessage === null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__head">
          <h2 className="modal__title">
            {isMessageVisible ? `${t.giftToPrefix}: ${recipient}` : t.giftLockedTitle}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.done}>
            <X size={18} />
          </button>
        </div>

        {isMessageVisible ? (
          <div className="gift-card">
            <div className="gift-card__seal">
              <Gift size={16} />
            </div>
            <div className="gift-card__tag">
              <div>
                <span>{t.giftFromPrefix}:</span> <strong>{gift.from}</strong>
              </div>
              <div>
                <span>{t.giftToPrefix}:</span> <strong>{recipient}</strong>
              </div>
            </div>
            <p className="gift-card__msg">“{decryptedMessage ?? gift.message}”</p>
          </div>
        ) : lockedForOtherRecipient ? (
          <div className="gift-card">
            <div className="gift-card__seal">
              <Lock size={15} />
            </div>
            <div className="gift-card__tag">
              <div>
                <span>{t.giftFromPrefix}:</span> <strong>{gift.from}</strong>
              </div>
              <div>
                <span>{t.giftToPrefix}:</span> <strong>{recipient}</strong>
              </div>
            </div>
            <p className="modal__sub" style={{ margin: '10px 0 0' }}>
              {t.giftOnlyRecipientBody.replace('{name}', recipient)}
            </p>

            {showRecoverForm ? (
              <form onSubmit={handleRecoverUnlock} style={{ marginTop: 12 }}>
                <p className="modal__sub" style={{ margin: '0 0 8px' }}>
                  {t.giftSecretPrompt.replace('{name}', recipient)}
                </p>
                <label className="field" style={{ marginBottom: 10 }}>
                  <input
                    className="input"
                    autoFocus
                    required
                    maxLength={48}
                    placeholder={t.giftSecretInputPlaceholder}
                    value={enteredCode}
                    onChange={(e) => {
                      setEnteredCode(e.target.value);
                      if (secretError) setSecretError(null);
                    }}
                  />
                </label>
                {secretError && (
                  <p className="error-text" style={{ marginBottom: 10 }}>
                    {secretError}
                  </p>
                )}
                <button
                  type="submit"
                  className="btn btn--spruce"
                  style={{ width: '100%' }}
                  disabled={checking}
                >
                  <KeyRound size={15} />
                  <span>{t.giftSecretUnlockBtn}</span>
                </button>
              </form>
            ) : (
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                style={{ marginTop: 12, width: '100%' }}
                onClick={() => setShowRecoverForm(true)}
              >
                <KeyRound size={14} />
                <span>{t.giftAreYouRecipient.replace('{name}', recipient)}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="gift-card">
            <div className="gift-card__seal">
              <Lock size={15} />
            </div>
            <div className="gift-card__tag">
              <div>
                <span>{t.giftFromPrefix}:</span> <strong>{gift.from}</strong>
              </div>
              <div>
                <span>{t.giftToPrefix}:</span> <strong>{recipient}</strong>
              </div>
            </div>
            <p className="modal__sub" style={{ margin: '10px 0 0' }}>
              {t.giftLockedBody}
            </p>
            {protectedGift && isMyGift && (
              <p className="modal__sub" style={{ margin: '8px 0 0', fontSize: 12.5 }}>
                ✓ {t.giftSecretSavedNote}
              </p>
            )}
          </div>
        )}

        <button type="button" className="btn btn--ghost" onClick={onToggleUnlock}>
          {unlocked ? t.lockAgain : t.previewUnlock}
        </button>
      </div>
    </div>
  );
}

export function ShareModal({
  locale,
  code,
  onClose,
  onCopied,
}: {
  locale: Locale;
  code: string;
  onClose: () => void;
  onCopied: (msg: string) => void;
}) {
  const t = getCopy(locale);
  const [copiedLink, setCopiedLink] = useState(false);

  const shareUrl = `${window.location.origin}${window.location.pathname}?code=${encodeURIComponent(code)}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      onCopied(t.copied);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      onCopied(shareUrl);
    }
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      onCopied(t.codeCopied);
    } catch {
      onCopied(code);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__head">
          <h2 className="modal__title">{t.shareTitle}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.done}>
            <X size={18} />
          </button>
        </div>
        <p className="modal__sub">{t.shareDesc}</p>

        <div className="field">
          <span className="field__label">{t.yourCode}</span>
          <div className="code-box">
            <span className="code-box__val">{code}</span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={copyCode}>
              <Copy size={14} />
            </button>
          </div>
        </div>

        <button type="button" className="btn btn--spruce" onClick={copyLink}>
          {copiedLink ? <Check size={16} /> : <Copy size={16} />}
          <span>{copiedLink ? t.copied : t.copyLink}</span>
        </button>
      </div>
    </div>
  );
}

export function PolaroidLightbox({
  locale,
  photos,
  activeId,
  onSelectPhoto,
  onEdit,
  onClose,
}: {
  locale: Locale;
  photos: PolaroidPhoto[];
  activeId: string;
  onSelectPhoto: (id: string) => void;
  onEdit: () => void;
  onClose: () => void;
}) {
  const t = getCopy(locale);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);
  const programmaticScrollUntilRef = useRef(0);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({ active: false, pointerId: -1, startX: 0, startScrollLeft: 0, moved: false });
  const [isDraggingTrack, setIsDraggingTrack] = useState(false);

  const activeIndex = Math.max(
    0,
    photos.findIndex((p) => p.id === activeId)
  );
  const hasMultiple = photos.length > 1;

  const scrollToIndex = useCallback(
    (index: number, behavior: ScrollBehavior = 'smooth') => {
      const track = trackRef.current;
      const slide = slideRefs.current[index];
      if (!track || !slide) return;
      const targetLeft = slide.offsetLeft + slide.offsetWidth / 2 - track.clientWidth / 2;
      if (behavior === 'smooth') {
        programmaticScrollUntilRef.current = performance.now() + 480;
      }
      track.scrollTo({ left: Math.max(0, targetLeft), behavior });
    },
    []
  );

  const goToIndex = useCallback(
    (index: number) => {
      if (photos.length === 0) return;
      const clamped = Math.max(0, Math.min(photos.length - 1, index));
      const target = photos[clamped];
      if (!target) return;
      scrollToIndex(clamped, 'smooth');
      if (target.id !== activeId) {
        onSelectPhoto(target.id);
      }
    },
    [photos, activeId, onSelectPhoto, scrollToIndex]
  );

  // Immediately center the clicked Polaroid on initial mount without visible jump
  useLayoutEffect(() => {
    scrollToIndex(activeIndex, 'auto');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-center active slide cleanly on viewport resize
  useEffect(() => {
    const onResize = () => scrollToIndex(activeIndex, 'auto');
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [activeIndex, scrollToIndex]);

  // Keyboard navigation: Left/Right arrows + Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' && hasMultiple) {
        e.preventDefault();
        goToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowLeft' && hasMultiple) {
        e.preventDefault();
        goToIndex(activeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, hasMultiple, activeIndex, goToIndex]);

  // Convert vertical mouse wheel into horizontal slider scrolling
  useEffect(() => {
    const track = trackRef.current;
    if (!track || !hasMultiple) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
        e.preventDefault();
        track.scrollLeft += e.deltaY;
      }
    };
    track.addEventListener('wheel', onWheel, { passive: false });
    return () => track.removeEventListener('wheel', onWheel);
  }, [hasMultiple]);

  // Sync active Polaroid as the user scrolls horizontally
  const scrollRafRef = useRef<number | null>(null);
  const handleTrackScroll = () => {
    if (performance.now() < programmaticScrollUntilRef.current) return;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const track = trackRef.current;
      if (!track) return;
      const center = track.scrollLeft + track.clientWidth / 2;
      let closestIdx = activeIndex;
      let minDist = Infinity;
      for (let i = 0; i < photos.length; i++) {
        const el = slideRefs.current[i];
        if (!el) continue;
        const slideCenter = el.offsetLeft + el.offsetWidth / 2;
        const dist = Math.abs(slideCenter - center);
        if (dist < minDist) {
          minDist = dist;
          closestIdx = i;
        }
      }
      const nextPhoto = photos[closestIdx];
      if (nextPhoto && nextPhoto.id !== activeId) {
        onSelectPhoto(nextPhoto.id);
      }
    });
  };

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  // Desktop mouse drag-to-scroll support (touch uses native scroll-snap)
  const handleTrackPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !hasMultiple) return;
    const track = trackRef.current;
    if (!track) return;
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startScrollLeft: track.scrollLeft,
      moved: false,
    };
  };

  const handleTrackPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const track = trackRef.current;
    if (!drag.active || !track) return;
    const dx = e.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) > 6) {
      drag.moved = true;
      setIsDraggingTrack(true);
      track.setPointerCapture(drag.pointerId);
    }
    if (drag.moved) {
      track.scrollLeft = drag.startScrollLeft - dx;
    }
  };

  const handleTrackPointerEnd = () => {
    const drag = dragStateRef.current;
    const track = trackRef.current;
    if (!drag.active) return;
    drag.active = false;
    if (drag.moved && track && track.hasPointerCapture(drag.pointerId)) {
      track.releasePointerCapture(drag.pointerId);
    }
    if (drag.moved) {
      setIsDraggingTrack(false);
      // Keep moved flag briefly so the trailing click doesn't close the backdrop
      window.setTimeout(() => {
        dragStateRef.current.moved = false;
      }, 60);
    }
  };

  const prevLabel = t.prevPhoto;
  const nextLabel = t.nextPhoto;
  const editLabel = t.editPolaroid;

  return (
    <div
      className="polaroid-zoom-backdrop"
      onClick={() => {
        if (dragStateRef.current.moved) return;
        onClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <button
        type="button"
        className="icon-btn polaroid-zoom__close"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label={t.done}
      >
        <X size={20} />
      </button>

      {hasMultiple && (
        <>
          <button
            type="button"
            className="icon-btn polaroid-slider__nav polaroid-slider__nav--prev"
            disabled={activeIndex <= 0}
            aria-label={prevLabel}
            onClick={(e) => {
              e.stopPropagation();
              goToIndex(activeIndex - 1);
            }}
          >
            <ChevronLeft size={22} />
          </button>

          <button
            type="button"
            className="icon-btn polaroid-slider__nav polaroid-slider__nav--next"
            disabled={activeIndex >= photos.length - 1}
            aria-label={nextLabel}
            onClick={(e) => {
              e.stopPropagation();
              goToIndex(activeIndex + 1);
            }}
          >
            <ChevronRight size={22} />
          </button>
        </>
      )}

      <div className="polaroid-slider__stage">
        <div
          ref={trackRef}
          className={`polaroid-slider__track${isDraggingTrack ? ' is-dragging' : ''}${hasMultiple ? '' : ' is-single'}`}
          onScroll={handleTrackScroll}
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={handleTrackPointerEnd}
          onPointerCancel={handleTrackPointerEnd}
        >
          {photos.map((photo, idx) => {
            const isActive = idx === activeIndex;
            const frameClass = `polaroid-zoom__card polaroid-zoom__card--${photo.frameStyle}`;
            return (
              <div
                key={photo.id}
                ref={(el) => {
                  slideRefs.current[idx] = el;
                }}
                className={`polaroid-slider__slide${isActive ? ' is-active' : ''}`}
              >
                <figure
                  className={frameClass}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (dragStateRef.current.moved) return;
                    if (!isActive) {
                      goToIndex(idx);
                    }
                  }}
                >
                  <div className="polaroid-zoom__img-box">
                    <img
                      src={photo.fullDataUrl || photo.dataUrl}
                      alt={photo.caption || 'Polaroid'}
                      draggable={false}
                    />
                  </div>
                  <figcaption className="polaroid-zoom__caption">{photo.caption || 'Navidad 2026'}</figcaption>
                </figure>
              </div>
            );
          })}
        </div>

        <div className="polaroid-zoom__footer" onClick={(e) => e.stopPropagation()}>
          {hasMultiple && (
            <div className="polaroid-slider__dots" role="tablist" aria-label="Polaroids">
              {photos.map((photo, idx) => (
                <button
                  key={photo.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === activeIndex}
                  aria-label={photo.caption || `Polaroid ${idx + 1}`}
                  className={`polaroid-slider__dot${idx === activeIndex ? ' is-active' : ''}`}
                  onClick={() => goToIndex(idx)}
                />
              ))}
              <span className="polaroid-slider__count">
                {activeIndex + 1} / {photos.length}
              </span>
            </div>
          )}

          <div className="polaroid-zoom__actions">
            <button type="button" className="btn btn--spruce btn--sm" onClick={onEdit}>
              <SlidersHorizontal size={15} />
              <span>{editLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function HelpModal({ locale, onClose }: { locale: Locale; onClose: () => void }) {
  const t = getCopy(locale);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__head">
          <h2 className="modal__title">{t.helpTitle}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.done}>
            <X size={18} />
          </button>
        </div>
        <ol className="help-list">
          {t.helpSteps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
        <button type="button" className="btn btn--spruce" onClick={onClose}>
          {t.done}
        </button>
      </div>
    </div>
  );
}

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: 'light' | 'dark' | 'auto';
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    }
  ) => string;
  remove?: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SITE_KEY = (
  (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
    ?.VITE_TURNSTILE_SITE_KEY || ''
).trim();

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-turnstile-script="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Turnstile')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.dataset.turnstileScript = '1';
    script.onload = () => resolve();
    script.onerror = () => {
      turnstileScriptPromise = null;
      reject(new Error('Failed to load Turnstile'));
    };
    document.head.appendChild(script);
  });
  return turnstileScriptPromise;
}

export function ConfirmOrnament3dModal({
  locale,
  previewUrl,
  fileName,
  onConfirm,
  onCancel,
}: {
  locale: Locale;
  previewUrl: string;
  fileName: string;
  onConfirm: (turnstileToken?: string) => void;
  onCancel: () => void;
}) {
  const t = getCopy(locale);
  const turnstileRef = useRef<HTMLDivElement | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileFailed, setTurnstileFailed] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return;
    let cancelled = false;
    let widgetId: string | null = null;
    setTurnstileToken(null);
    setTurnstileFailed(false);

    void loadTurnstileScript()
      .then(() => {
        if (cancelled || !turnstileRef.current || !window.turnstile) return;
        widgetId = window.turnstile.render(turnstileRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: 'light',
          callback: (token) => {
            if (!cancelled) {
              setTurnstileToken(token);
              setTurnstileFailed(false);
            }
          },
          'expired-callback': () => {
            if (!cancelled) setTurnstileToken(null);
          },
          'error-callback': () => {
            if (!cancelled) {
              setTurnstileToken(null);
              setTurnstileFailed(true);
            }
          },
        });
      })
      .catch(() => {
        if (!cancelled) setTurnstileFailed(true);
      });

    return () => {
      cancelled = true;
      if (widgetId && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [previewUrl]);

  const canConfirm = !TURNSTILE_SITE_KEY || Boolean(turnstileToken);

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-3d-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal__head">
          <h2 id="confirm-3d-title" className="modal__title">
            {t.confirm3dTitle}
          </h2>
          <button type="button" className="icon-btn" onClick={onCancel} aria-label={t.confirm3dCancel}>
            <X size={18} />
          </button>
        </div>

        <div className="confirm-3d-preview">
          <img src={previewUrl} alt={fileName || t.confirm3dTitle} />
        </div>

        {fileName && <p className="confirm-3d-filename">{fileName}</p>}

        <p className="modal__sub" style={{ marginTop: 0 }}>
          {t.confirm3dBody}
        </p>

        {TURNSTILE_SITE_KEY && (
          <div className="confirm-3d-turnstile">
            <div ref={turnstileRef} />
            {turnstileFailed && (
              <p className="field__error">Verification failed to load. Please close and try again.</p>
            )}
          </div>
        )}

        <div className="confirm-3d-actions">
          <button type="button" className="btn btn--ghost" onClick={onCancel}>
            {t.confirm3dCancel}
          </button>
          <button
            type="button"
            className="btn btn--spruce"
            disabled={!canConfirm}
            onClick={() => onConfirm(turnstileToken ?? undefined)}
          >
            <Box size={16} />
            <span>{t.confirm3dConfirm}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
