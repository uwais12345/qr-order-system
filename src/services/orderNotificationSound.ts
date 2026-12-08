const SOUND_MUTED_STORAGE_KEY = 'serveqr_customer_sound_muted_v1';
const MAX_PLAYED_KEYS = 200;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getDefaultStorage(): StorageLike | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function isOrderSoundMuted(storage: StorageLike | undefined = getDefaultStorage()): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(SOUND_MUTED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setOrderSoundMuted(
  muted: boolean,
  storage: StorageLike | undefined = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(SOUND_MUTED_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage quota or restricted context errors
  }
}

type AudioContextConstructor = new () => AudioContext;

let sharedAudioCtx: AudioContext | null = null;
const playedSoundKeys: string[] = [];

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function ensureAudioContext(): AudioContext | null {
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Unlocks the Web Audio API context during user gestures so live order chimes
 * work reliably even when updates arrive asynchronously over Socket.IO.
 */
export function unlockOrderAudioContext(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
}

export interface PlayOrderChimeResult {
  played: boolean;
  reason?: 'muted' | 'duplicate' | 'unsupported' | 'blocked';
}

export function resetPlayedOrderSoundKeysForTest(): void {
  playedSoundKeys.length = 0;
}

/**
 * Plays a gentle, short iOS-inspired two-tone harmonic chime on real order transitions.
 * Safely handles browser autoplay blocks, missing Web Audio API, and muted preferences.
 */
export async function playOrderUpdateChime(options: {
  eventKey: string;
  muted?: boolean;
  isUrgentReady?: boolean;
}): Promise<PlayOrderChimeResult> {
  const muted = options.muted ?? isOrderSoundMuted();
  if (muted) {
    return { played: false, reason: 'muted' };
  }

  if (playedSoundKeys.includes(options.eventKey)) {
    return { played: false, reason: 'duplicate' };
  }

  const ctx = ensureAudioContext();
  if (!ctx) {
    return { played: false, reason: 'unsupported' };
  }

  playedSoundKeys.push(options.eventKey);
  if (playedSoundKeys.length > MAX_PLAYED_KEYS) {
    playedSoundKeys.shift();
  }

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') {
      return { played: false, reason: 'blocked' };
    }

    const now = ctx.currentTime;
    const notes = options.isUrgentReady ? [659.25, 880, 1046.5] : [587.33, 880];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const startAt = now + idx * 0.085;
      const duration = idx === notes.length - 1 ? 0.24 : 0.14;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, startAt);

      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(0.075, startAt + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(startAt);
      osc.stop(startAt + duration + 0.02);
    });

    return { played: true };
  } catch {
    return { played: false, reason: 'blocked' };
  }
}
