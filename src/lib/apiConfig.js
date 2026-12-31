/**
 * Pure URL & origin helpers supporting both:
 * 1) Same-origin deployment (local dev / single Render Web Service) when VITE_API_BASE_URL is empty.
 * 2) Split deployment (Vercel frontend + Render backend) when VITE_API_BASE_URL is set.
 */

export function normalizeApiBaseUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    const trimmedPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${trimmedPath}`;
  } catch {
    return '';
  }
}

export function getApiBaseUrl() {
  try {
    return normalizeApiBaseUrl(import.meta.env?.VITE_API_BASE_URL || '');
  } catch {
    return '';
  }
}

export function buildApiUrl(path, baseUrl = getApiBaseUrl()) {
  const safePath = String(path || '').trim();
  if (!safePath) return baseUrl || '/';
  if (/^https?:\/\//i.test(safePath)) return safePath;
  const normalizedPath = safePath.startsWith('/') ? safePath : `/${safePath}`;
  const cleanBase = normalizeApiBaseUrl(baseUrl);
  return cleanBase ? `${cleanBase}${normalizedPath}` : normalizedPath;
}

export function buildWebSocketUrl(
  path = '/api/live-voice',
  {
    baseUrl = getApiBaseUrl(),
    currentProtocol = typeof window !== 'undefined' ? window.location.protocol : 'https:',
    currentHost = typeof window !== 'undefined' ? window.location.host : 'localhost:3000',
  } = {},
) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const cleanBase = normalizeApiBaseUrl(baseUrl);
  if (cleanBase) {
    const parsed = new URL(cleanBase);
    const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    const trimmedPath = parsed.pathname.replace(/\/+$/, '');
    return `${wsProtocol}//${parsed.host}${trimmedPath}${normalizedPath}`;
  }
  const wsProtocol = currentProtocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProtocol}//${currentHost}${normalizedPath}`;
}

export function normalizeOrigin(rawOrigin) {
  const clean = String(rawOrigin || '').trim();
  if (!clean) return '';
  if (clean.startsWith('https://*.') || clean.startsWith('http://*.')) {
    return clean.replace(/\/+$/, '').toLowerCase();
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin.toLowerCase();
  } catch {
    return '';
  }
}

export function parseAllowedOrigins(...rawValues) {
  const origins = new Set();
  for (const raw of rawValues) {
    if (!raw) continue;
    const parts = String(raw).split(',');
    for (const part of parts) {
      const normalized = normalizeOrigin(part);
      if (normalized) origins.add(normalized);
    }
  }
  return Array.from(origins);
}

export function isOriginAllowed(origin, allowedOrigins = []) {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  for (const entry of allowedOrigins) {
    const pattern = normalizeOrigin(entry);
    if (!pattern) continue;
    if (pattern === normalized) return true;
    if (pattern.includes('*.')) {
      const [scheme, hostPattern] = pattern.split('://*.');
      const [originScheme, originHost] = normalized.split('://');
      if (
        scheme === originScheme
        && hostPattern
        && originHost
        && originHost.endsWith(`.${hostPattern}`)
        && !originHost.includes('..')
      ) {
        return true;
      }
    }
  }
  return false;
}
