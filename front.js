/* 停格 TINGGE · 前台：讀 gallery，即時顯示光桌上架的作品 */
{
const { MENU, pad, $, esc, caps, filter, score } = window.STILL;
/* 展牆作品高度：跟著視窗高度放大，最小 300、最大 600 */
let H = 0; const wallH = () => Math.round(Math.max(300, Math.min(600, innerHeight * .58, innerWidth * .62)));
H = wallH();
let hero = {}, works = [], sec = 'work', br = '全部作品', open = -1, list = [], db = null, me = null;

/* 照片用原圖；影片用封面，右下角加上 ▶ */
const img = (w, cls) => {
  const src = w && (w.video ? w.posterId : w.assetId);
  if (!src) return '<span class="ph-empty ' + (cls || '') + '">PHOTO</span>';
  return '<img class="' + (cls || '') + '" src="' + esc(BLOB(src)) + '" alt="' + esc(w.concept || '作品') + '" loading="lazy" decoding="async">' +
    (w.video ? '<span class="play-mark" aria-hidden="true">▶' + (w.sec ? ' ' + Math.floor(w.sec / 60) + ':' + String(w.sec % 60).padStart(2, '0') : '') + '</span>' : '');
};

function nav() {
  $('rooms').innerHTML = MENU.map((m, i) =>
    '<li class="st-room' + (m.k === sec ? ' is-current' : '') + (i >= MENU.length - 2 ? ' is-end' : '') + '">' +
    '<a href="' + (m.k === 'about' ? '#about' : '#room') + '" class="st-room-label" style="text-decoration:none"' + (m.k === 'about' ? '' : ' data-go="' + m.k + '|' + esc(m.br[0]) + '"') + '>' +
    '<span class="st-eyebrow">' + pad(i + 1) + ' ' + m.en + '</span><span class="st-room-name">' + m.zh + '</span></a>' +
    (m.br.length ? '<ul class="st-branches">' + m.br.map((b, j) => '<li style="--i:' + j + '"><a href="#room" class="st-branch' + (m.k === sec && b === br ? ' is-active' : '') + '" data-go="' + m.k + '|' + esc(b) + '">' + esc(b) + '</a></li>').join('') + '</ul>' : '') +
    '</li>').join('');
}

function wall() {
  const room = MENU.find((m) => m.k === sec), ri = MENU.indexOf(room);
  list = filter(works, sec, br);
  $('path').textContent = 'Room ' + pad(ri + 1) + ' · ' + (room.path || room.zh) + ' › ' + br;
  $('here').textContent = pad(ri + 1) + ' ' + room.zh + ' › ' + br;
  $('roomTitle').textContent = br !== room.zh && br !== '全部作品' ? room.title + ' · ' + br : room.title;
  $('count').textContent = pad(list.length);
  $('emptyRoom').hidden = list.length > 0; $('prog').hidden = list.length === 0; $('track').hidden = list.length === 0;
  $('track').innerHTML = list.map((w, i) => {
    const ar = w.w && w.h ? (w.w / w.h).toFixed(3) : 1.5;
    return '<button type="button" class="st-work is-in" style="animation-delay:' + (i * .09).toFixed(2) + 's" data-open="' + i + '" aria-label="No. ' + pad(i + 1) + ' ' + esc(w.concept) + '，打開大圖">' +
      '<span class="st-mat"><span style="display:block;height:' + H + 'px;width:' + Math.round(H * ar) + 'px">' + img(w, 'st-photo').replace('class="st-photo"', 'class="st-photo" style="width:100%;height:100%"') + '</span></span>' +
      '<span class="st-plaque" style="opacity:1;transform:none"><span class="st-no">No. ' + pad(i + 1) + '</span><span class="st-plaque-title">' + esc(w.branch) + '</span><span class="st-plaque-meta">' + esc(w.concept) + '</span></span></button>';
  }).join('');
  $('track').scrollLeft = 0; dPos = 0; dDir = 1; progress();
}
function progress() {
  const t = $('track'), m = t.scrollWidth - t.clientWidth, f = m > 0 ? t.scrollLeft / m : 0, n = list.length;
  $('fill').style.setProperty('--p', Math.round(f * 100) + '%');
  $('progLabel').textContent = pad(Math.min(n, 1 + Math.round(f * Math.max(0, n - 1)))) + ' / ' + pad(n);
}
/* 首頁作品框：一次一個畫面輪播（照片／公告／LED 電視牆），內容由光桌的「首頁」設定 */
let heroBox = null;
function openWork(id) {
  const hw = works.find((w) => w.id === id); if (!hw) return;
  sec = hw.section || 'work'; br = sec === 'work' ? '全部作品' : (MENU.find((m) => m.k === sec) || { br: [''] }).br[0];
  render(); const i = list.findIndex((w) => w.id === id); show(Math.max(0, i));
}
function heroAndDoors() {
  if (!heroBox) heroBox = window.STILL_HERO.mount($('heroWork'), { onOpen: openWork });
  heroBox.set(hero, works);
  reel();
  /* 其他展廳：政治＋風景／旅行／美食／玩樂，拿掉正在看的那一間；小影片只從上方「展廳」選單進入。
     這樣不管從哪一間進去，下面都一定有「政治」可以回到一開始的全部作品。 */
  $('doors').innerHTML = MENU.filter((m) => ['work', 'landscape', 'travel', 'food', 'play'].includes(m.k) && m.k !== sec).map((m) => {
    const mine = works.filter((w) => w.section === m.k && !w.video);
    const name = m.k === 'work' ? m.path : m.zh, to = m.k === 'work' ? '全部作品' : m.br[0];
    return '<a href="#room" class="door" data-go="' + m.k + '|' + esc(to) + '"><span class="st-mat">' + img(mine[0]) + '</span>' +
      '<span class="col" style="gap:2px"><span class="st-eyebrow">' + pad(MENU.indexOf(m) + 1) + ' ' + m.en + ' · ' + pad(mine.length) + ' works</span><b>' + esc(name) + '</b></span></a>';
  }).join('');
}
function render() { nav(); wall(); heroAndDoors(); }

/* 精選專案：所有上架作品自動播成一部影片，也可以自己滑 */
const SLIDE_MS = 4500, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let rIdx = 0, rTimer = 0, rPlaying = !still, rIdle = 0, rKey = '';
function reel() {
  const key = works.map((w) => w.id + w.concept).join();
  if (key === rKey) return; rKey = key;
  $('reelEmpty').hidden = works.length > 0;
  $('reelTrack').innerHTML = works.map((w, i) => '<figure class="slide" data-slide="' + i + '" role="group" aria-label="' + pad(i + 1) + ' / ' + pad(works.length) + '">' + img(w).replace('loading="lazy"', i < 2 ? '' : 'loading="lazy"') +
    '<figcaption><span>No. ' + pad(i + 1) + ' · ' + esc((MENU.find((m) => m.k === w.section) || {}).zh || '') + ' › ' + esc(w.branch) + '</span><b>' + esc(w.concept) + '</b></figcaption></figure>').join('');
  rIdx = Math.min(rIdx, Math.max(0, works.length - 1)); go(rIdx, true);
}
function mark() {
  document.querySelectorAll('.slide').forEach((s, i) => s.classList.toggle('on', i === rIdx));
  $('reelPos').textContent = pad(works.length ? rIdx + 1 : 0) + ' / ' + pad(works.length);
}
function tick() {                      /* 進度線：跑滿就換下一張 */
  clearTimeout(rTimer); const f = $('reelFill');
  f.classList.remove('run'); f.style.width = '0'; f.style.transitionDuration = '';
  if (!rPlaying || works.length < 2) return;
  void f.offsetWidth; f.classList.add('run'); f.style.transitionDuration = SLIDE_MS + 'ms'; f.style.width = '100%';
  rTimer = setTimeout(() => go(rIdx + 1), SLIDE_MS);
}
function go(i, instant) {
  if (!works.length) { mark(); return; }
  rIdx = (i + works.length) % works.length; const t = $('reelTrack');
  t.scrollTo({ left: rIdx * t.clientWidth, behavior: instant || still ? 'auto' : 'smooth' });
  mark(); tick();
}
function setPlay(on) { rPlaying = on; $('reelPlay').textContent = on ? '❚❚' : '▶'; $('reelPlay').setAttribute('aria-label', on ? '暫停' : '播放'); tick(); }
function touched() {                   /* 自己滑的時候先停，6 秒沒動再繼續播 */
  if (!rPlaying && !rIdle) return; clearTimeout(rIdle); clearTimeout(rTimer); $('reelFill').classList.remove('run'); $('reelFill').style.width = '0';
  const was = rPlaying || rIdle; rPlaying = false;
  rIdle = was ? setTimeout(() => { rIdle = 0; setPlay(true); }, 6000) : 0;
}
let rScroll = 0;
$('reelTrack').addEventListener('scroll', () => { clearTimeout(rScroll); rScroll = setTimeout(() => {
  const t = $('reelTrack'), n = Math.round(t.scrollLeft / Math.max(1, t.clientWidth)); if (n !== rIdx) { rIdx = n; mark(); }
}, 80); }, { passive: true });
['pointerdown', 'wheel', 'touchstart'].forEach((ev) => $('reelTrack').addEventListener(ev, touched, { passive: true }));
$('reelTrack').addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); touched(); go(rIdx + (e.key === 'ArrowRight' ? 1 : -1)); } });
$('reelPlay').addEventListener('click', () => { clearTimeout(rIdle); rIdle = 0; setPlay(!rPlaying); });
$('reelPrev').addEventListener('click', () => { touched(); go(rIdx - 1); });
$('reelNext').addEventListener('click', () => { touched(); go(rIdx + 1); });
$('reelTrack').addEventListener('click', (e) => {   /* 點一張：在它的展廳打開大圖 */
  const s = e.target.closest('[data-slide]'); if (!s) return; const w = works[+s.dataset.slide]; if (!w) return;
  const room = MENU.find((m) => m.k === w.section); sec = w.section; br = w.section === 'work' ? '全部作品' : room.br[0];
  render(); show(Math.max(0, list.findIndex((o) => o.id === w.id)));
});
document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(rTimer); else tick(); });
setPlay(rPlaying);

/* 走近看 */
function show(i) {
  if (!list.length) return;
  open = (i + list.length) % list.length;
  const w = list[open], room = MENU.find((m) => m.k === sec);
  $('cPos').textContent = pad(open + 1) + ' / ' + pad(list.length);
  $('cPhoto').innerHTML = w.video && w.assetId
    ? '<video controls playsinline preload="metadata" src="' + esc(BLOB(w.assetId)) + '"' + (w.posterId ? ' poster="' + esc(BLOB(w.posterId)) + '"' : '') + ' aria-label="' + esc(w.concept || '影片作品') + '"></video>'
    : img(w);
  const v = $('cPhoto').querySelector('video');
  if (v) { v.addEventListener('play', () => window.STILL.duck && window.STILL.duck(true)); ['pause', 'ended'].forEach((t) => v.addEventListener(t, () => window.STILL.duck && window.STILL.duck(false))); }
  $('cNo').textContent = 'No. ' + pad(open + 1) + ' · ' + room.zh + ' › ' + w.branch;
  $('cConcept').textContent = w.concept || '';
  $('cTitle').textContent = w.branch || '';
  $('cUses').innerHTML = (w.uses && w.uses.length ? w.uses : room.uses).map((u) => '<li>' + esc(u) + '</li>').join('');
  $('cMeta').textContent = [w.scene, w.situation, w.mood].filter(Boolean).join(' · ') || '2026';
  $('close').hidden = false; $('cNext').focus();
}
function hide(id) { if (id === 'close') { const v = $('cPhoto').querySelector('video'); if (v) { v.pause(); window.STILL.duck && window.STILL.duck(false); } } $(id).hidden = true; }

/* 預約：寫進 bookings，光桌的「預約」分頁會看到 */
function book(type) {
  $('bType').innerHTML = ['政治・活動','風景','旅行','美食','玩樂','小影片','其他'].map((t) => '<option' + (t === type ? ' selected' : '') + '>' + t + '</option>').join('');
  $('bForm').hidden = false; $('bDone').hidden = true; $('bMsg').textContent = '';
  $('book').hidden = false; $('bForm').querySelector('input').focus();
}
/* 送不出去時（例如只有檢視權限），把填好的內容變成一封 Email */
function fail() {
  const f = new FormData($('bForm')), body = ['姓名：' + (f.get('name') || ''), '聯絡方式：' + (f.get('contact') || ''), '拍攝類型：' + (f.get('type') || ''), '希望日期：' + (f.get('date') || ''), '想拍什麼：' + (f.get('note') || '')].join('\n');
  $('bMsg').innerHTML = '這裡暫時無法直接送出。<a href="mailto:aas3361666@gmail.com?subject=' + encodeURIComponent('停格 TINGGE｜預約拍攝') + '&body=' + encodeURIComponent(body) + '">改用 Email 送出（內容已幫你填好）</a>';
}
$('bForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target), row = { at: Date.now() };
  ['name','contact','type','date','note'].forEach((k) => row[k] = String(f.get(k) || '').slice(0, 1000));
  if (!db || !me) { return fail(); }
  try {
    /* 每位訪客一格：只有本人和網站擁有者看得到，再送一次會更新 */
    await db.collection('bookings').doc(me).set(row);
    e.target.reset(); $('bForm').hidden = true; $('bDone').hidden = false;
  } catch (err) { fail(); }
});

/* 所有按鈕 */
document.addEventListener('click', (e) => {
  if ($('front').hidden) return;
  const go = e.target.closest('[data-go]');
  if (go) { const [k, b] = go.dataset.go.split('|'); sec = k; br = b; open = -1; render(); }
  const o = e.target.closest('[data-open]'); if (o) show(+o.dataset.open);
  const b = e.target.closest('[data-book]'); if (b) book('政治・活動');
  const x = e.target.closest('[data-x]'); if (x) hide(x.dataset.x);
});
$('cPrev').addEventListener('click', () => show(open - 1));
$('cNext').addEventListener('click', () => show(open + 1));
$('cBook').addEventListener('click', () => { hide('close'); book((MENU.find((m) => m.k === sec) || {}).type); });
$('track').addEventListener('scroll', progress, { passive: true });
/* 展牆慢慢漂移：像沿著展牆散步。手一碰就停，3 秒沒動作再繼續；走到底就慢慢往回 */
const DRIFT = 26;                      /* 每秒移動的像素：越小越慢 */
let dPos = 0, dDir = 1, dIdle = 0, dOn = !still, dSeen = false, dLast = 0, dHover = false;
function drift(t) {
  const tr = $('track'), dt = dLast ? Math.min(64, t - dLast) : 16; dLast = t;
  const max = tr.scrollWidth - tr.clientWidth;
  if (dOn && dSeen && !dIdle && !dHover && max > 4 && $('close').hidden && $('book').hidden && !document.hidden) {
    if (Math.abs(tr.scrollLeft - dPos) > 2) dPos = tr.scrollLeft;   /* 被手動移過就從新位置接著走 */
    dPos += dDir * DRIFT * dt / 1000;
    if (dPos >= max) { dPos = max; dDir = -1; } else if (dPos <= 0) { dPos = 0; dDir = 1; }
    tr.style.scrollSnapType = 'none'; tr.style.scrollBehavior = 'auto'; tr.scrollLeft = dPos;
  }
  requestAnimationFrame(drift);
}
/* 停下來：滑鼠在牆上就停；滑鼠離開馬上繼續。手指滑、滾輪、方向鍵停住，放開 1.5 秒後繼續 */
function hold(ms) {
  clearTimeout(dIdle); $('track').style.scrollBehavior = '';
  dIdle = setTimeout(() => { dIdle = 0; dPos = $('track').scrollLeft; }, ms);
}
const tr0 = $('track');
tr0.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') dHover = true; });
tr0.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { dHover = false; clearTimeout(dIdle); dIdle = 0; dPos = tr0.scrollLeft; } });
tr0.addEventListener('wheel', () => hold(dHover ? 0 : 1500), { passive: true });
tr0.addEventListener('touchstart', () => hold(60000), { passive: true });
tr0.addEventListener('touchend', () => hold(1500), { passive: true });
tr0.addEventListener('keydown', () => hold(2500));
addEventListener('resize', () => { const h = wallH(); if (h !== H) { H = h; wall(); } });
new IntersectionObserver((es) => { dSeen = es[0].isIntersecting; }, { threshold: .2 }).observe($('track'));
requestAnimationFrame(drift);
$('track').addEventListener('wheel', (e) => { const t = e.currentTarget; if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && t.scrollWidth > t.clientWidth) { e.preventDefault(); t.scrollBy({ left: e.deltaY }); } }, { passive: false });
$('track').addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.currentTarget.scrollBy({ left: (e.key === 'ArrowRight' ? 1 : -1) * 320, behavior: 'smooth' }); } });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { hide('close'); hide('book'); }
  if (!$('close').hidden && e.key === 'ArrowRight') show(open + 1);
  if (!$('close').hidden && e.key === 'ArrowLeft') show(open - 1);
});
document.querySelectorAll('.spot').forEach((s) => s.addEventListener('pointermove', (e) => {
  const r = s.getBoundingClientRect(); s.style.setProperty('--mx', (e.clientX - r.left) + 'px'); s.style.setProperty('--my', (e.clientY - r.top) + 'px');
}));

/* 上方選單：平常是一條細細的列；按「展廳」才展開成導覽面板，選好就收起 */
function menu(open) {
  const t = document.querySelector('.top'); t.classList.toggle('is-open', open);
  $('menuBtn').setAttribute('aria-expanded', String(open)); $('menuTxt').textContent = open ? '收合' : '展廳';
  if (open) t.classList.remove('is-hidden');
}
$('menuBtn').addEventListener('click', (e) => { e.stopPropagation(); menu(!document.querySelector('.top').classList.contains('is-open')); });
document.addEventListener('click', (e) => {
  const t = document.querySelector('.top');
  if (!t.classList.contains('is-open')) return;
  if (e.target.closest('[data-go]') || e.target.closest('a[href="#about"]') || !e.target.closest('.top')) menu(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu(false); });
/* 上方選單：往下捲自動收起，往上捲或滑鼠移到最上方就出現 */
{
  const top = document.querySelector('.top'); let lastY = scrollY, ticking = false;
  const set = (hide) => top.classList.toggle('is-hidden', hide && !top.classList.contains('is-open') && !top.matches(':hover, :focus-within'));
  addEventListener('scroll', () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => { const y = scrollY; if (Math.abs(y - lastY) > 6) { set(y > lastY && y > 120); lastY = y; } ticking = false; });
  }, { passive: true });
  addEventListener('pointermove', (e) => { if (e.clientY < 56) set(false); }, { passive: true });
}

render();
caps.then((c) => {
  db = c.db; if (!db) return;
  if (c.user) c.user.id().then((id) => { me = id; }).catch(() => {});
  /* 擁有者自動看到「進入光桌」，不用密碼：靠 claude.ai 登入身分辨認 */
  if (c.user && c.user.canEdit) c.user.canEdit().then((ok) => {
    if (!ok || document.querySelector('.owner-nav')) return;
    const a = document.createElement('a'); a.href = '#lighttable'; a.className = 'owner-nav'; a.textContent = '進入光桌';
    document.querySelector('.top .st-nav').appendChild(a);
  }).catch(() => {});
  const t = setTimeout(() => {}, 10000);
  /* 即時同步：光桌一上架或下架，這裡馬上更新 */
  /* 首頁作品框設定：光桌一存，這裡馬上換 */
  db.doc('site/hero').onSnapshot((s) => { hero = s.exists ? s.data() : {}; heroAndDoors(); }, () => {});
  db.collection('gallery').onSnapshot((snap) => {
    clearTimeout(t);
    works = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => score(b) - score(a) || (b.at || 0) - (a.at || 0));
    render();
  }, () => clearTimeout(t));
});
}
