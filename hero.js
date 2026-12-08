/* 停格 TINGGE · 首頁作品框輪播（前台與光桌預覽共用）
   框裡一次只放一個畫面，依序輪播：照片／公告／LED 電視牆。
   設定存在 site/hero：{ slides:[{type:'photo',workId} | {type:'notice',title,text} | {type:'led',text,color}], speed:'slow'|'mid'|'fast', auto:true } */
window.STILL_HERO = (() => {
  const { esc, score, pad } = window.STILL;
  const SPEED = {                       /* 每個畫面停多久、換場多久、LED 字每秒走幾 px */
    slow: { dwell: 8000, fade: 1600, px: 90 },
    mid:  { dwell: 5500, fade: 1100, px: 140 },
    fast: { dwell: 3500, fade: 700,  px: 220 }
  };
  const LED = { amber: '#ffb238', red: '#ff4b3a', green: '#59f08a', white: '#f4efe6' };
  const MAX = 12;
  const clampN = (v, lo, hi, d) => { v = +v; return isFinite(v) && v ? Math.min(hi, Math.max(lo, Math.round(v))) : d; };
  const ledColor = (c) => LED[c] ? LED[c] : /^#[0-9a-f]{6}$/i.test(c || '') ? c : LED.amber;   /* 預設色名，或自訂的 #色碼 */
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* 舊格式（照片＋公告＋跑馬燈疊在一起）轉成一個一個的畫面 */
  function normalize(c) {
    c = c || {};
    let slides = Array.isArray(c.slides) ? c.slides.slice(0, MAX) : null;
    if (!slides) {
      slides = [];
      if (c.noticeOn && c.noticeText) slides.push({ type: 'notice', title: c.noticeTitle || '公告', text: c.noticeText });
      slides.push({ type: 'photo', workId: c.workId || '' });
      if (c.tickerOn && (c.ticker || []).length) slides.push({ type: 'led', text: c.ticker.join('　◆　'), color: 'amber' });
    }
    if (!slides.length) slides = [{ type: 'photo', workId: '' }];
    return { slides, speed: SPEED[c.speed] ? c.speed : 'slow', auto: c.auto !== false };
  }

  /* 把設定換成實際要放的畫面：照片找到作品，「自動」用分數最高的，找不到的照片就跳過 */
  function resolve(cfg, works) {
    const pics = works.filter((w) => !w.video && w.assetId);
    const best = [...pics].sort((a, b) => score(b) - score(a))[0];
    const out = [];
    cfg.slides.forEach((s) => {
      if (s.type === 'photo') { const w = (s.workId && pics.find((p) => p.id === s.workId)) || (!s.workId && best); if (w) out.push({ type: 'photo', w }); }
      else if (s.type === 'notice' && (s.title || s.text)) out.push({ type: 'notice', title: s.title || '公告', text: s.text || '' });
      else if (s.type === 'led' && s.text) out.push({ type: 'led', text: s.text, color: ledColor(s.color), size: clampN(s.size, 50, 160, 100), dot: clampN(s.dot, 3, 14, 6) });
    });
    if (!out.length && best) out.push({ type: 'photo', w: best });
    return out;
  }

  function slideHTML(s, i) {
    if (s.type === 'photo') return '<div class="hc-slide hc-photo" data-i="' + i + '" data-work="' + esc(s.w.id) + '"><img src="' + esc(BLOB(s.w.assetId)) + '" alt="' + esc(s.w.concept || '作品') + '" decoding="async"></div>';
    if (s.type === 'notice') return '<div class="hc-slide hc-notice" data-i="' + i + '"><div class="hc-n"><span class="hc-n-k">公告 · Notice</span><h3 class="hc-n-t">' + esc(s.title) + '</h3>' +
      (s.text ? '<p class="hc-n-p">' + esc(s.text) + '</p>' : '') + '<span class="hc-n-sign">停格 TINGGE</span></div></div>';
    return '<div class="hc-slide hc-led" data-i="' + i + '" style="--led:' + s.color + ';--ls:' + (s.size / 100) + ';--dot:' + s.dot + 'px"><div class="hc-led-run"><span>' + esc(s.text) + '</span></div><i class="hc-led-dots" aria-hidden="true"></i></div>';
  }
  function plaque(s, i, n) {
    const no = '<span class="st-no">No. ' + pad(i + 1) + ' / ' + pad(n) + '</span>';
    if (s.type === 'photo') return no + '<span class="st-plaque-title">' + esc(s.w.branch || '作品') + '</span><span class="st-plaque-meta">' + esc(s.w.concept || '') + '</span>';
    if (s.type === 'notice') return no + '<span class="st-plaque-title">公告</span><span class="st-plaque-meta">' + esc(s.title) + '</span>';
    return no + '<span class="st-plaque-title">LED 電視牆</span><span class="st-plaque-meta">' + esc(s.text.slice(0, 40)) + '</span>';
  }

  /* 放進一個容器，回傳 { set(cfg, works), go(i) } */
  function mount(el, opts) {
    opts = opts || {};
    el.innerHTML =
      '<div class="st-mat hc-mat"><div class="hc-screen" tabindex="0" aria-live="off"></div></div>' +
      '<div class="hc-foot">' +
        '<div class="hc-bar"><button type="button" class="hc-btn" data-hc="prev" aria-label="上一個">←</button>' +
        '<span class="hc-segs"></span>' +
        '<button type="button" class="hc-btn" data-hc="next" aria-label="下一個">→</button>' +
        '<button type="button" class="hc-btn hc-play" data-hc="play" aria-label="暫停輪播">❚❚</button></div>' +
        '<span class="st-plaque hc-plaque" style="opacity:1;transform:none"></span>' +
      '</div>';
    const screen = el.querySelector('.hc-screen'), segs = el.querySelector('.hc-segs'), plq = el.querySelector('.hc-plaque'), playBtn = el.querySelector('.hc-play');
    let shown = [], cfg = normalize(), key = '', cur = -1, timer = 0, left = 0, t0 = 0, run = null, hover = false, stopped = false;

    const sp = () => SPEED[cfg.speed];
    const paused = () => hover || stopped || !cfg.auto || document.hidden;
    function clear() { clearTimeout(timer); timer = 0; }
    function arm() {                     /* 依剩下的時間排下一張；暫停時記住還剩多少 */
      clear(); el.classList.toggle('is-paused', paused());
      if (run) paused() ? run.pause() : run.play();
      if (paused() || shown.length < 2) return;
      t0 = performance.now(); timer = setTimeout(() => go(cur + 1), left);
    }
    function hold() { if (timer) { left = Math.max(300, left - (performance.now() - t0)); } arm(); }

    function go(i, manual) {
      const n = shown.length; if (!n) return;
      i = (i % n + n) % n;
      const prev = screen.querySelector('.hc-slide.is-on');
      const next = screen.querySelector('.hc-slide[data-i="' + i + '"]');
      if (run) { run.cancel(); run = null; }
      if (prev && prev !== next) { prev.classList.remove('is-on'); prev.classList.add('is-off'); setTimeout(() => prev.classList.remove('is-off'), sp().fade + 50); }
      next.classList.remove('is-off'); void next.offsetWidth; next.classList.add('is-on');
      cur = i;
      el.style.setProperty('--fade', sp().fade + 'ms');
      left = sp().dwell;
      const s = shown[i];
      if (s.type === 'led' && !still()) {    /* LED：字從右邊進、整句跑完才換下一張 */
        const r = next.querySelector('.hc-led-run span'), W = screen.clientWidth, w = r.scrollWidth;
        const ms = Math.max(2500, (W + w) / sp().px * 1000);
        run = r.animate([{ transform: 'translateX(' + W + 'px)' }, { transform: 'translateX(' + -w + 'px)' }], { duration: ms, easing: 'linear', delay: Math.min(400, sp().fade / 2), fill: 'both' });
        left = ms + Math.min(400, sp().fade / 2);
      }
      segs.querySelectorAll('.hc-seg').forEach((b, k) => {
        b.classList.toggle('is-done', k < i); b.classList.remove('is-cur'); b.setAttribute('aria-current', k === i ? 'true' : 'false');
        if (k === i) { b.style.setProperty('--dur', left + 'ms'); void b.offsetWidth; b.classList.add('is-cur'); }
      });
      plq.innerHTML = plaque(s, i, n);
      el.dataset.kind = s.type;
      if (manual) left = Math.max(left, sp().dwell);
      arm();
    }

    function set(c, works) {
      cfg = normalize(c);
      const next = resolve(cfg, works || []);
      const k = JSON.stringify([cfg.speed, cfg.auto, next.map((s) => s.type === 'photo' ? ['p', s.w.id, s.w.assetId, s.w.concept, s.w.branch] : s)]);
      if (k === key) return; key = k;
      const keep = cur;
      shown = next; clear(); if (run) { run.cancel(); run = null; }
      screen.innerHTML = shown.map(slideHTML).join('') || '<div class="hc-slide is-on hc-empty">PHOTO</div>';
      segs.innerHTML = shown.length > 1 ? shown.map((s, k2) => '<button type="button" class="hc-seg" data-hc="' + k2 + '" aria-label="第 ' + (k2 + 1) + ' 個：' + ({ photo: '照片', notice: '公告', led: 'LED 電視牆' })[s.type] + '"><i></i></button>').join('') : '';
      el.classList.toggle('is-single', shown.length < 2);
      if (!shown.length) { plq.innerHTML = '<span class="st-no">No. 01</span><span class="st-plaque-title">停格</span><span class="st-plaque-meta">作品上架後會出現在這裡。</span>'; return; }
      cur = -1; go(Math.min(Math.max(0, keep), shown.length - 1));
    }

    /* 手動：按鈕、小格、左右滑、鍵盤方向鍵 */
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-hc]');
      if (b) {
        e.stopPropagation();
        const a = b.dataset.hc;
        if (a === 'prev') go(cur - 1, true); else if (a === 'next') go(cur + 1, true);
        else if (a === 'play') { stopped = !stopped; playBtn.textContent = stopped ? '▶' : '❚❚'; playBtn.setAttribute('aria-label', stopped ? '繼續輪播' : '暫停輪播'); arm(); }
        else go(+a, true);
        return;
      }
      if (dragged) return;
      const ph = e.target.closest('.hc-photo.is-on');
      if (ph && opts.onOpen) opts.onOpen(ph.dataset.work);
    });
    let sx = null, dragged = false;
    screen.addEventListener('pointerdown', (e) => { sx = e.clientX; dragged = false; });
    screen.addEventListener('pointerup', (e) => {
      if (sx == null) return; const dx = e.clientX - sx; sx = null;
      if (Math.abs(dx) > 40) { dragged = true; go(cur + (dx < 0 ? 1 : -1), true); setTimeout(() => { dragged = false; }, 50); }
    });
    screen.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { go(cur + 1, true); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { go(cur - 1, true); e.preventDefault(); }
      if (e.key === 'Enter' && shown[cur] && shown[cur].type === 'photo' && opts.onOpen) opts.onOpen(shown[cur].w.id);
    });
    if (opts.hoverPause !== false) {
      el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { hover = true; hold(); } });
      el.addEventListener('pointerleave', () => { if (hover) { hover = false; arm(); } });
    }
    document.addEventListener('visibilitychange', hold);
    return { set, go: (i) => go(i, true) };
  }

  return { normalize, mount, SPEED, LED, MAX, ledColor };
})();
