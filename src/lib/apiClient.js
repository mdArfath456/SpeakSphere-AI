import { auth } from '../firebase/config.js';
import { buildApiUrl } from './apiConfig.js';
import {
  getGuestSession,
  isGuestSessionActive,
  refreshGuestSessionToken,
} from './guestSession.js';

export async function getActiveAuthToken(forceRefresh = false) {
  const firebaseUser = auth.currentUser;
  if (firebaseUser) {
    return firebaseUser.getIdToken(forceRefresh);
  }
  const guestSession = getGuestSession();
  if (guestSession?.token) {
    if (forceRefresh || (guestSession.expMs && Date.now() > guestSession.expMs - 15_000)) {
      return refreshGuestSessionToken();
    }
    return guestSession.token;
  }
  return '';
}

export async function callAiEndpoint(path, payload) {
  const hasSession = Boolean(auth.currentUser || isGuestSessionActive());
  if (!hasSession) {
    throw new Error('Please sign in or continue as guest first to use AI coaching features.');
  }

  const doPost = async (forceRefresh = false) => {
    const token = await getActiveAuthToken(forceRefresh);
    if (!token) {
      throw new Error('Please sign in or continue as guest first to use AI coaching features.');
    }
    return fetch(buildApiUrl(path), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
  };

  let response = await doPost(false);
  if (response.status === 401 && (auth.currentUser || isGuestSessionActive())) {
    response = await doPost(true);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || 'Could not reach the AI coach right now.');
  }
  return data;
}
