export type { Locale } from './locales/meta';

export type FoliageStyle = 'spruce' | 'alpine' | 'frosted' | 'cedar';
export type SnowStyle = 'none' | 'dusting' | 'flocked';
export type TopperStyle = 'star' | 'finial' | 'bow' | 'halo' | 'none';
export type LightsStyle = 'warm' | 'candle' | 'twinkle' | 'multicolor' | 'off';
export type OrnamentsStyle = 'atelier' | 'brass' | 'crimson' | 'ceramic' | 'none';
export type GarlandStyle = 'brass-beads' | 'ribbon' | 'none';
export type PotStyle = 'linen' | 'terracotta' | 'brass';
export type PolaroidFrameStyle = 'classic' | 'cream' | 'linen' | 'brass';

export interface TreeConfig {
  foliage: FoliageStyle;
  snow: SnowStyle;
  topper: TopperStyle;
  lights: LightsStyle;
  ornaments: OrnamentsStyle;
  garland: GarlandStyle;
  pot: PotStyle;
}

export interface PolaroidPhoto {
  id: string;
  /** Square-cropped texture for crisp 3D Polaroid rendering */
  dataUrl: string;
  /** Full-resolution original aspect-ratio image for zoom-in lightbox viewing */
  fullDataUrl?: string;
  caption: string;
  frameStyle: PolaroidFrameStyle;
  /** Vertical placement along tree foliage (0.14 bottom -> 0.84 top) */
  heightRatio: number;
  /** Horizontal angle around the tree in radians */
  angle: number;
  /** Slight natural hanging tilt in radians */
  tilt: number;
  /** Horizontal spin offset in radians around the hanging clip */
  spin?: number;
  /** Size multiplier */
  scale: number;
}

export type GiftWrap =
  | 'linen'
  | 'kraft'
  | 'spruce'
  | 'crimson'
  | 'brass'
  | 'tartan'
  | 'nordic'
  | 'botanical'
  | 'striped'
  | 'starlight'
  | 'polka'
  | 'kraft-stars'
  | 'gingham'
  | 'herringbone'
  | 'foil-emerald';

export type GiftRibbon =
  | 'crimson'
  | 'brass'
  | 'cream'
  | 'spruce'
  | 'navy'
  | 'burgundy'
  | 'silver'
  | 'twine';

export type GiftShape =
  | 'cube'
  | 'tall'
  | 'wide'
  | 'cylinder'
  | 'hatbox'
  | 'hexagon'
  | 'pillow'
  | 'pyramid';

export interface TreeMember {
  /** Display name or nickname chosen when joining the tree */
  name: string;
  /** RSA-OAEP public key (JWK) so anyone can encrypt gifts for this person */
  publicKeyJwk: JsonWebKey;
  /** Member's RSA-OAEP private key (PKCS8) encrypted with AES-GCM derived from their personal secret code */
  encryptedPrivateKey: string;
  /** PBKDF2 salt (base64) */
  salt: string;
  /** AES-GCM IV (base64) */
  iv: string;
  joinedAt: number;
}

export interface RecipientKeyBundle {
  /** RSA-OAEP public key (JWK) so anyone can encrypt gifts for this recipient without knowing their secret */
  publicKeyJwk: JsonWebKey;
  /** Recipient's RSA-OAEP private key (PKCS8) encrypted with AES-GCM derived from their ONE secret code */
  encryptedPrivateKey: string;
  /** PBKDF2 salt (base64) used to wrap the private key */
  salt: string;
  /** AES-GCM IV (base64) used to wrap the private key */
  iv: string;
  /** Optional hint for the recipient's secret code */
  hint?: string;
}

export interface GiftItem {
  id: string;
  from: string;
  to: string;
  message: string;
  /** AES-GCM encrypted message (base64) when protected */
  encryptedMessage?: string;
  /** Hybrid RSA-OAEP wrapped AES key (base64) for per-recipient encryption */
  encryptedKey?: string;
  /** PBKDF2 salt (base64) for legacy per-gift encryption */
  secretSalt?: string;
  /** AES-GCM IV (base64) for encrypted message */
  secretIv?: string;
  /** Optional hint to help the recipient remember the secret code */
  secretHint?: string;
  /** Per-recipient key bundle stored once on the first gift for this recipient */
  recipientKeyBundle?: RecipientKeyBundle;
  wrap: GiftWrap;
  ribbon: GiftRibbon;
  shape: GiftShape;
  createdAt: number;
  angle: number;
  radius: number;
}

export type CustomOrnamentStatus = 'pending' | 'ready' | 'failed';

export interface CustomOrnament {
  id: string;
  name: string;
  /** Permanent Cloudflare R2 URL served by the Worker (empty while pending) */
  modelUrl: string;
  /** Replicate prediction ID used to resume background polling across refreshes */
  predictionId?: string;
  /** Background generation state (defaults to 'ready' when omitted) */
  status?: CustomOrnamentStatus;
  /** Error message if generation failed */
  error?: string;
  /** Compact square thumbnail data URL for the panel list */
  thumbDataUrl: string;
  /** Vertical placement along tree foliage (0.14 bottom -> 0.84 top) */
  heightRatio: number;
  /** Horizontal angle around the tree in radians */
  angle: number;
  /** Size multiplier (0.7 -> 1.5) */
  scale: number;
  /** Horizontal spin offset in radians */
  spin: number;
  createdAt: number;
}

export interface TreeRecord {
  code: string;
  name: string;
  config: TreeConfig;
  polaroids: PolaroidPhoto[];
  gifts: GiftItem[];
  members?: TreeMember[];
  customOrnaments?: CustomOrnament[];
}

export const POLAROID_CAPTION_MAX_LENGTH = 32;
export const DEFAULT_POLAROID_SCALE = 0.8;

export const DEFAULT_TREE_CONFIG: TreeConfig = {
  foliage: 'cedar',
  snow: 'dusting',
  topper: 'star',
  lights: 'candle',
  ornaments: 'atelier',
  garland: 'brass-beads',
  pot: 'linen',
};
