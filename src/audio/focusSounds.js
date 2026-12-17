/**
 * Real-time Web Audio API Focus Soundscape & Binaural/Hz Frequency Mixer.
 * Supports layering an Ambient track (Rain/Ocean/Space) AND a Hz track simultaneously.
 */
export const FOCUS_TRACKS = [
  { id: "rain", group: "Ambient", label: "Rain", desc: "Soft steady rainfall" },
  { id: "ocean", group: "Ambient", label: "Ocean", desc: "Rhythmic coastal surf" },
  { id: "space", group: "Ambient", label: "Space", desc: "Deep cosmic drone" },
  { id: "gamma40", group: "Hz Sounds", label: "40 Hz Gamma", desc: "Peak focus & memory (200/240 Hz)" },
  { id: "beta14", group: "Hz Sounds", label: "14 Hz Beta", desc: "Alert study (180/194 Hz)" },
  { id: "alpha10", group: "Hz Sounds", label: "10 Hz Alpha", desc: "Calm reading flow (160/170 Hz)" },
  { id: "hz528", group: "Hz Sounds", label: "528 Hz Tone", desc: "Warm harmonic clarity" }
];

const VOLUME_BOOST = 4.0;

export function createFocusSounds() {
  let ctx = null;
  let masterGain = null;
  let limiter = null;
  let muted = false;
  const groupVolumes = { Ambient: 0.5, "Hz Sounds": 0.4 };
  const activeByGroup = { Ambient: null, "Hz Sounds": null };

  function ensureContext() {
    if (typeof window === "undefined") return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      ctx = new AudioCtx();
      limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 10;
      limiter.ratio.value = 10;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.12;
      limiter.connect(ctx.destination);

      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : VOLUME_BOOST;
      masterGain.connect(limiter);
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }

  function createNoiseBuffer(audioCtx, type = "pink", seconds = 5) {
    const length = audioCtx.sampleRate * seconds;
    const buffer = audioCtx.createBuffer(2, length, audioCtx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const out = buffer.getChannelData(ch);
      if (type === "pink") {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < length; i++) {
          const w = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520;
          b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.0168980;
          out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.045;
          b6 = w * 0.115926;
        }
      } else {
        let lastOut = 0;
        for (let i = 0; i < length; i++) {
          const w = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.02 * w) / 1.02;
          out[i] = lastOut * 2.4;
        }
      }
    }
    return buffer;
  }

  function stopGroup(group) {
    const entry = activeByGroup[group];
    if (!entry || !ctx) return;
    activeByGroup[group] = null;
    const now = ctx.currentTime;
    entry.gainNode.gain.cancelScheduledValues(now);
    entry.gainNode.gain.setValueAtTime(entry.gainNode.gain.value, now);
    entry.gainNode.gain.linearRampToValueAtTime(0.0001, now + 0.25);
    setTimeout(() => { try { entry.stopFn(); } catch (_) {} }, 280);
  }

  function stopAll() {
    stopGroup("Ambient");
    stopGroup("Hz Sounds");
  }

  function playBinaural(audioCtx, trackGain, leftHz, rightHz) {
    const merger = audioCtx.createChannelMerger(2);
    const oscL = audioCtx.createOscillator();
    const oscR = audioCtx.createOscillator();
    const sub = audioCtx.createOscillator();
    const subGain = audioCtx.createGain();
    const toneGain = audioCtx.createGain();

    oscL.type = "sine"; oscR.type = "sine";
    oscL.frequency.value = leftHz; oscR.frequency.value = rightHz;
    sub.type = "sine"; sub.frequency.value = leftHz * 0.5;
    subGain.gain.value = 0.18; toneGain.gain.value = 0.24;

    oscL.connect(merger, 0, 0);
    oscR.connect(merger, 0, 1);
    merger.connect(toneGain);
    sub.connect(subGain);
    subGain.connect(trackGain);
    toneGain.connect(trackGain);

    oscL.start(); oscR.start(); sub.start();
    return () => { oscL.stop(); oscR.stop(); sub.stop(); };
  }

  function play(trackId) {
    const meta = FOCUS_TRACKS.find((t) => t.id === trackId);
    if (!meta) return getActiveTracks();
    const group = meta.group;

    if (activeByGroup[group]?.id === trackId) {
      stopGroup(group);
      return getActiveTracks();
    }

    const audioCtx = ensureContext();
    if (!audioCtx) return getActiveTracks();

    stopGroup(group);
    const now = audioCtx.currentTime;
    const trackGain = audioCtx.createGain();
    trackGain.gain.setValueAtTime(0.0001, now);
    trackGain.gain.linearRampToValueAtTime(groupVolumes[group], now + 0.35);
    trackGain.connect(masterGain);

    let stopFn = () => {};
    if (trackId === "rain") {
      const src = audioCtx.createBufferSource();
      src.buffer = createNoiseBuffer(audioCtx, "pink", 5);
      src.loop = true;
      const lp = audioCtx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1850;
      const hp = audioCtx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 180;
      const lfo = audioCtx.createOscillator(); const lfoG = audioCtx.createGain();
      lfo.frequency.value = 0.14; lfoG.gain.value = 320;
      lfo.connect(lfoG); lfoG.connect(lp.frequency);
      src.connect(hp); hp.connect(lp); lp.connect(trackGain);
      src.start(); lfo.start();
      stopFn = () => { src.stop(); lfo.stop(); };
    } else if (trackId === "ocean") {
      const src = audioCtx.createBufferSource();
      src.buffer = createNoiseBuffer(audioCtx, "brown", 6);
      src.loop = true;
      const sf = audioCtx.createBiquadFilter(); sf.type = "lowpass"; sf.frequency.value = 460; sf.Q.value = 0.8;
      const wg = audioCtx.createGain(); wg.gain.value = 0.55;
      const lfo = audioCtx.createOscillator();
      const lfoF = audioCtx.createGain(); const lfoA = audioCtx.createGain();
      lfo.frequency.value = 0.11; lfoF.gain.value = 320; lfoA.gain.value = 0.35;
      lfo.connect(lfoF); lfoF.connect(sf.frequency);
      lfo.connect(lfoA); lfoA.connect(wg.gain);
      src.connect(sf); sf.connect(wg); wg.connect(trackGain);
      src.start(); lfo.start();
      stopFn = () => { src.stop(); lfo.stop(); };
    } else if (trackId === "space") {
      const freqs = [55, 82.5, 110, 165];
      const filter = audioCtx.createBiquadFilter(); filter.type = "lowpass"; filter.frequency.value = 360;
      const lfo = audioCtx.createOscillator(); const lfoG = audioCtx.createGain();
      lfo.frequency.value = 0.08; lfoG.gain.value = 180;
      lfo.connect(lfoG); lfoG.connect(filter.frequency);
      const oscs = freqs.map((f, idx) => {
        const osc = audioCtx.createOscillator(); const g = audioCtx.createGain();
        osc.type = idx % 2 === 0 ? "sine" : "triangle"; osc.frequency.value = f;
        g.gain.value = 0.16 / (idx + 1);
        osc.connect(g); g.connect(filter); osc.start();
        return osc;
      });
      filter.connect(trackGain); lfo.start();
      stopFn = () => { oscs.forEach((o) => o.stop()); lfo.stop(); };
    } else if (trackId === "gamma40") {
      stopFn = playBinaural(audioCtx, trackGain, 200, 240);
    } else if (trackId === "beta14") {
      stopFn = playBinaural(audioCtx, trackGain, 180, 194);
    } else if (trackId === "alpha10") {
      stopFn = playBinaural(audioCtx, trackGain, 160, 170);
    } else if (trackId === "hz528") {
      const osc = audioCtx.createOscillator(); const sub = audioCtx.createOscillator();
      const g1 = audioCtx.createGain(); const g2 = audioCtx.createGain();
      osc.type = "sine"; osc.frequency.value = 528; sub.type = "sine"; sub.frequency.value = 264;
      g1.gain.value = 0.16; g2.gain.value = 0.12;
      osc.connect(g1); sub.connect(g2); g1.connect(trackGain); g2.connect(trackGain);
      osc.start(); sub.start();
      stopFn = () => { osc.stop(); sub.stop(); };
    }

    activeByGroup[group] = { id: trackId, gainNode: trackGain, stopFn };
    return getActiveTracks();
  }

  function setGroupVolume(group, v) {
    groupVolumes[group] = Math.max(0, Math.min(1, v));
    const entry = activeByGroup[group];
    if (entry && ctx) {
      entry.gainNode.gain.setTargetAtTime(groupVolumes[group], ctx.currentTime, 0.05);
    }
  }

  function setVolume(v) {
    setGroupVolume("Ambient", v);
    setGroupVolume("Hz Sounds", v);
  }

  function toggleMute() {
    muted = !muted;
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : VOLUME_BOOST, ctx.currentTime, 0.04);
    }
    return muted;
  }

  function getActiveTracks() {
    return Object.values(activeByGroup).filter(Boolean).map((e) => e.id);
  }

  function getActiveTrack() {
    const active = getActiveTracks();
    return active[0] || null;
  }

  return {
    tracks: FOCUS_TRACKS,
    play,
    stop: stopAll,
    setVolume,
    setGroupVolume,
    toggleMute,
    isMuted: () => muted,
    getActiveTracks,
    getActiveTrack,
    getBoostMultiplier: () => VOLUME_BOOST
  };
}
