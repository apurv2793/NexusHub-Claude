// Synthesized sound for the 3D Citadel (ported from prototypes/citadel-p0/citadel-3d.html).
// Orchestral pad + drums during a duel, ambience (birds by day, crickets by night) and SFX.
// Nothing is created until ensure() runs after a user gesture (browser autoplay rules).

export function createAudio(initialOn) {
  const st = { on: !!initialOn, battle: false, night: 0 };
  let ac = null, master = null, verb = null, mus = null, sfxBus = null, noiseB = null;
  let musicT = 0, drumT = 0, ambT = 0;
  const live = [];

  function osc(type, f, t, dur, vol, dest, o = {}) {
    const os = ac.createOscillator(), g = ac.createGain();
    os.type = type; os.frequency.setValueAtTime(f, t);
    if (o.to) os.frequency.exponentialRampToValueAtTime(o.to, t + (o.tt || dur));
    if (o.det) os.detune.value = o.det;
    const at = o.at || 0.005;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + at);
    if (o.hold) g.gain.setValueAtTime(vol, t + o.hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let n = os;
    if (o.lp) { const f2 = ac.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = o.lp; os.connect(f2); n = f2; }
    n.connect(g); g.connect(dest || sfxBus); os.start(t); os.stop(t + dur + 0.05);
  }
  function noise(t, dur, vol, type, f, dest, o = {}) {
    const s = ac.createBufferSource(); s.buffer = noiseB;
    const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t);
    if (o.to) fl.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    fl.Q.value = o.q || 0.8;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + (o.at || 0.004)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(dest || sfxBus); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  const mf = (n) => 440 * Math.pow(2, (n - 69) / 12);

  function startMusic() {
    const CH = [[50, 57, 62, 65], [46, 53, 58, 62], [53, 57, 60, 65], [48, 55, 60, 64], [50, 57, 62, 65], [43, 50, 58, 62], [45, 52, 57, 61], [45, 52, 57, 64]];
    let i = 0;
    const bar = () => {
      if (!ac) return;
      const t = ac.currentTime + 0.05, ch = CH[i++ % CH.length], L = 6.4;
      ch.forEach((n, k) => { [-7, 7].forEach((d) => osc('sawtooth', mf(n), t, L + 1.5, 0.018, mus, { at: 1.8, hold: L - 0.5, det: d, lp: 900 + k * 120 })); });
      osc('sine', mf(ch[0] - 12), t, L + 1, 0.06, mus, { at: 1, hold: L - 1 });
      osc('sine', mf(ch[0] - 12) * 1.5, t, 1.6, 0.12, mus, { to: mf(ch[0] - 12), tt: 0.3 });
      [0, 1, 2, 3, 2, 1, 2, 3].forEach((a, j) => osc('triangle', mf(ch[a] + 12), t + 0.4 + j * 0.75, 1.4, 0.022, mus));
      if (i % 2 === 0) [0, 2, 3, 1].forEach((a, j) => osc('sine', mf(ch[a] + 24), t + 1.2 + j * 1.5, 2, 0.012, mus, { at: 0.3 }));
      musicT = setTimeout(bar, L * 1000);
    };
    bar();
    drumT = setInterval(() => {
      if (!ac || !st.battle) return;
      const t = ac.currentTime + 0.02;
      [0, 0.33, 0.66, 0.99, 1.16].forEach((o, k) => { osc('sine', k === 3 ? 70 : 95, t + o, 0.45, k === 0 ? 0.28 : 0.16, mus, { to: 42, tt: 0.3 }); noise(t + o, 0.12, 0.05, 'lowpass', 900, mus); });
    }, 1330);
  }

  function startAmb() {
    const s = ac.createBufferSource(); s.buffer = noiseB; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.4;
    const g = ac.createGain(); g.gain.value = 0.028;
    const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 0.018;
    lfo.connect(lg); lg.connect(g.gain); lfo.start(); s.connect(f); f.connect(g); g.connect(master); s.start();
    live.push(s, lfo);
    ambT = setInterval(() => {
      if (!ac) return;
      const t = ac.currentTime + Math.random() * 0.5;
      if (st.night < 0.5) {
        if (Math.random() < 0.5) { const b = 2400 + Math.random() * 1600; for (let k = 0; k < 2 + Math.floor(Math.random() * 3); k++) osc('sine', b, t + k * 0.11, 0.09, 0.012, master, { to: b * (1.2 + Math.random() * 0.3), tt: 0.07 }); }
      } else for (let k = 0; k < 6; k++) osc('sine', 4300, t + k * 0.05, 0.03, 0.006, master);
    }, 1700);
  }

  function ensure() {
    if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ac = new AC();
      master = ac.createGain(); master.gain.value = st.on ? 0.55 : 0; master.connect(ac.destination);
      const len = ac.sampleRate * 2.6, ir = ac.createBuffer(2, len, ac.sampleRate);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
      verb = ac.createConvolver(); verb.buffer = ir; const vg = ac.createGain(); vg.gain.value = 0.5; verb.connect(vg); vg.connect(master);
      mus = ac.createGain(); mus.gain.value = 0.32; mus.connect(master); mus.connect(verb);
      sfxBus = ac.createGain(); sfxBus.gain.value = 0.8; sfxBus.connect(master);
      const sv = ac.createGain(); sv.gain.value = 0.25; sfxBus.connect(sv); sv.connect(verb);
      const nb = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), nd = nb.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      noiseB = nb;
      startMusic(); startAmb();
    } catch (e) { console.warn('citadel audio unavailable', e); ac = null; }
  }

  function sfx(k) {
    if (!ac || !st.on) return;
    const t = ac.currentTime + 0.005;
    if (k === 'clash') { noise(t, 0.16, 0.5, 'highpass', 2200); [1870, 2730, 3910].forEach((f, i) => osc('sine', f * (0.97 + Math.random() * 0.06), t, 0.55 - i * 0.12, 0.06, null)); osc('sine', 140, t, 0.2, 0.3, null, { to: 60 }); }
    if (k === 'block') { osc('sine', 180, t, 0.18, 0.3, null, { to: 70 }); noise(t, 0.06, 0.25, 'bandpass', 1400); osc('sine', 1250, t, 0.3, 0.035, null); }
    if (k === 'whoosh') noise(t, 0.28, 0.16, 'bandpass', 500, null, { to: 2600, at: 0.08, q: 1.2 });
    if (k === 'cast') { osc('sine', 300, t, 0.5, 0.08, null, { to: 1300, tt: 0.35 }); noise(t, 0.4, 0.06, 'highpass', 5000, null, { at: 0.1 }); }
    if (k === 'horn') [62, 69].forEach((n, i) => [-5, 5].forEach((d) => osc('sawtooth', mf(n), t + i * 0.35, 1.2, 0.05, null, { at: 0.08, hold: 0.7, det: d, lp: 1300 })));
    if (k === 'fanfare') [62, 66, 69, 74].forEach((n, i) => [-6, 6].forEach((d) => osc('sawtooth', mf(n), t + i * 0.18, i === 3 ? 1.8 : 0.5, 0.05, null, { at: 0.03, hold: i === 3 ? 1.2 : 0.3, det: d, lp: 2200 })));
    if (k === 'alert') [0, 0.2].forEach((o, i) => osc('triangle', i ? 784 : 659, t + o, 0.35, 0.08, null));
    if (k === 'blip') osc('square', 520 + Math.random() * 120, t, 0.03, 0.012, null, { lp: 2000 });
    if (k === 'tick') osc('sine', 1600, t, 0.05, 0.02, null);
    if (k === 'chime') [880, 1320, 1760].forEach((f, i) => osc('sine', f, t + i * 0.09, 1.4, 0.04, null));
    if (k === 'pop') { noise(t, 0.25, 0.2, 'lowpass', 1800); osc('sine', 600 + Math.random() * 400, t + 0.05, 0.5, 0.02, null); }
  }

  return {
    ensure,
    sfx,
    setOn(on) { st.on = !!on; if (ac && master) master.gain.setTargetAtTime(st.on ? 0.55 : 0, ac.currentTime, 0.1); },
    setBattle(b) { st.battle = !!b; },
    setNight(n) { st.night = n; },
    dispose() {
      clearTimeout(musicT); clearInterval(drumT); clearInterval(ambT);
      live.forEach((n) => { try { n.stop(); } catch { /* already stopped */ } });
      if (ac) { try { ac.close(); } catch { /* closed */ } }
      ac = null;
    },
  };
}
