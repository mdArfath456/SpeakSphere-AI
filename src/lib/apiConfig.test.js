import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildApiUrl,
  buildWebSocketUrl,
  isOriginAllowed,
  normalizeApiBaseUrl,
  parseAllowedOrigins,
} from './apiConfig.js';

test('normalizeApiBaseUrl keeps valid http/https origins and strips trailing slashes', () => {
  assert.equal(normalizeApiBaseUrl('https://speaksphere-ai.onrender.com/'), 'https://speaksphere-ai.onrender.com');
  assert.equal(normalizeApiBaseUrl('http://localhost:3000///'), 'http://localhost:3000');
  assert.equal(normalizeApiBaseUrl('  https://api.example.com/v1/  '), 'https://api.example.com/v1');
  assert.equal(normalizeApiBaseUrl('javascript:alert(1)'), '');
  assert.equal(normalizeApiBaseUrl(''), '');
});

test('buildApiUrl supports same-origin and cross-origin Render backends', () => {
  assert.equal(buildApiUrl('/api/health', ''), '/api/health');
  assert.equal(
    buildApiUrl('/api/health', 'https://speaksphere-ai.onrender.com/'),
    'https://speaksphere-ai.onrender.com/api/health',
  );
  assert.equal(
    buildApiUrl('api/ai/tutor', 'https://speaksphere-ai.onrender.com'),
    'https://speaksphere-ai.onrender.com/api/ai/tutor',
  );
  assert.equal(
    buildApiUrl('https://other.example.com/test', 'https://speaksphere-ai.onrender.com'),
    'https://other.example.com/test',
  );
});

test('buildWebSocketUrl converts https Render backend to wss and supports local fallback', () => {
  assert.equal(
    buildWebSocketUrl('/api/live-voice', { baseUrl: 'https://speaksphere-ai.onrender.com/' }),
    'wss://speaksphere-ai.onrender.com/api/live-voice',
  );
  assert.equal(
    buildWebSocketUrl('/api/live-voice', { baseUrl: 'http://localhost:3000' }),
    'ws://localhost:3000/api/live-voice',
  );
  assert.equal(
    buildWebSocketUrl('/api/live-voice', {
      baseUrl: '',
      currentProtocol: 'https:',
      currentHost: 'speaksphere.vercel.app',
    }),
    'wss://speaksphere.vercel.app/api/live-voice',
  );
});

test('parseAllowedOrigins and isOriginAllowed enforce exact origins and explicit wildcard subdomains', () => {
  const allowed = parseAllowedOrigins(
    'https://speaksphere.vercel.app/, https://*.vercel.app',
    'http://localhost:5173',
  );
  assert.equal(isOriginAllowed('https://speaksphere.vercel.app', allowed), true);
  assert.equal(isOriginAllowed('https://speaksphere-preview-123.vercel.app', allowed), true);
  assert.equal(isOriginAllowed('http://localhost:5173', allowed), true);
  assert.equal(isOriginAllowed('https://evil.example.com', allowed), false);
  assert.equal(isOriginAllowed('https://notvercel.app', allowed), false);
  assert.equal(isOriginAllowed('http://speaksphere.vercel.app', allowed), false);
});
