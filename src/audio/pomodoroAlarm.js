/**
 * Synthesizes a realistic mechanical spring-wound Pomodoro bell alarm
 * using Web Audio API (no external audio assets required).
 */
const VOLUME_BOOST = 4.0;

export function createPomodoroAlarm() {
  let ctx = null;
  let boostGain = null;
  let limiter = null;
  let ringing = false;
  let burstTimerId = null;

  function ensureContext() {
    if (typeof window === "undefined") return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      ctx = new AudioCtx();
      limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2;
      limiter.knee.value = 8;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.1;
      limiter.connect(ctx.destination);

      boostGain = ctx.createGain();
      boostGain.gain.value = VOLUME_BOOST;
      boostGain.connect(limiter);
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function unlock() {
    ensureContext();
  }

  function triggerSingleStrike(audioCtx, startTime, volume = 0.24) {
    // Inharmonic partials of a small stamped steel/brass mechanical timer bell
    const partials = [
      { freq: 1920, gain: 1.0, decay: 0.28 },
      { freq: 3180, gain: 0.62, decay: 0.22 },
      { freq: 5260, gain: 0.42, decay: 0.16 },
      { freq: 7490, gain: 0.22, decay: 0.11 }
    ];

    const strikeMaster = audioCtx.createGain();
    strikeMaster.gain.setValueAtTime(0.0001, startTime);
    strikeMaster.gain.linearRampToValueAtTime(volume, startTime + 0.003);
    strikeMaster.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.30);
    strikeMaster.connect(boostGain || audioCtx.destination);

    for (const p of partials) {
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(p.freq, startTime);

      g.gain.setValueAtTime(p.gain, startTime);
      g.gain.exponentialRampToValueAtTime(0.001, startTime + p.decay);

      osc.connect(g);
      g.connect(strikeMaster);
      osc.start(startTime);
      osc.stop(startTime + p.decay + 0.02);
    }
  }

  function scheduleRingBurst() {
    if (!ringing) return;
    const audioCtx = ensureContext();
    if (audioCtx) {
      const now = audioCtx.currentTime + 0.02;
      // 18 rapid mechanical clapper strikes over ~1.15s ("DRRRRRRING!")
      const strikeCount = 18;
      const interval = 0.062;
      for (let i = 0; i < strikeCount; i++) {
        const taper = i === strikeCount - 1 ? 0.34 : 0.22;
        triggerSingleStrike(audioCtx, now + i * interval, taper);
      }
    }
    burstTimerId = setTimeout(scheduleRingBurst, 1950);
  }

  function start() {
    if (ringing) return;
    ringing = true;
    scheduleRingBurst();
  }

  function stop() {
    ringing = false;
    if (burstTimerId !== null) {
      clearTimeout(burstTimerId);
      burstTimerId = null;
    }
  }

  function isRinging() {
    return ringing;
  }

  function playTick(isTock = false) {
    const audioCtx = ensureContext();
    if (!audioCtx || audioCtx.state !== "running") return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(isTock ? 1480 : 1760, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.018);

    g.gain.setValueAtTime(0.035, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.022);

    osc.connect(g);
    g.connect(boostGain || audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.025);
  }

  return { unlock, start, stop, isRinging, playTick, getBoostMultiplier: () => VOLUME_BOOST };
}
