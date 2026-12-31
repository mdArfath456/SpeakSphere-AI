import { useCallback, useEffect, useState } from 'react';
import { detectPWAPlatform, isStandaloneMode } from '../lib/pwaInstall.js';

function getBridge() {
  if (typeof window === 'undefined') return null;
  if (!window.__ssPwaInstall) {
    window.__ssPwaInstall = { promptEvent: null, appInstalled: false, onChange: null };
  }
  return window.__ssPwaInstall;
}

let capturedPrompt = getBridge()?.promptEvent || null;
let installedFlag = Boolean(
  getBridge()?.appInstalled || (typeof window !== 'undefined' && isStandaloneMode(window)),
);
let listenersInitialized = false;
const subscribers = new Set();

function notifySubscribers() {
  for (const listener of subscribers) {
    listener({ deferredPrompt: capturedPrompt, isInstalled: installedFlag });
  }
}

function syncFromBridge() {
  const bridge = getBridge();
  if (!bridge) return;
  if (bridge.appInstalled || isStandaloneMode(window)) {
    installedFlag = true;
    capturedPrompt = null;
    bridge.promptEvent = null;
  } else if (bridge.promptEvent) {
    capturedPrompt = bridge.promptEvent;
  }
  notifySubscribers();
}

export function initPWAInstallListeners() {
  if (listenersInitialized || typeof window === 'undefined') return;
  listenersInitialized = true;

  const bridge = getBridge();
  if (bridge) {
    if (bridge.appInstalled || isStandaloneMode(window)) {
      installedFlag = true;
      capturedPrompt = null;
      bridge.promptEvent = null;
    } else if (bridge.promptEvent) {
      capturedPrompt = bridge.promptEvent;
    }
    bridge.onChange = syncFromBridge;
  }

  const standaloneQueries = [
    '(display-mode: standalone)',
    '(display-mode: fullscreen)',
    '(display-mode: minimal-ui)',
    '(display-mode: window-controls-overlay)',
  ];
  for (const query of standaloneQueries) {
    const mq = window.matchMedia?.(query);
    mq?.addEventListener?.('change', (event) => {
      if (event.matches) {
        installedFlag = true;
        capturedPrompt = null;
        if (bridge) {
          bridge.appInstalled = true;
          bridge.promptEvent = null;
        }
        notifySubscribers();
      }
    });
  }

  if (!bridge?.nativeListenersBound) {
    if (bridge) bridge.nativeListenersBound = true;
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      if (isStandaloneMode(window) || bridge?.appInstalled) return;
      capturedPrompt = event;
      if (bridge) bridge.promptEvent = event;
      notifySubscribers();
    });

    window.addEventListener('appinstalled', () => {
      installedFlag = true;
      capturedPrompt = null;
      if (bridge) {
        bridge.appInstalled = true;
        bridge.promptEvent = null;
      }
      notifySubscribers();
    });
  }
}

// Attach immediately at module import time in case index.html bridge wasn't present
initPWAInstallListeners();

export function usePWAInstall() {
  const [state, setState] = useState(() => {
    const bridge = getBridge();
    const initialInstalled = Boolean(installedFlag || bridge?.appInstalled || isStandaloneMode());
    const initialPrompt = initialInstalled ? null : capturedPrompt || bridge?.promptEvent || null;
    return {
      deferredPrompt: initialPrompt,
      isInstalled: initialInstalled,
    };
  });

  const [isPrompting, setIsPrompting] = useState(false);

  const [platform] = useState(() => {
    if (typeof navigator === 'undefined') return detectPWAPlatform({});
    return detectPWAPlatform({
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints || 0,
      platform: navigator.platform || '',
    });
  });

  useEffect(() => {
    initPWAInstallListeners();
    const sync = (next) => setState(next);
    subscribers.add(sync);
    syncFromBridge();
    return () => {
      subscribers.delete(sync);
    };
  }, []);

  const install = useCallback(async () => {
    if (platform.isIOS) {
      return { outcome: 'unsupported' };
    }
    const bridge = getBridge();
    const promptEvent = capturedPrompt || bridge?.promptEvent || null;
    if (!promptEvent || typeof promptEvent.prompt !== 'function') {
      return { outcome: 'unsupported' };
    }

    setIsPrompting(true);
    try {
      // Trigger native prompt synchronously while the click user gesture is active
      const promptCall = promptEvent.prompt();
      capturedPrompt = null;
      if (bridge) bridge.promptEvent = null;

      await promptCall;
      const choice = await promptEvent.userChoice;

      if (choice?.outcome === 'accepted') {
        installedFlag = true;
        if (bridge) bridge.appInstalled = true;
        notifySubscribers();
        return { outcome: 'accepted' };
      }

      notifySubscribers();
      return { outcome: 'dismissed' };
    } catch {
      capturedPrompt = null;
      if (bridge) bridge.promptEvent = null;
      notifySubscribers();
      return { outcome: 'error' };
    } finally {
      setIsPrompting(false);
    }
  }, [platform.isIOS]);

  return {
    platform,
    isIOS: platform.isIOS,
    isInstalled: state.isInstalled,
    isPrompting,
    canPromptNative: Boolean(state.deferredPrompt) && !platform.isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}
