/* 停格 TINGGE · 背景音樂
   有上傳音樂就放那首（site/music）；沒有就用瀏覽器即時生成的展廳環境音樂（不需要版權）。
   瀏覽器規定：有聲音的播放要等訪客第一次點擊或按鍵才能開始，所以第一次互動時自動開始。 */
(() => {
  const { $, caps } = window.STILL;
  const VOL = 0.22;                         /* 音量：0～1 */
  let mode = 'ambient', audio = null, amb = null, on = false, wanted = true, ducked = false, broken = '';
  try { wanted = localStorage.getItem('still-music') !== 'off'; } catch (e) {}

  /* ---- 生成式環境音樂：慢慢換的和弦，加上偶爾落下的單音，像展廳裡的空氣 ---- */
  function ambient() {
    const ac = new AudioContext(), master = ac.createGain(), lp = ac.createBiquadFilter(), rev = ac.createConvolver(), wet = ac.createGain();
    master.gain.value = 0; lp.type = 'lowpass'; lp.frequency.value = 1400; wet.gain.value = .55;
    const len = ac.sampleRate * 4, ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    rev.buffer = ir; lp.connect(master); lp.connect(rev); rev.connect(wet); wet.connect(master); master.connect(ac.destination);
    const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const CHORDS = [[48, 55, 59, 64], [45, 52, 55, 60], [41, 48, 52, 57], [43, 50, 55, 59]];   /* Cmaj7 Am7 Fmaj7 G */
    const BELL = [72, 74, 76, 79, 81, 84];
    let k = 0, timers = [];
    function pad() {
      const t = ac.currentTime, ch = CHORDS[k++ % CHORDS.length];
      ch.forEach((m) => {
        [-4, 4].forEach((det) => {
          const o = ac.createOscillator(), g = ac.createGain();
          o.type = 'sine'; o.frequency.value = hz(m); o.detune.value = det;
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.05, t + 3); g.gain.linearRampToValueAtTime(.04, t + 7); g.gain.linearRampToValueAtTime(0, t + 10.5);
          o.connect(g); g.connect(lp); o.start(t); o.stop(t + 11);
        });
      });
      timers.push(setTimeout(pad, 8000));
    }
    function bell() {
      const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
      o.type = 'triangle'; o.frequency.value = hz(BELL[Math.floor(Math.random() * BELL.length)]);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.035, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + 4);
      o.connect(g); g.connect(lp); o.start(t); o.stop(t + 4.2);
      timers.push(setTimeout(bell, 2500 + Math.random() * 5000));
    }
    pad(); bell();
    return { ac, master, stop() { timers.forEach(clearTimeout); timers = []; ac.close(); } };
  }

  function fade(to, ms) {
    if (mode === 'ambient' && amb) { const g = amb.master.gain, t = amb.ac.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(to, t + ms / 1000); return; }
    if (!audio) return;
    const from = audio.volume, t0 = performance.now();
    const step = (t) => { const p = Math.min(1, (t - t0) / ms); audio.volume = from + (to - from) * p; if (p < 1) requestAnimationFrame(step); else if (to === 0 && !on) audio.pause(); };
    requestAnimationFrame(step);
  }
  async function start() {
    if (on) return; on = true; paint();
    try {
      if (mode === 'track') {
        try { await audio.play(); }
        catch (e) {                      /* 這台手機放不了這個檔（例如 iPhone 不支援 WebM）：改放展廳環境音樂 */
          if (e && e.name === 'NotAllowedError') throw e;
          toAmbient();
        }
      }
      if (mode === 'ambient') { if (!amb) amb = ambient(); await Promise.race([amb.ac.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]); if (amb.ac.state !== 'running') throw new Error('blocked'); }
      fade(ducked ? 0 : VOL, 2500);
    } catch (e) { on = false; paint(); }
  }
  function toAmbient() { if (audio) { audio.pause(); audio.removeAttribute('src'); } audio = null; mode = 'ambient'; broken = current; }
  function stop() { on = false; paint(); fade(0, 800); if (amb) setTimeout(() => { if (!on && amb) amb.ac.suspend(); }, 900); }
  function paint() {
    const b = $('music'); if (!b) return;
    if (on) b.classList.remove('hint');
    b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on));
    b.querySelector('.music-label').textContent = on ? '音樂 開' : '音樂 關';
    b.setAttribute('aria-label', on ? '關閉背景音樂' : '開啟背景音樂');
  }
  $('music').addEventListener('click', (e) => {
    e.stopPropagation(); wanted = !on;
    try { localStorage.setItem('still-music', wanted ? 'on' : 'off'); } catch (err) {}
    wanted ? start() : stop();
  });
  /* 第一次互動就開始（除非訪客之前關掉過）。
     手機要「手指放開」或「點一下」才算允許播放，所以多聽幾種事件；成功播放後才移除。 */
  const EV = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];
  const first = async (e) => {
    if (e && e.target && e.target.closest && e.target.closest('#music')) return;
    if (!wanted || on || location.hash === '#lighttable') return;
    await start();
    if (on) EV.forEach((t) => removeEventListener(t, first, true));
  };
  EV.forEach((t) => addEventListener(t, first, true));
  /* 一進來就試著自動播放；瀏覽器擋下時，按鈕發光提示，等第一次點擊再開始 */
  async function autoplay() {
    if (!wanted || on || location.hash === '#lighttable') return;
    await start();
    const ok = on && (mode === 'track' ? audio && !audio.paused : amb && amb.ac.state === 'running');
    if (!ok) { on = false; if (amb) amb.ac.suspend(); paint(); $('music').classList.add('hint'); }
  }
  setTimeout(autoplay, 400);
  /* 看影片時先把音樂降下來，影片停了再回來 */
  window.STILL.duck = (d) => { ducked = d; if (on) fade(d ? 0 : VOL, 600); };
  /* 進光桌時不放音樂 */
  window.addEventListener('still:route', (e) => { $('music').hidden = e.detail.back; if (e.detail.back && on) { stop(); wanted = true; } });
  paint();

  /* 即時同步：光桌一換音樂，前台馬上換（不用重新整理） */
  let current = '';
  function use(id) {
    if (id === current) return; current = id;
    const playing = on;
    if (playing) { on = false; if (audio) audio.pause(); if (amb) { amb.stop(); amb = null; } }
    if (id && id !== broken) {
      audio = new Audio(); audio.loop = true; audio.preload = 'auto'; audio.playsInline = true;
      audio.addEventListener('error', () => { if (mode !== 'track' || current !== id) return; const was = on; on = false; toAmbient(); if (was) start(); }, { once: true });
      audio.src = BLOB(id); mode = 'track';
    }
    else { audio = null; mode = 'ambient'; }
    if (playing) start(); else if (wanted) autoplay();
  }
  caps.then((c) => {
    if (!c.db) return;
    c.db.doc('site/music').onSnapshot((s) => use(s.exists && s.data().assetId ? s.data().assetId : ''), () => {});
  });
})();
