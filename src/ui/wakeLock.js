/**
 * Screen Wake Lock manager for Studly.
 * Keeps the device screen awake during study sessions, re-acquires automatically
 * on tab focus or release, and arms on first user gesture if the browser requires it.
 */
const STORAGE_KEY = "studly_wake_lock";

let sentinel = null;
let enabled = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) !== "off" : true;
let listenersBound = false;
let gestureArmed = false;
let activeState = false;
const subscribers = new Set();

function notify() {
  const status = getWakeLockStatus();
  for (const cb of subscribers) {
    try { cb(status); } catch (_) {}
  }
}

export function getWakeLockStatus() {
  const supported = typeof navigator !== "undefined" && "wakeLock" in navigator;
  return {
    supported,
    enabled,
    active: Boolean(sentinel && !sentinel.released && activeState)
  };
}

async function requestLock() {
  if (!enabled || typeof navigator === "undefined" || !("wakeLock" in navigator)) return false;
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return false;
  if (sentinel && !sentinel.released) return true;

  try {
    sentinel = await navigator.wakeLock.request("screen");
    activeState = true;
    sentinel.addEventListener("release", () => {
      activeState = false;
      notify();
      if (enabled && document.visibilityState === "visible") {
        setTimeout(() => { requestLock(); }, 250);
      }
    });
    notify();
    return true;
  } catch (_) {
    activeState = false;
    armOnFirstGesture();
    notify();
    return false;
  }
}

function armOnFirstGesture() {
  if (gestureArmed || typeof window === "undefined") return;
  gestureArmed = true;
  const retry = () => {
    gestureArmed = false;
    window.removeEventListener("pointerdown", retry, true);
    window.removeEventListener("keydown", retry, true);
    if (enabled) requestLock();
  };
  window.addEventListener("pointerdown", retry, { capture: true, once: true });
  window.addEventListener("keydown", retry, { capture: true, once: true });
}

export async function setWakeLockEnabled(nextEnabled) {
  enabled = Boolean(nextEnabled);
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  } catch (_) {}

  if (!enabled) {
    if (sentinel && !sentinel.released) {
      try { await sentinel.release(); } catch (_) {}
    }
    sentinel = null;
    activeState = false;
    notify();
    return getWakeLockStatus();
  }

  await requestLock();
  return getWakeLockStatus();
}

export function initWakeLock(onChange) {
  if (typeof onChange === "function") {
    subscribers.add(onChange);
    onChange(getWakeLockStatus());
  }

  if (!listenersBound && typeof document !== "undefined") {
    listenersBound = true;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && enabled) {
        requestLock();
      }
    });
    window.addEventListener("focus", () => {
      if (enabled) requestLock();
    });
  }

  if (enabled) {
    requestLock();
  }

  return {
    getStatus: getWakeLockStatus,
    ensure: () => requestLock(),
    setEnabled: setWakeLockEnabled,
    toggle: () => setWakeLockEnabled(!enabled)
  };
}
