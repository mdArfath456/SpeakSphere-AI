import crypto from 'crypto';

export const GUEST_TOKEN_PREFIX = 'ssg1';
export const GUEST_UID_PREFIX = 'guest_';
export const GUEST_TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_GUEST_STORY_IMAGE_CACHE = 40;
const GUEST_STORY_IMAGE_TTL_MS = 20 * 60 * 1000;

// Ephemeral signing key per server boot unless explicitly configured via env
const EPHEMERAL_SIGNING_KEY = crypto.randomBytes(32);

// Ephemeral in-memory image cache for Guests (strictly zero disk persistence)
const guestStoryImageCache = new Map();

function getSigningSecret() {
  const configured = String(process.env.GUEST_SESSION_SECRET || '').trim();
  if (configured.length >= 16) {
    return Buffer.from(configured, 'utf-8');
  }
  return EPHEMERAL_SIGNING_KEY;
}

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const padded = String(str || '')
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(String(str || '').length / 4) * 4, '=');
  return Buffer.from(padded, 'base64');
}

function signPayload(payloadB64) {
  return toBase64Url(
    crypto.createHmac('sha256', getSigningSecret()).update(payloadB64).digest(),
  );
}

/**
 * Mints a cryptographically signed, short-lived Guest session token.
 * No user record or database entry is created.
 */
export function issueGuestSessionToken({ nowMs = Date.now(), ttlMs = GUEST_TOKEN_TTL_MS } = {}) {
  const issuedAt = Number(nowMs) || Date.now();
  const safeTtl = Math.max(60_000, Math.min(24 * 60 * 60 * 1000, Number(ttlMs) || GUEST_TOKEN_TTL_MS));
  const exp = issuedAt + safeTtl;
  const uid = `${GUEST_UID_PREFIX}${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const payload = {
    typ: 'guest',
    uid,
    role: 'guest',
    iat: issuedAt,
    exp,
  };
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const sigB64 = signPayload(payloadB64);
  return {
    uid,
    token: `${GUEST_TOKEN_PREFIX}.${payloadB64}.${sigB64}`,
    issuedAt: new Date(issuedAt).toISOString(),
    expiresAt: new Date(exp).toISOString(),
    expMs: exp,
  };
}

/**
 * Verifies a signed Guest Bearer token with constant-time HMAC comparison.
 */
export function verifyGuestSessionToken(rawToken, { nowMs = Date.now() } = {}) {
  if (typeof rawToken !== 'string') {
    return { ok: false, status: 401, error: 'Invalid guest session token.' };
  }
  const token = rawToken.trim();
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== GUEST_TOKEN_PREFIX) {
    return { ok: false, status: 401, error: 'Invalid guest session format.' };
  }
  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64 || token.length > 1024) {
    return { ok: false, status: 401, error: 'Malformed guest session token.' };
  }

  const expectedSig = signPayload(payloadB64);
  const actualBuf = Buffer.from(sigB64, 'utf-8');
  const expectedBuf = Buffer.from(expectedSig, 'utf-8');
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return { ok: false, status: 401, error: 'Guest session signature is invalid.' };
  }

  let parsed = null;
  try {
    parsed = JSON.parse(fromBase64Url(payloadB64).toString('utf-8'));
  } catch {
    return { ok: false, status: 401, error: 'Corrupted guest session payload.' };
  }

  if (
    !parsed
    || parsed.typ !== 'guest'
    || parsed.role !== 'guest'
    || typeof parsed.uid !== 'string'
    || !parsed.uid.startsWith(GUEST_UID_PREFIX)
    || typeof parsed.exp !== 'number'
  ) {
    return { ok: false, status: 401, error: 'Invalid guest session claims.' };
  }

  if (nowMs > parsed.exp) {
    return { ok: false, status: 401, error: 'Guest session expired. Refreshing guest access.' };
  }

  return {
    ok: true,
    user: {
      uid: parsed.uid,
      email: '',
      emailVerified: false,
      isGuest: true,
      role: 'guest',
    },
  };
}

export function isGuestTokenCandidate(token) {
  return typeof token === 'string' && token.trim().startsWith(`${GUEST_TOKEN_PREFIX}.`);
}

export function extractClientIp(req) {
  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return String(req?.ip || req?.socket?.remoteAddress || 'unknown').slice(0, 64);
}

// --- Ephemeral In-Memory Guest StoryWorld Asset Store (zero disk writes) ---

function makeGuestImageKey(uid, storyId, assetId) {
  return `${String(uid || '')}:${String(storyId || '')}:${String(assetId || '')}`;
}

function pruneGuestStoryImageCache(now = Date.now()) {
  for (const [k, entry] of guestStoryImageCache.entries()) {
    if (now - entry.createdAt > GUEST_STORY_IMAGE_TTL_MS) {
      guestStoryImageCache.delete(k);
    }
  }
  while (guestStoryImageCache.size > MAX_GUEST_STORY_IMAGE_CACHE) {
    const oldest = guestStoryImageCache.keys().next().value;
    if (!oldest) break;
    guestStoryImageCache.delete(oldest);
  }
}

export function findGuestStoryImage({ uid, storyId, assetId }) {
  pruneGuestStoryImageCache();
  const key = makeGuestImageKey(uid, storyId, assetId);
  const entry = guestStoryImageCache.get(key);
  if (!entry) return null;
  return {
    buffer: entry.buffer,
    mimeType: entry.mimeType,
    ext: entry.ext,
    renderMode: entry.mimeType === 'image/svg+xml' ? 'svg' : 'raster',
    inMemory: true,
  };
}

export function saveGuestStoryImage({ uid, storyId, assetId, mimeType, ext, buffer }) {
  pruneGuestStoryImageCache();
  const key = makeGuestImageKey(uid, storyId, assetId);
  guestStoryImageCache.set(key, {
    uid: String(uid || ''),
    storyId: String(storyId || ''),
    assetId: String(assetId || ''),
    mimeType,
    ext,
    buffer,
    createdAt: Date.now(),
  });
  return { inMemory: true, mimeType, ext };
}

export function deleteGuestStoryAssets({ uid, storyId }) {
  const prefix = `${String(uid || '')}:${String(storyId || '')}:`;
  let deleted = false;
  for (const key of guestStoryImageCache.keys()) {
    if (key.startsWith(prefix)) {
      guestStoryImageCache.delete(key);
      deleted = true;
    }
  }
  return deleted;
}
