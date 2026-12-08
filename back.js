/* 光桌 · 後台：規則篩選 → AI 判別 → 歸檔分類 → 上架到前台 */
{
const { MENU, FOLDERS, $, esc, caps, score, pad } = window.STILL;
const MX = window.STILL_MEDIA;
/* 選片嚴格度：資料驅動，光桌上可切換，存在 settings/select */
const LEVELS = {
  strict: { zh: '嚴格（作品集）', blur: 120, side: 2000, dup: 10, minQ: 80 },
  normal: { zh: '標準', blur: 60, side: 1500, dup: 8, minQ: 70 },
  loose:  { zh: '寬鬆', blur: 35, side: 1000, dup: 6, minQ: 60 }
};
let level = 'strict'; const L = () => LEVELS[level];
const PAGE = 120;
/* 上架畫質：長邊 2560px，優先 WebP（同畫質約小一半），瀏覽器不支援就用 JPEG */
const OUT = { long: 2560, webp: .84, jpeg: .86 };
const ZH = Object.fromEntries(MENU.map((m) => [m.k, m.zh]));
const items = []; let bookings = [];
let view = 'all', folder = null, shown = PAGE, running = false, started = false, db = null, assets = null, sample = null;
const say = (t, warn) => { const m = $('msg'); m.textContent = t; m.classList.toggle('warn', !!warn); };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ---------- 1 免費規則 ---------- */
function toCanvas(bmp, max) {
  const r = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * r); c.height = Math.round(bmp.height * r);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); return c;
}
function sharpness(bmp) {
  const c = toCanvas(bmp, 320), { width: w, height: h } = c, d = c.getContext('2d').getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = d[i*4] * .299 + d[i*4+1] * .587 + d[i*4+2] * .114;
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let k = 1; k < w - 1; k++) { const i = y * w + k, v = 4 * g[i] - g[i-1] - g[i+1] - g[i-w] - g[i+w]; s += v; s2 += v * v; n++; }
  const m = s / n; return s2 / n - m * m;
}
function dhash(bmp) {
  const c = document.createElement('canvas'); c.width = 9; c.height = 8;
  const x = c.getContext('2d'); x.drawImage(bmp, 0, 0, 9, 8); const d = x.getImageData(0, 0, 9, 8).data, bits = [];
  for (let y = 0; y < 8; y++) for (let k = 0; k < 8; k++) { const a = (y*9+k)*4, b = a + 4; bits.push((d[a]+d[a+1]+d[a+2]) > (d[b]+d[b+1]+d[b+2]) ? 1 : 0); }
  return bits;
}
const dist = (a, b) => a.reduce((n, v, i) => n + (v !== b[i]), 0);
const blobOf = (c, q) => new Promise((r) => c.toBlob(r, 'image/jpeg', q));
function rule(it, why) { it.status = 'rule'; it.reason = why; it.by = '規則'; save(it); }
async function inspectVideo(it) {
  try {
    const p = await MX.probe(it.file);
    it.video = true; it.w = p.w; it.h = p.h; it.sec = Math.round(p.sec); it.frames = p.frames; it.posterBlob = p.poster;
    it.small = p.frames[1]; it.thumb = URL.createObjectURL(p.poster);
    if (p.sec > MX.VIDEO.maxSec) return rule(it, '影片 ' + MX.clock(p.sec) + '，超過 3 分鐘：小影片請先剪短');
    if (Math.min(p.w, p.h) < MX.VIDEO.minSide) return rule(it, '影片解析度太低（' + p.w + '×' + p.h + '）');
    it.status = 'wait';
  } catch (e) { rule(it, '這個瀏覽器讀不了這支影片：MOV／HEVC 請用 Safari 開光桌，或先轉成 MP4'); }
}
async function inspect(it) {
  if (MX.isVideo(it.file)) return inspectVideo(it);
  try {
    const bmp = await createImageBitmap(it.file);
    it.w = bmp.width; it.h = bmp.height;
    it.small = await blobOf(toCanvas(bmp, 768), .82); it.thumb = URL.createObjectURL(it.small);
    it.sharp = sharpness(bmp); it.hash = dhash(bmp); bmp.close && bmp.close();
    if (Math.min(it.w, it.h) < L().side) return rule(it, '解析度太低（' + it.w + '×' + it.h + '）');
    if (it.sharp < L().blur) return rule(it, '畫面不夠銳利（清晰度 ' + Math.round(it.sharp) + '，門檻 ' + L().blur + '）');
    const twin = items.find((o) => o !== it && o.hash && o.status !== 'rule' && dist(o.hash, it.hash) <= L().dup);
    if (twin && twin.sharp >= it.sharp) return rule(it, '和「' + twin.name + '」幾乎一樣（連拍重複）');
    if (twin && twin.status === 'wait') rule(twin, '和「' + it.name + '」幾乎一樣，這張較不清楚');
    it.status = 'wait';
  } catch (e) { rule(it, /\.(heic|heif)$/i.test(it.name) ? '這個瀏覽器讀不了 HEIC：請用 Safari 開光桌，或把手機相機設為「最相容」' : '讀不到這張照片'); }
}

/* ---------- 2 AI 判別 ---------- */
/* 一句理念的寫法：判別與重寫共用 */
const LINE = `「一句理念」是展覽作品旁說明牌上的那一句，要讓人看完照片再讀到它時心裡一動。
寫之前先讀懂這張照片的三件事，一句理念必須同時貼合這三件事，不能寫出畫面裡沒有的東西：
- 場景：在哪裡（市場、騎樓、宣傳車上、造勢舞台、巷口、海邊、餐桌……）
- 情境：正在發生什麼（握手、拜票、等待、散場、遊行、用餐……）
- 氛圍：光線與情緒給人的感覺（熱絡、疲憊、肅靜、期待、午後的慵懶、夜裡的激昂……）
寫法：
- 一句，14 到 24 個中文字，最多一個逗號，句尾用句號。
- 抓住畫面裡看得見的一個具體細節（光線、雨、手、旗子、眼神、影子、招牌、汗水），再帶出它背後的情緒或時間感。
- 不要只描述誰在做什麼（不要寫成「候選人在市場與攤商握手」這種新聞圖說）。
- 禁用：見證、感動、溫暖、希望、熱情、美好、精彩、這張照片、驚嘆號、口號、形容詞堆疊。
- 參考語感（不要照抄）：「雨水沿著帽簷落下，握手的那一秒沒有人退後。」「旗海散去之後，地上留著一張被踩皺的名字。」「鐵捲門拉起一半，早市的光先一步走進來。」
- 氛圍要對：熱鬧的畫面不要寫成寂寞，安靜的畫面不要寫成激昂。
- 先在心裡寫三句，只交出最好的那一句。`;
const READ = `"scene": "場景，6 字以內", "situation": "情境，8 字以內", "mood": "氛圍，6 字以內",`;
const PROMPT = (name) => `你是攝影展的策展人兼商業選片編輯。看這張照片（檔名 ${name}），判斷它是否值得放進攝影師的作品集：新聞媒體、競選團隊、品牌、觀光、餐飲客戶看到會不會願意買單。
請看：情境（有沒有故事、時間感）、質感（光線、清晰度、色彩）、構圖（主體、層次、留白）、人物（閉眼、表情怪、背對、被切到）。
這是作品集，請嚴格、寧缺勿濫：主體失焦、晃動、過曝欠曝、構圖平淡、人物表情不佳、只有紀錄性沒有亮點的，都不要納入。
評分 score 是 0 到 100：一般合格的紀錄照 50 到 70；能代表攝影師水準、可以掛在展廳的才給 80 以上；90 以上非常少見。
${LINE}
只回傳 JSON，不要其他文字：
{"include": true 或 false,
 "score": 0 到 100 的整數,
 ${READ}
 "concept": "一句理念（依上面的寫法，貼合場景、情境、氛圍）",
 "reason": "評分理由，25 字以內，具體指出情境、質感或構圖的優缺點",
 "section": "work、landscape、travel、food、play 其中之一（選舉與活動現場是 work）",
 "branch": "section 是 work 時從 政治、車掃、掃街、拜戶、市場、造勢 選一個；其他 section 填 風景、旅行、美食 或 玩樂",
 "uses": ["最適合的商業用途 2 到 3 個，例如 新聞配圖、社群貼文、官網主視覺"]}`;
/* 重寫：一次給三句不同角度，而且避開之前用過的句子 */
const REWRITE = (used) => `你是攝影展的策展人。看這張作品，替它寫展覽說明牌上的一句理念，給三個不同角度的版本：
第 1 句從畫面裡的一個具體細節切入；第 2 句從人物的情緒切入；第 3 句從時間感或光線切入。
三句都要貼合同一個場景、情境、氛圍，但用字和句型要明顯不同。
${LINE.replace('- 先在心裡寫三句，只交出最好的那一句。', '')}
${used.length ? '下面這些句子已經用過，不要重複，也不要只換幾個字：\n' + used.map((u) => '「' + u + '」').join('\n') : ''}
只回傳 JSON：{${READ} "options": ["第 1 句", "第 2 句", "第 3 句"]}`;
async function imageOf(it) {          /* 判別用的小圖：剛放進來的用原檔，已上架的從作品庫取回 */
  if (it.small) return it.small;
  const src = it.video ? it.posterId : it.assetId; if (!src) return null;
  const bmp = await createImageBitmap(await (await fetch(BLOB(src))).blob());
  const b = await blobOf(toCanvas(bmp, 768), .82); bmp.close && bmp.close(); return b;
}
function readOf(it, r) { ['scene', 'situation', 'mood'].forEach((k) => { if (r && r[k]) it[k] = String(r[k]).slice(0, 12); }); }
async function rewrite(it, apply) {
  const img = await imageOf(it); if (!img) throw { code: 'no_image' };
  it.tried = [...new Set([...(it.tried || []), it.concept].filter(Boolean))].slice(-12);
  const r = await sample.json(REWRITE(it.tried), { images: [img], modelTier: 'default' });
  readOf(it, r);
  const opts = (Array.isArray(r && r.options) ? r.options : []).map((o) => String(o).trim().slice(0, 40)).filter((o) => o && !it.tried.includes(o));
  if (!opts.length) throw { code: 'empty' };
  it.options = opts;
  if (apply) { it.concept = opts[0]; it.manual = false; it.options = null; }
  save(it);
}
const VPROMPT = (name, sec) => `這是一支 ${sec} 秒的短影片（檔名 ${name}），下面依序是它 20%、50%、80% 位置的三個畫面。請把它當成一支作品來判斷，不是三張照片。
` + PROMPT(name).replace('"section": "work、landscape、travel、food、play 其中之一（選舉與活動現場是 work）"', '"section": "work、landscape、travel、food、play 其中之一（選舉與活動現場是 work）"').replace('看這張照片', '看這支影片') + `
影片另外要看：畫面穩不穩、有沒有節奏與變化、開頭與結尾是否完整。`;
async function judge(it) {
  it.status = 'ai'; render();
  try {
    const r = it.video
      ? await sample.json(VPROMPT(it.name, it.sec), { images: it.frames, modelTier: 'default' })
      : await sample.json(PROMPT(it.name), { images: [it.small], modelTier: 'default' });
    it.section = FOLDERS[r && r.section] ? r.section : 'work';
    it.branch = it.video ? (it.section === 'work' ? '小影片' : FOLDERS[it.section][0]) : FOLDERS[it.section].includes(r.branch) ? r.branch : FOLDERS[it.section][0];
    readOf(it, r); it.concept = String(r.concept || '').trim().slice(0, 40); it.manual = false; it.reason = String(r.reason || '').slice(0, 60);
    it.quality = Math.max(0, Math.min(100, parseInt(r.score, 10) || 0));
    it.uses = Array.isArray(r.uses) ? r.uses.slice(0, 3).map(String) : [];
    it.status = r.include && it.quality >= L().minQ ? 'in' : 'out'; it.by = 'AI';
    if (r.include && it.status === 'out') it.reason = '未達作品集門檻（' + it.quality + ' / 100，需要 ' + L().minQ + '）。' + it.reason;
    await save(it);                     /* 先存判別結果，上傳中斷也不會不見 */
    if (it.status === 'in') {
      busy++; say('「' + it.name + '」' + (it.video ? '影片' : '') + '上傳中……請不要關掉這頁');
      await keep(it); busy--;
      if (it.assetId) await save(it);   /* 有檔案了才上架到前台 */
      else it.reason = '已判定納入，但檔案沒有上傳成功：請重新拖入原檔。' + (it.reason || '');
    }
  } catch (e) {
    it.status = 'wait'; stop();
    say(e && e.code === 'rate_limited' ? 'AI 暫時太忙，已自動暫停。過幾分鐘再按「開始 AI 判別」。'
      : e && e.code === 'not_granted' ? '沒有取得 AI 使用許可，所以無法判別。' : '「' + it.name + '」判別失敗，已暫停，可以再按一次開始。', true);
  }
  render();
}
async function compress(file) {
  const bmp = await createImageBitmap(file), c = toCanvas(bmp, OUT.long); bmp.close && bmp.close();
  let b = await new Promise((r) => c.toBlob(r, 'image/webp', OUT.webp));
  if (!b || b.type !== 'image/webp') b = await blobOf(c, OUT.jpeg);
  return b;
}
async function keep(it) {             /* 上架才上傳：壓縮後的高畫質檔 */
  if (!assets || it.assetId || !it.file) return;
  if (it.video) return keepVideo(it);
  try {
    const b = await compress(it.file), up = await assets.upload(b);
    it.assetId = up.id; it.bytes = up.sizeBytes || b.size; it.orig = it.file.size; meter();
  } catch (e) {
    say(e && e.code === 'quota_or_state' ? '儲存空間已滿：請先「整理儲存空間」或刪除不需要的作品。' : '「' + it.name + '」上傳失敗（' + ((e && (e.message || e.code)) || '未知原因') + '），判別結果仍保留。', true);
  }
}
async function keepVideo(it) {
  try {
    const pv = await assets.upload(it.posterBlob, { type: 'image/jpeg' });
    const { blob, type } = await MX.videoForUpload(it.file, (p) => say('「' + it.name + '」影片壓縮中 ' + Math.round(p * 100) + '%……（需要和影片一樣長的時間）'));
    const up = await assets.upload(blob, { type });
    it.posterId = pv.id; it.assetId = up.id; it.bytes = up.sizeBytes || blob.size; it.orig = it.file.size; meter();
  } catch (e) {
    say(e && e.code === 'too_large' ? '「' + it.name + '」壓縮後仍超過 32MB，請先剪短再放進來。' : e && e.code === 'no_recorder' ? '這個瀏覽器不能壓縮影片：請用 Chrome 或 Safari，或先轉成 30MB 內的 MP4。' : e && e.code === 'quota_or_state' ? '儲存空間已滿：請先「整理儲存空間」。' : '「' + it.name + '」影片上傳失敗，判別結果仍保留。', true);
  }
}
/* 儲存空間：顯示用量；整理＝刪掉沒有任何照片紀錄指向的檔案 */
async function meter() {
  if (!assets) return;
  try { const u = (await assets.list()).usage; $('meter').textContent = '儲存空間 ' + (u.bytes / 1048576).toFixed(0) + ' / ' + (u.maxBytes / 1048576).toFixed(0) + ' MB · ' + u.files + ' / ' + u.maxFiles + ' 個檔案'; $('meter').classList.toggle('warn', u.bytes / u.maxBytes > .85 || u.files / u.maxFiles > .85); } catch (e) {}
}
async function dropAsset(id) { if (assets && id) { try { await assets.delete(id); } catch (e) {} } }
async function loop() {
  while (running) {
    const it = items.find((o) => o.status === 'wait');
    if (!it) { stop(); say('這一批都判別完了，已上架的作品已同步到前台。'); break; }
    say('AI 正在看「' + it.name + '」……'); await judge(it);
  }
}
function stop() { running = false; $('run').disabled = false; $('pause').disabled = true; }

/* ---------- 3 歸檔＋4 同步到前台 ---------- */
let busy = 0;
window.addEventListener('beforeunload', (e) => { if (busy || heroDirty) { e.preventDefault(); e.returnValue = ''; } });
async function save(it, retry) {
  if (!db) return;
  return db.collection('photos').doc(it.id).set({ name: it.name, status: it.status, reason: it.reason || '', concept: it.concept || '', section: it.section || '', branch: it.branch || '',
    quality: it.quality || 0, uses: it.uses || [], assetId: it.assetId || '', by: it.by || '規則', scene: it.scene || '', situation: it.situation || '', mood: it.mood || '', manual: !!it.manual, tried: it.tried || [], w: it.w || 0, h: it.h || 0, size: it.size || 0, bytes: it.bytes || 0, video: !!it.video, posterId: it.posterId || '', sec: it.sec || 0, at: it.at || (it.at = Date.now()) })
    .then(() => syncGallery(it))
    .catch(async (e) => {
      if (!retry) { await new Promise((r) => setTimeout(r, 1500)); return save(it, true); }   /* 失敗就自動再試一次 */
      it.saveErr = (e && e.code) || 'unknown';
      say('「' + it.name + '」的紀錄沒存到（' + it.saveErr + '），作品還沒上架。請檢查網路後按卡片上的「重新儲存」。', true); render();
    });
}
function syncGallery(it) {
  const g = db.collection('gallery').doc(it.id);
  return (it.status === 'in' && it.assetId
    ? g.set({ assetId: it.assetId, concept: it.concept || '', scene: it.scene || '', situation: it.situation || '', mood: it.mood || '', section: it.section, branch: it.branch, quality: score(it), uses: it.uses || [], w: it.w || 0, h: it.h || 0, video: !!it.video, posterId: it.posterId || '', sec: it.sec || 0, at: it.at })
    : g.delete()).catch(() => {});
}
async function load() {
  let last = null, total = 0;
  for (;;) {           /* 一次最多讀 1000 筆，分批讀完 */
    let q = db.collection('photos').orderBy('at', 'desc');
    if (last !== null) q = q.where('at', '<', last);
    const snap = await q.limit(1000).get();
    snap.docs.forEach((s) => {
      if (items.some((o) => o.id === s.id)) return;
      const d = s.data();
      items.push({ id: s.id, ...d, status: d.status === 'ai' || d.status === 'wait' ? 'lost' : d.status, thumb: d.video ? (d.posterId ? BLOB(d.posterId) : '') : d.assetId ? BLOB(d.assetId) : '' });
    });
    total += snap.docs.length;
    if (snap.docs.length < 1000) break;
    last = snap.docs[snap.docs.length - 1].data().at;
  }
  if (total) say('已載入之前的 ' + total + ' 筆選片紀錄。');
  /* 補同步：已納入但前台還沒有的作品，補上架 */
  try {
    const g = await db.collection('gallery').limit(1000).get(), have = new Set(g.docs.map((d) => d.id));
    for (const it of items) if (it.status === 'in' && it.assetId && !have.has(it.id)) await syncGallery(it);
  } catch (e) {}
  try { const hs = await db.doc('site/hero').get(); if (hs.exists) hero = H.normalize(hs.data()); } catch (e) {}
  heroLoaded = true;
  try { const ms = await db.doc('site/music').get(); if (ms.exists) music = { ...ms.data() }; } catch (e) {}
  paintMusic();
  try { const st = await db.doc('settings/select').get(); if (st.exists && LEVELS[st.data().level]) level = st.data().level; } catch (e) {}
  $('level').value = level;
  db.collection('bookings').onSnapshot((b) => { bookings = b.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, c) => c.at - a.at); render(); }, () => {});
  meter(); render();
  const pend = items.filter((o) => o.status === 'in' && !o.assetId).length;
  if (pend) say('有 ' + pend + ' 件作品已搬過來、但還沒有照片檔。請把原本的照片資料夾整個拖進上方框框：會依檔名和大小自動對上、補上傳並上架，其他沒放過的照片會照常做規則檢查。', true);
}

/* ---------- 加入照片 ---------- */
async function add(files) {
  const ok = [...files].filter((f) => /^image\/(jpeg|png|webp|heic|heif)$/.test(f.type) || /\.(heic|heif)$/i.test(f.name) || MX.isVideo(f));
  if (!ok.length) return say('沒有可以用的檔案（收 JPG、PNG、WebP、HEIC 照片，和 MP4、MOV、WebM 影片）。', true);
  const seen = new Set(items.filter((o) => !(o.status === 'in' && !o.assetId)).map((o) => o.name + '|' + (o.size || 0))), list = ok.filter((f) => !seen.has(f.name + '|' + f.size));
  const twice = ok.length - list.length;
  if (!list.length) return say('這 ' + ok.length + ' 張之前都放過光桌了，已略過。');
  const fresh = [];
  for (const f of list) {               /* 之前判定納入但沒上傳成功的：補上傳，不用重判 */
    const pend = items.find((o) => o.status === 'in' && !o.assetId && o.name === f.name && (o.size || 0) === f.size);
    if (pend) { pend.file = f; if (pend.video) { try { const p = await MX.probe(f); pend.posterBlob = p.poster; } catch (e) {} } busy++; say('補上傳「' + f.name + '」……'); await keep(pend); busy--; if (pend.assetId) { pend.reason = ''; await save(pend); say('「' + f.name + '」已補上傳並上架。'); } render(); continue; }
    fresh.push({ id: newId(), name: f.name, file: f, size: f.size, status: 'check' });
  }
  if (!fresh.length) return;
  items.unshift(...fresh); render();
  for (let i = 0; i < fresh.length; i++) { say('規則檢查中 ' + (i + 1) + ' / ' + fresh.length + '……'); await inspect(fresh[i]); if (i % 6 === 5 || i === fresh.length - 1) render(); }
  const w = fresh.filter((o) => o.status === 'wait').length;
  say('規則檢查完成：' + w + (sample ? ' 張等 AI 判別，' : ' 張等你挑選（在「等你挑選」分頁決定要不要上架），') + (fresh.length - w) + ' 張被規則刷掉。' + (twice ? '（' + twice + ' 張之前放過，已略過）' : '') + (sample ? '' : '（AI 目前無法使用）'));
}

/* ---------- 畫面 ---------- */
const LABEL = { check: '規則檢查中', rule: '規則刷掉', wait: '等 AI 判別', lost: '需重新上傳', ai: 'AI 判別中', in: '已上架', out: '不納入' };
/* 沒有 AI 時：規則通過的照片交給你親自挑，按鈕與文字跟著換 */
function noAI() {
  if (sample) return;
  LABEL.wait = '等你挑選';
  ['run', 'pause', 'rewriteAll', 'compare'].forEach((k) => { if ($(k)) $(k).hidden = true; });
  $('sWaitLbl').textContent = '等你挑選';
  const t = document.querySelector('.tab[data-f=wait]'); if (t) t.textContent = '等你挑選';
  const d = document.querySelector('#drop small'); if (d) d.textContent = '照片：JPG、PNG、WebP、手機 HEIC。影片：MP4、MOV、WebM，3 分鐘內。放過的檔案會自動略過。先用免費規則檢查（尺寸、模糊、重複），通過的放到「等你挑選」，由你決定上不上架。';
}
const VOPTS = [['work|小影片', '工作 › 小影片'], ['landscape|風景', '小影片 › 風景'], ['travel|旅行', '小影片 › 旅行'], ['food|美食', '小影片 › 美食'], ['play|玩樂', '小影片 › 玩樂']];
const OPTS = Object.entries(FOLDERS).flatMap(([k, bs]) => bs.map((b) => [k + '|' + b, ZH[k] + ' › ' + b]));
function pass(it) {
  if (folder) return it.status === 'in' && it.section === folder[0] && it.branch === folder[1] && !!it.video === (folder[2] === 'v');
  if (view === 'in') return it.status === 'in';
  if (view === 'out') return it.status === 'out' || it.status === 'rule';
  if (view === 'wait') return ['check','wait','ai','lost'].includes(it.status);
  return true;
}
function card(it) {
  const done = it.status === 'in' || it.status === 'out';
  const canWrite = done || it.status === 'rule' || (!sample && it.status === 'wait');
  const read = [it.scene && '場景 ' + it.scene, it.situation && '情境 ' + it.situation, it.mood && '氛圍 ' + it.mood].filter(Boolean).join(' · ');
  const flip = it.status === 'in' ? '下架（改為不納入）' : (it.status === 'out' || it.status === 'rule') ? '改為納入並上架' : (!sample && it.status === 'wait') ? '納入並上架' : '';
  return '<article class="card' + (it.status === 'out' || it.status === 'rule' ? ' out' : '') + '">' +
    '<div class="ph">' + (it.thumb ? '<img src="' + esc(it.thumb) + '" alt="' + esc(it.concept || it.name) + '" loading="lazy">' : '') +
    '<span class="badge' + (it.status === 'in' ? ' in' : '') + '">' + (it.status === 'ai' ? '<i class="spin"></i>' : '') + esc(LABEL[it.status] || '') + (it.by === '你' ? '（你改判）' : '') + '</span>' +
    (it.video ? '<span class="vbadge">▶ 影片' + (it.sec ? ' ' + MX.clock(it.sec) : '') + '</span>' : '') +
    '<span class="nm">' + esc(it.name) + '</span></div><div class="body">' +
    (canWrite ? '<label class="cl">一句理念' + (it.manual ? '<em class="tag">手寫</em>' : it.concept ? '<em class="tag ai">AI</em>' : '<em class="tag need">待填</em>') + '</label>' +
      '<input class="concept-edit' + (it.concept ? '' : ' empty') + '" data-edit="' + esc(it.id) + '" value="' + esc(it.concept) + '" maxlength="40" placeholder="' + (it.status === 'rule' ? '自己為這張寫一句理念' : 'AI 沒寫出理念，請手動輸入一句') + '" aria-label="一句理念，可以直接手動輸入">' +
      (read ? '<span class="read">' + esc(read) + '</span>' : '') +
      (it.options && it.options.length ? '<div class="opts" role="group" aria-label="AI 給的其他寫法，點一句就換上">' + it.options.map((o, n) => '<button class="opt" data-pick="' + esc(it.id) + '|' + n + '">' + esc(o) + '</button>').join('') + '</div>' : '') +
      (sample && (it.assetId || it.small) ? '<button class="link" data-rew="' + esc(it.id) + '">' + (it.options ? '再給三句' : 'AI 給我三句不同的') + '</button>' : '')
    : it.concept ? '<p class="concept">' + esc(it.concept) + '</p>' : '') + (it.reason ? '<p class="reason">' + esc(it.reason) + '</p>' : '') +
    (it.quality ? '<span class="q' + (score(it) >= L().minQ ? ' ok' : '') + '">質感 ' + score(it) + ' / 100<i style="--w:' + score(it) + '%"></i></span>' : '') +
    (done ? '<label class="small mute">歸檔到 <select data-cat="' + esc(it.id) + '" aria-label="歸檔分類">' + (it.video ? VOPTS : OPTS).map(([v, t]) => '<option value="' + v + '"' + (v === it.section + '|' + it.branch ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' : '') +
    (it.saveErr ? '<button class="st-btn" data-resave="' + esc(it.id) + '">重新儲存</button>' : '') +
    (it.status === 'in' && !it.assetId ? '<p class="reason warn-text">檔案還沒上傳成功，前台看不到：請重新拖入原檔。</p>' : '') +
    (!sample && it.status === 'wait' ? '<label class="small mute">歸檔到 <select data-cat="' + esc(it.id) + '" aria-label="歸檔分類">' + (it.video ? VOPTS : OPTS).map(([v, t]) => '<option value="' + v + '"' + (v === (it.section || (it.video ? 'work' : 'work')) + '|' + (it.branch || (it.video ? '小影片' : FOLDERS.work[0])) ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>' : '') +
    '<div class="card-acts">' + (flip ? '<button class="st-btn' + (!sample && it.status === 'wait' ? ' st-btn-primary' : '') + '" data-flip="' + esc(it.id) + '">' + flip + '</button>' : '') + (!sample && it.status === 'wait' ? '<button class="st-btn" data-skip="' + esc(it.id) + '">不納入</button>' : '') +
    (['check','ai'].includes(it.status) ? '' : '<button class="st-btn del" data-del="' + esc(it.id) + '" aria-label="刪除 ' + esc(it.name) + '">刪除</button>') + '</div></div></article>';
}
function archive() {
  $('archive').innerHTML = Object.entries(FOLDERS).map(([k, bs]) => {
    const all = items.filter((o) => o.status === 'in' && o.section === k && !o.video).length;
    return '<div class="arch"><h3>' + ZH[k] + ' <span class="small mute">' + all + ' 件上架</span></h3>' +
      bs.map((b) => '<button data-folder="' + k + '|' + esc(b) + '|p"><span>' + esc(b) + '</span><b>' + items.filter((o) => o.status === 'in' && o.section === k && o.branch === b && !o.video).length + '</b></button>').join('') + '</div>';
  }).join('') + '<div class="arch"><h3>小影片 <span class="small mute">' + items.filter((o) => o.status === 'in' && o.video).length + ' 支上架</span></h3>' +
    VOPTS.map(([v, t]) => '<button data-folder="' + v + '|v"><span>' + t + '</span><b>' + items.filter((o) => o.status === 'in' && o.video && v === o.section + '|' + o.branch).length + '</b></button>').join('') + '</div>';
}
function render() {
  if (!started) return;
  const n = (s) => items.filter((o) => s.includes(o.status)).length;
  $('sAll').textContent = items.length; $('sRule').textContent = n(['rule']); $('sWait').textContent = n(['check','wait','ai']);
  $('sIn').textContent = n(['in']); $('sOut').textContent = n(['out']); $('sBook').textContent = bookings.filter((b) => !b.done).length;
  const isArch = view === 'archive' && !folder, isHome = view === 'home', isBook = view === 'bookings' || isHome;
  $('archive').hidden = !isArch; $('bookings').hidden = view !== 'bookings'; $('homeSet').hidden = !isHome; $('grid').hidden = isArch || isBook;
  if (isHome) homeForm();
  $('folder').hidden = !folder;
  if (folder) $('folder').innerHTML = '歸檔 › ' + esc(ZH[folder[0]] + ' › ' + folder[1]) + ' · <a href="#lighttable" data-up="1">回到所有資料夾</a>';
  if (isArch) archive();
  if (isBook) $('bookings').innerHTML = bookings.length ? bookings.map((b) => { const mail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.contact || '');
    return '<div class="bk' + (b.done ? ' done' : '') + '"><b>' + (b.done ? '✓ ' : '') + esc(b.name) + ' · ' + esc(b.type) + '</b><span>' + esc(b.contact) + (b.date ? ' · 希望 ' + esc(b.date) : '') + '</span><span>' + esc(b.note) + '</span><span class="small">' + new Date(b.at).toLocaleString('zh-TW') + '</span>' +
    '<div class="card-acts">' + (mail ? '<a class="st-btn" href="mailto:' + encodeURIComponent(b.contact).replace(/%40/g, '@') + '?subject=' + encodeURIComponent('停格 TINGGE｜預約拍攝回覆') + '">用 Email 回覆</a>' : '') +
    '<button class="st-btn" data-bk="done|' + esc(b.id) + '">' + (b.done ? '改回未處理' : '標為已處理') + '</button><button class="st-btn del" data-bk="del|' + esc(b.id) + '">刪除</button></div></div>'; }).join('') : '<p class="empty">還沒有預約。前台的「預約拍攝」送出後會出現在這裡。</p>';
  const list = items.filter(pass);
  if (!isArch && !isBook) { $('grid').innerHTML = list.length ? list.slice(0, shown).map(card).join('') : '<p class="empty">這裡還沒有照片。</p>'; }
  $('more').hidden = isArch || isBook || list.length <= shown;
}

/* ---------- 事件 ---------- */
const drop = $('drop');
$('file').addEventListener('change', (e) => { add(e.target.files); e.target.value = ''; });
['dragenter','dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('on'); }));
['dragleave','drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('on'); }));
/* 拖進來的可以是檔案，也可以是整個資料夾（含子資料夾） */
async function walk(entry, out) {
  if (entry.isFile) { await new Promise((ok) => entry.file((f) => { out.push(f); ok(); }, ok)); return; }
  if (!entry.isDirectory) return;
  const rd = entry.createReader();
  for (;;) {
    const batch = await new Promise((ok) => rd.readEntries(ok, () => ok([])));
    if (!batch.length) break;
    for (const en of batch) await walk(en, out);
  }
}
drop.addEventListener('drop', async (e) => {
  const its = [...(e.dataTransfer.items || [])].map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (!its.some((en) => en.isDirectory)) return add(e.dataTransfer.files);
  say('讀取資料夾中……'); const out = []; for (const en of its) await walk(en, out);
  say('資料夾裡找到 ' + out.length + ' 個檔案，開始處理……'); add(out);
});
$('folderPick').addEventListener('change', (e) => { add(e.target.files); e.target.value = ''; });
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
  view = b.dataset.f; folder = null; shown = PAGE;
  document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-selected', String(t === b))); render();
}));
$('more').addEventListener('click', () => { shown += PAGE; render(); });
$('run').addEventListener('click', () => {
  if (!sample) return say('AI 目前無法使用：請用你自己的 claude.ai 帳號打開這一頁。', true);
  if (!items.some((o) => o.status === 'wait')) return say('沒有等待判別的照片。先拖照片進來。');
  running = true; $('run').disabled = true; $('pause').disabled = false; loop();
});
$('back').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-rew]'); if (!b) return;
  const it = items.find((o) => o.id === b.dataset.rew); if (!it) return;
  if (!sample) return say('AI 目前無法使用。', true);
  b.disabled = true; b.textContent = 'AI 正在想三句……';
  try { await rewrite(it, false); say('AI 給了三句新的寫法，點一句就會換上；都不喜歡可以再按一次，或直接自己打。'); }
  catch (err) { say(err && err.code === 'rate_limited' ? 'AI 太忙，稍後再試。' : err && err.code === 'no_image' ? '這張沒有圖可以給 AI 看，請直接手動輸入。' : 'AI 這次寫不出來，請再試一次，或直接手動輸入。', true); }
  render();
});
$('back').addEventListener('click', (e) => {
  const p = e.target.closest('[data-pick]'); if (!p) return;
  const [id, n] = p.dataset.pick.split('|'), it = items.find((o) => o.id === id); if (!it || !it.options) return;
  it.concept = it.options[+n]; it.manual = false; it.options = null; save(it); render();
  say('已換上：「' + it.concept + '」' + (it.status === 'in' ? '，前台同步。' : ''));
});
$('rewriteAll').addEventListener('click', async () => {
  if (!sample) return say('AI 目前無法使用。', true);
  const all = items.filter((o) => o.status === 'in'), list = all.filter((o) => !o.manual), kept = all.length - list.length;
  if (!list.length) return say(all.length ? '已上架的作品都是你手寫的理念，AI 不會覆蓋。' : '目前沒有已上架的作品。');
  $('rewriteAll').disabled = true;
  for (let i = 0; i < list.length; i++) {
    say('AI 重寫理念 ' + (i + 1) + ' / ' + list.length + '……');
    try { await rewrite(list[i], true); } catch (err) { if (err && err.code === 'rate_limited') { say('AI 太忙，已停在第 ' + (i + 1) + ' 張，稍後再按一次。', true); break; } }
    if (i % 4 === 3) render();
  }
  $('rewriteAll').disabled = false; render(); say('理念重寫完成，前台已同步。' + (kept ? '你手寫的 ' + kept + ' 句保留不動。' : ''));
});
/* 一鍵清空：全部下架，但照片、理念、分類都留著，之後可以逐張「改為納入並上架」 */
let armed = 0;
$('clearAll').addEventListener('click', async () => {
  const live = items.filter((o) => o.status === 'in');
  if (Date.now() - armed > 5000) { armed = Date.now(); $('clearAll').textContent = '再按一次確認清空（' + live.length + ' 件）'; setTimeout(() => { if (Date.now() - armed >= 5000) $('clearAll').textContent = '清空作品集'; }, 5100); return; }
  armed = 0; $('clearAll').disabled = true; say('清空中……');
  for (const it of live) { it.status = 'out'; it.by = '你'; it.reason = '一鍵清空時下架，可以再改為納入並上架。'; save(it); }
  try { const g = await db.collection('gallery').limit(1000).get(); await Promise.all(g.docs.map((d) => db.collection('gallery').doc(d.id).delete().catch(() => {}))); } catch (err) {}
  $('clearAll').disabled = false; $('clearAll').textContent = '清空作品集';
  render(); say('作品集已清空，前台同步變成空展廳。每張照片都還在「不納入」，可以一張張重新上架。');
});
/* ---------- 刪除：照片紀錄與前台作品一起拿掉，無法復原 ---------- */
async function remove(list) {
  let done = 0; const bad = [];
  for (let i = 0; i < list.length; i += 20) {      /* 一次 20 張，避免太快被限流 */
    const part = list.slice(i, i + 20);
    await Promise.all(part.map(async (it) => {
      try { await db.collection('photos').doc(it.id).delete(); await db.collection('gallery').doc(it.id).delete(); }
      catch (e) { bad.push((e && (e.detail || e.message || e.code)) || '未知原因'); return; }   /* 沒刪成功就留著，並告訴你原因 */
      await dropAsset(it.assetId); await dropAsset(it.posterId);
      const k = items.indexOf(it); if (k >= 0) items.splice(k, 1); done++;
    }));
    if (list.length > 20) say('刪除中 ' + done + ' / ' + list.length + '……');
    if (i + 20 < list.length) await new Promise((r) => setTimeout(r, 250));
  }
  meter();
  if (bad.length) setTimeout(() => say('有 ' + bad.length + ' 張沒有刪除成功：' + bad[0] + '。請重新整理頁面後再試；如果還是不行，把這段文字截圖給我。', true), 50);
  return done;
}
const twoStep = {};                    /* 危險按鈕都要按兩次：第一次變成「確認」，5 秒內再按才執行 */
function confirmed(key, btn, text) {
  if (twoStep[key] && Date.now() - twoStep[key].at < 5000) { delete twoStep[key]; return true; }
  const old = btn.textContent; twoStep[key] = { at: Date.now() }; btn.textContent = text; btn.classList.add('arm');
  setTimeout(() => { if (btn.isConnected && btn.classList.contains('arm')) { btn.textContent = old; btn.classList.remove('arm'); } delete twoStep[key]; }, 5000);
  return false;
}
$('back').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  const it = items.find((o) => o.id === b.dataset.del); if (!it) return;
  if (!confirmed('del' + it.id, b, '確認刪除')) return;
  await remove([it]); render(); say('已刪除「' + it.name + '」' + (it.status === 'in' ? '，前台同步下架。' : '。'));
});
$('delOut').addEventListener('click', async (e) => {
  const list = items.filter((o) => o.status === 'out' || o.status === 'rule' || o.status === 'lost');
  if (!list.length) return say('沒有不納入的照片可以刪。');
  if (!confirmed('delOut', e.currentTarget, '再按一次確認刪除 ' + list.length + ' 張')) return;
  e.currentTarget.disabled = true; const n = await remove(list); e.currentTarget.disabled = false; e.currentTarget.classList.remove('arm');
  e.currentTarget.textContent = '刪除全部不納入'; render(); say('已刪除 ' + n + ' 張不納入的照片。已上架的作品不受影響。');
});

$('tidy').addEventListener('click', async (e) => {
  if (!assets) return say('這個畫面沒有管理儲存空間的權限。', true);
  if (!confirmed('tidy', e.currentTarget, '再按一次確認整理')) return;
  const btn = e.currentTarget; btn.disabled = true; say('檢查儲存空間中……');
  try {
    const used = new Set(items.flatMap((o) => [o.assetId, o.posterId]).filter(Boolean)); if (music.assetId) used.add(music.assetId);
    const g = await db.collection('gallery').limit(1000).get(); g.docs.forEach((d) => { used.add(d.data().assetId); used.add(d.data().posterId); });
    const orphan = (await assets.list()).assets.filter((a) => !used.has(a.id));
    for (let i = 0; i < orphan.length; i++) { await dropAsset(orphan[i].id); if (i % 10 === 9) say('整理中 ' + (i + 1) + ' / ' + orphan.length + '……'); }
    say(orphan.length ? '已清掉 ' + orphan.length + ' 個沒有用到的檔案。' : '儲存空間很乾淨，沒有多餘的檔案。');
  } catch (err) { say('整理失敗，請稍後再試。', true); }
  btn.disabled = false; btn.classList.remove('arm'); btn.textContent = '整理儲存空間'; meter();
});
/* 預約：回覆、標為已處理、刪除 */
$('bookings').addEventListener('click', async (e) => {
  const d = e.target.closest('[data-bk]'); if (!d) return;
  const [act, id] = d.dataset.bk.split('|'), b = bookings.find((o) => o.id === id); if (!b) return;
  const ref = db.collection('bookings').doc(id);
  if (act === 'done') { const { id: _skip, ...rest } = b; try { await ref.set({ ...rest, done: !b.done }); } catch (err) { say('更新失敗。', true); } }
  if (act === 'del') { if (!confirmed('bk' + id, d, '確認刪除')) return; try { await ref.delete(); } catch (err) { say('刪除失敗。', true); } }
});

/* ---------- 背景音樂：存在 site/music，前台所有訪客都聽得到 ---------- */
let music = {};
function paintMusic() {
  $('musicNow').textContent = music.assetId ? '目前：' + (music.title || '自己上傳的音樂') : '目前：停格預設的展廳環境音樂（即時生成）'; $('musicReset').hidden = !music.assetId;
  /* WebM 在 iPhone 上常常放不出來（那些手機會改放預設環境音樂）：提醒重新上傳成 MP4 */
  const weak = music.assetId && music.type !== 'video/mp4';
  $('musicWarn').hidden = !weak;
}
$('musicFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (!assets) return say('這個畫面沒有上傳權限。', true);
  if (!MX.isAudio(f)) return say('請選音樂檔：MP3、M4A、WAV、OGG 或 WebM。', true);
  try {
    say('準備音樂中……');
    const { blob, type } = await MX.audioForUpload(f, (p) => say('音樂轉檔中 ' + Math.round(Math.min(1, p) * 100) + '%……（需要和歌曲一樣長的時間，請不要關掉這頁）'));
    if (blob.size > 32 * 1048576) return say('音樂檔超過 32MB，請換短一點或壓縮過的檔案。', true);
    const up = await assets.upload(blob, { type }), old = music.assetId;
    music = { assetId: up.id, title: f.name.replace(/\.[^.]+$/, ''), type };
    await db.doc('site/music').set(music); if (old) dropAsset(old);
    paintMusic(); meter(); say('背景音樂已換成「' + music.title + '」，前台訪客重新整理後就會聽到。' + (type === 'video/mp4' ? '' : '（這個瀏覽器只能轉成 WebM，iPhone 可能放不出來；建議改用 Chrome 或 Safari 上傳，或直接上傳 M4A 檔。）'), type !== 'video/mp4');
  } catch (err) { say(err && err.code === 'no_recorder' ? '這個瀏覽器無法轉檔，請改用 M4A 或 WebM 格式。' : '音樂上傳失敗：' + ((err && err.code) || '請換一個檔案再試'), true); }
});
$('musicReset').addEventListener('click', async (e) => {
  if (!confirmed('music', e.currentTarget, '確認改回預設')) return;
  const old = music.assetId; music = {};
  try { await db.doc('site/music').delete(); } catch (err) {}
  if (old) dropAsset(old); paintMusic(); meter(); say('已改回停格預設的展廳環境音樂。');
});

/* ---------- 首頁作品框：一次一個畫面的輪播（照片／公告／LED 電視牆），存在 site/hero，前台即時同步 ---------- */
const H = window.STILL_HERO;
let hero = H.normalize({ slides: [{ type: 'photo', workId: '' }] }), heroLoaded = false, heroBox = null, heroDirty = false;
const KIND = { photo: '照片', notice: '公告', led: 'LED 電視牆' };
const LEDC = { amber: '琥珀', red: '紅', green: '綠', white: '白' };
const preset = (s) => !s.color ? 'amber' : LEDC[s.color] ? s.color : 'custom';
const liveWorks = () => items.filter((o) => o.status === 'in' && o.assetId && !o.video);
function homeForm() {
  if (!heroLoaded) return;
  if (!heroBox) heroBox = H.mount($('hsPreview'), { hoverPause: false });
  $('hsSpeed').value = hero.speed; $('hsAuto').checked = hero.auto;
  hsRender();
}
function hsRender() {
  const live = liveWorks(), n = hero.slides.length;
  $('hsList').innerHTML = hero.slides.map((s, i) => {
    let body = '';
    if (s.type === 'photo') body = '<label class="fld">放哪一張<select data-k="workId"><option value="">自動：分數最高的作品</option>' +
      live.map((o) => '<option value="' + esc(o.id) + '"' + (o.id === s.workId ? ' selected' : '') + '>' + esc((o.concept || o.name).slice(0, 24)) + ' · ' + esc(o.branch) + ' · ' + score(o) + '分</option>').join('') + '</select></label>' +
      (s.workId && !live.some((o) => o.id === s.workId) ? '<p class="small" style="color:var(--spot)">這張已下架，首頁會跳過它。</p>' : '');
    if (s.type === 'notice') body = '<label class="fld">標題<input data-k="title" maxlength="20" value="' + esc(s.title || '') + '" placeholder="例如：開放預約"></label>' +
      '<label class="fld">內容<textarea data-k="text" rows="3" maxlength="120" placeholder="例如：12 月起開放活動與日常紀實拍攝預約，歡迎來信。">' + esc(s.text || '') + '</textarea></label>';
    if (s.type === 'led') body = '<label class="fld">電視牆要跑的字<input data-k="text" maxlength="80" value="' + esc(s.text || '') + '" placeholder="例如：2026 地方選舉影像紀錄 · 全新上架"></label>' +
      '<div class="hs-two"><div class="fld">燈的顏色<span class="hs-color"><select data-k="color" aria-label="燈的顏色">' + Object.keys(LEDC).map((c) => '<option value="' + c + '"' + (preset(s) === c ? ' selected' : '') + '>' + LEDC[c] + '</option>').join('') +
        '<option value="custom"' + (preset(s) === 'custom' ? ' selected' : '') + '>自訂顏色…</option></select>' +
        '<input type="color" data-k="color" aria-label="自訂顏色" value="' + H.ledColor(s.color) + '"' + (preset(s) === 'custom' ? '' : ' hidden') + '></span></div>' +
        '<label class="fld">文字大小<span class="hs-range"><input type="range" data-k="size" min="50" max="160" step="5" value="' + (s.size || 100) + '"><output>' + (s.size || 100) + '%</output></span></label></div>' +
        '<label class="fld">燈的間距（點越密越細緻，越疏越像大型看板）<span class="hs-range"><input type="range" data-k="dot" min="3" max="14" step="1" value="' + (s.dot || 6) + '"><output>' + (s.dot || 6) + ' px</output></span></label>';
    return '<li class="hs-item" data-i="' + i + '"><div class="hs-head"><button type="button" class="hs-name" data-show="' + i + '"><b>' + pad(i + 1) + '</b> ' + KIND[s.type] + '</button>' +
      '<span class="hs-ops"><button type="button" class="st-btn" data-mv="-1" aria-label="往前"' + (i ? '' : ' disabled') + '>↑</button>' +
      '<button type="button" class="st-btn" data-mv="1" aria-label="往後"' + (i < n - 1 ? '' : ' disabled') + '>↓</button>' +
      '<button type="button" class="st-btn" data-rm aria-label="刪除這個畫面"' + (n > 1 ? '' : ' disabled') + '>刪除</button></span></div>' + body + '</li>';
  }).join('');
  document.querySelectorAll('[data-add]').forEach((b) => { b.disabled = n >= H.MAX; });
  paintPreview();
}
function paintPreview(at) {
  if (!heroBox) return;
  heroBox.set(hero, liveWorks().map((o) => ({ ...o, video: false })));
  if (at != null) {           /* 跳到正在改的那一個（照片找不到時會被跳過，要換算位置） */
    const live = liveWorks(); let k = -1;
    hero.slides.slice(0, at + 1).forEach((s) => { const ok = s.type === 'photo' ? (!s.workId ? live.length : live.some((o) => o.id === s.workId)) : s.type === 'led' ? !!s.text : !!(s.title || s.text); if (ok) k++; });
    if (k >= 0) heroBox.go(k);
  }
}
function dirty(v) { heroDirty = v; $('hsDirty').hidden = !v; }
let typing = 0;
$('hsList').addEventListener('input', (e) => {
  const f = e.target.closest('[data-k]'); if (!f) return;
  const it = f.closest('.hs-item'), i = +it.dataset.i;
  let v = f.value;
  if (f.dataset.k === 'color') {
    const pick = it.querySelector('input[type=color]');
    if (f.tagName === 'SELECT') { pick.hidden = v !== 'custom'; if (v === 'custom') { v = pick.value; pick.focus(); } }
  }
  if (f.type === 'range') { v = +v; f.nextElementSibling.textContent = v + (f.dataset.k === 'size' ? '%' : ' px'); }
  hero.slides[i] = { ...hero.slides[i], [f.dataset.k]: v };
  dirty(true); clearTimeout(typing); typing = setTimeout(() => paintPreview(i), f.tagName === 'SELECT' || f.type === 'range' || f.type === 'color' ? 120 : 450);
});
$('hsList').addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') e.target.dispatchEvent(new Event('input', { bubbles: true })); });
$('hsList').addEventListener('click', (e) => {
  const it = e.target.closest('.hs-item'); if (!it) return; const i = +it.dataset.i;
  if (e.target.closest('[data-show]')) return paintPreview(i);
  const mv = e.target.closest('[data-mv]');
  if (mv) { const j = i + +mv.dataset.mv; const s = hero.slides; [s[i], s[j]] = [s[j], s[i]]; dirty(true); hsRender(); paintPreview(j); return; }
  if (e.target.closest('[data-rm]')) { hero.slides.splice(i, 1); dirty(true); hsRender(); }
});
document.querySelector('.hs-add').addEventListener('click', (e) => {
  const b = e.target.closest('[data-add]'); if (!b || hero.slides.length >= H.MAX) return;
  const t = b.dataset.add;
  hero.slides.push(t === 'photo' ? { type: 'photo', workId: '' } : t === 'notice' ? { type: 'notice', title: '公告', text: '' } : { type: 'led', text: '', color: 'amber', size: 100, dot: 6 });
  dirty(true); hsRender();
  const last = $('hsList').lastElementChild; last.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const inp = last.querySelector('input,textarea'); if (inp) inp.focus();
  paintPreview(hero.slides.length - 1);
});
$('hsSpeed').addEventListener('change', () => { hero.speed = $('hsSpeed').value; dirty(true); paintPreview(); });
$('hsAuto').addEventListener('change', () => { hero.auto = $('hsAuto').checked; dirty(true); paintPreview(); });
$('hsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const slides = hero.slides.map((s) => s.type === 'photo' ? { type: 'photo', workId: s.workId || '' }
    : s.type === 'notice' ? { type: 'notice', title: (s.title || '').trim().slice(0, 20), text: (s.text || '').trim().slice(0, 120) }
    : { type: 'led', text: (s.text || '').trim().slice(0, 80), color: LEDC[s.color] || /^#[0-9a-f]{6}$/i.test(s.color || '') ? s.color : 'amber', size: +s.size || 100, dot: +s.dot || 6 })
    .filter((s) => s.type === 'photo' || (s.type === 'led' ? s.text : s.title || s.text));
  if (!slides.length) return say('至少要有一個畫面（空白的公告或 LED 不會放上去）。', true);
  const data = { slides, speed: hero.speed, auto: hero.auto };
  try { await db.doc('site/hero').set(data); hero = H.normalize(data); dirty(false); hsRender(); say('首頁作品框已更新（' + slides.length + ' 個畫面），前台同步。'); }
  catch (err) { say('儲存失敗（' + ((err && err.code) || '請再試一次') + '）。', true); }
});

/* ---------- AI 對比精選：同一類的上架作品，幾張一起比，只留真正最好的 ---------- */
const COMPARE = (n) => `你是攝影展的策展人，正在做作品集的最後一輪精選。這 ${n} 張照片（依序編號 1 到 ${n}）都已經通過初選，屬於同一個類別。
請把它們放在一起比較：畫面相近、場景重複、情緒雷同的，只留最好的一張；整體明顯較弱、放進展廳會拉低水準的，也拿掉。寧缺勿濫，但每組至少留 1 張。
只回傳 JSON：{"keep": [要留下的編號], "drop": [{"n": 編號, "why": "15 字以內，說明比哪一張弱或重複"}]}`;
let comparing = false;
$('compare').addEventListener('click', async () => {
  if (!sample) return say('AI 目前無法使用。', true);
  if (comparing) { comparing = false; return say('會在這一組比完後停下。'); }
  const groups = {};
  items.filter((o) => o.status === 'in' && !o.video).forEach((o) => (groups[o.section + '|' + o.branch] = groups[o.section + '|' + o.branch] || []).push(o));
  const jobs = [];
  Object.values(groups).forEach((g) => { g.sort((a, b) => (a.at || 0) - (b.at || 0)); for (let i = 0; i < g.length; i += 6) if (g.slice(i, i + 6).length > 1) jobs.push(g.slice(i, i + 6)); });
  if (!jobs.length) return say('每一類都只有 1 張以下的上架作品，不需要對比。');
  comparing = true; $('compare').textContent = '停止對比'; let dropped = 0;
  for (let j = 0; j < jobs.length && comparing; j++) {
    const set = jobs[j]; say('AI 對比第 ' + (j + 1) + ' / ' + jobs.length + ' 組（' + ZH[set[0].section] + ' › ' + set[0].branch + '，' + set.length + ' 張）……');
    try {
      const imgs = []; for (const it of set) imgs.push(await imageOf(it));
      const r = await sample.json(COMPARE(set.length), { images: imgs, modelTier: 'default' });
      const keep = new Set((r && r.keep || []).map(Number)); if (!keep.size) continue;
      for (const d of (r.drop || [])) {
        const it = set[(+d.n) - 1]; if (!it || keep.has(+d.n)) continue;
        it.status = 'out'; it.by = 'AI'; it.reason = '對比精選後拿掉：' + String(d.why || '').slice(0, 30); save(it); dropped++;
      }
      render();
    } catch (err) { if (err && err.code === 'rate_limited') { say('AI 太忙，已停在第 ' + (j + 1) + ' 組，稍後再按一次。', true); break; } }
  }
  comparing = false; $('compare').textContent = 'AI 對比精選';
  if (!$('msg').classList.contains('warn')) say('對比精選完成：拿掉 ' + dropped + ' 張，前台同步。被拿掉的在「不納入」，可以一鍵改回來。');
});
$('back').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-resave]'); if (!b) return;
  const it = items.find((o) => o.id === b.dataset.resave); if (!it) return;
  it.saveErr = null; b.disabled = true; await save(it); render(); if (!it.saveErr) say('「' + it.name + '」已存好' + (it.status === 'in' && it.assetId ? '，前台同步上架。' : '。'));
});
$('pause').addEventListener('click', () => { stop(); say('已暫停，目前這張判別完就停。'); });
$('back').addEventListener('click', async (e) => {
  const f = e.target.closest('[data-folder]'); if (f) { folder = f.dataset.folder.split('|'); shown = PAGE; render(); return; }
  if (e.target.closest('[data-up]')) { e.preventDefault(); folder = null; render(); return; }
  const sk = e.target.closest('[data-skip]');
  if (sk) { const it = items.find((o) => o.id === sk.dataset.skip); if (it) { it.status = 'out'; it.by = '你'; it.reason = it.reason || '你決定不納入。'; save(it); render(); say('「' + it.name + '」已放到「不納入」。'); } return; }
  const b = e.target.closest('[data-flip]'); if (!b) return;
  const it = items.find((o) => o.id === b.dataset.flip); if (!it) return;
  const toIn = it.status !== 'in';
  it.status = toIn ? 'in' : 'out'; it.by = '你';
  if (toIn) {
    if (!it.section) { it.section = 'work'; it.branch = it.video ? '小影片' : FOLDERS.work[0]; }
    if (!it.concept && sample) it.concept = '[一句理念]';
    if (!it.quality) it.quality = 100;
    await keep(it);
    if (!it.assetId) say('「' + it.name + '」已改為納入，但要重新拖進原檔一次才能上架到前台。', true);
  }
  save(it); render();
});
$('back').addEventListener('change', (e) => {
  const ed = e.target.closest('[data-edit]');
  if (ed) { const it = items.find((o) => o.id === ed.dataset.edit); if (it) { const v = ed.value.trim().slice(0, 40); if (v === it.concept) return; it.tried = [...new Set([...(it.tried || []), it.concept].filter(Boolean))].slice(-12); it.concept = v; it.manual = !!v; it.options = null; save(it); render(); say(v ? '已存下你手寫的理念' + (it.status === 'in' ? '，前台同步。' : '。') + '「AI 重寫全部理念」不會覆蓋它。' : '理念已清空。'); } return; }
  const s = e.target.closest('[data-cat]'); if (!s) return;
  const it = items.find((o) => o.id === s.dataset.cat); if (!it) return;
  [it.section, it.branch] = s.value.split('|'); it.by = '你'; save(it); render();
  say('已歸檔到 ' + ZH[it.section] + ' › ' + it.branch + (it.status === 'in' ? '，前台同步更新。' : '。'));
});

function deny(text, signedIn) {
  $('denied').hidden = false; $('deniedWhy').textContent = text; $('ltBody').hidden = true; $('ltMain').classList.add('locked');
  $('loginOut').hidden = !signedIn; $('loginForm').hidden = !!signedIn; $('setupForm').hidden = true;
}
/* 登入：只用密碼（Email 已寫在網站裡，不寄信） */
$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const b = e.target.querySelector('[type=submit]'); b.disabled = true; $('loginMsg').textContent = '登入中……';
  try { await window.TINGGE_AUTH.signInPassword($('loginPw').value); location.hash = 'lighttable'; location.reload(); }
  catch (err) { $('loginMsg').textContent = err && err.code === 'wrong_password' ? '密碼不對。第一次使用或忘記密碼，請按「第一次使用／忘記密碼」。' : err && err.code === 'rate_limited' ? '嘗試太多次了，請過幾分鐘再試。' : '登入失敗，請再試一次。'; b.disabled = false; }
});
$('setupOpen').addEventListener('click', () => { $('loginForm').hidden = true; $('setupForm').hidden = false; $('loginMsg').textContent = ''; $('setupCode').focus(); });
$('setupBack').addEventListener('click', () => { $('setupForm').hidden = true; $('loginForm').hidden = false; $('loginMsg').textContent = ''; });
$('setupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pw = $('setupPw').value;
  if (pw.length < 8) { $('loginMsg').textContent = '密碼至少要 8 個字。'; return; }
  if (pw !== $('setupPw2').value) { $('loginMsg').textContent = '兩次輸入的密碼不一樣。'; return; }
  const b = e.target.querySelector('[type=submit]'); b.disabled = true; $('loginMsg').textContent = '設定中……';
  try { await window.TINGGE_AUTH.setupPassword($('setupCode').value.trim(), pw); location.hash = 'lighttable'; location.reload(); }
  catch (err) { $('loginMsg').textContent = err && err.code === 'bad_code' ? '設定碼不對、已用過或已過期。請跟 Claude 要一組新的。' : err && err.code === 'weak' ? '密碼至少要 8 個字。' : '設定失敗，請再試一次。'; b.disabled = false; }
});
$('pwOpen').addEventListener('click', () => { $('pwForm').hidden = !$('pwForm').hidden; if (!$('pwForm').hidden) $('pwNew').focus(); });
$('pwForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pw = $('pwNew').value; if (pw.length < 8) { $('pwMsg').textContent = '至少要 8 個字。'; return; }
  $('pwMsg').textContent = '儲存中……';
  try { await window.TINGGE_AUTH.setPassword(pw); $('pwNew').value = ''; $('pwMsg').textContent = '密碼已設定。之後在任何裝置都能用 Email＋這組密碼登入，不用再收信。'; }
  catch (err) { $('pwMsg').textContent = err && err.code === 'same' ? '跟原本的密碼一樣，請換一組。' : err && err.code === 'weak' ? '密碼太簡單，請換長一點、混合字母和數字。' : '設定失敗（' + ((err && err.message) || '請重新登入後再試') + '）。'; }
});
$('loginOut').addEventListener('click', () => window.TINGGE_AUTH.signOut());
$('logout').addEventListener('click', () => window.TINGGE_AUTH.signOut());
$('level').innerHTML = Object.entries(LEVELS).map(([k, v]) => '<option value="' + k + '">' + v.zh + '</option>').join('');
$('level').addEventListener('change', (e) => {
  level = e.target.value;
  if (db) db.doc('settings/select').set({ level }).catch(() => {});
  say('選片嚴格度改為「' + L().zh + '」：之後放進來的照片照這個標準判斷。');
});
window.addEventListener('still:route', async (e) => {
  if (!e.detail.back || started) return;
  started = true; render();
  const c = await caps; db = c.db; assets = c.assets; sample = c.sample;
  if (!db) return deny('連不上資料庫，請檢查網路後重新整理。');
  let owner = false;
  try { owner = await c.user.canEdit(); } catch (err) {}
  if (!owner) {
    const who = window.TINGGE_AUTH.email();
    return who ? deny('目前登入的是 ' + who + '，不是網站擁有者，所以不能進入光桌。', true) : deny('光桌只有網站擁有者能進入，請輸入登入密碼。');
  }
  noAI();
  say('照片放進來後，先用免費規則檢查；通過的會放在「等你挑選」，由你決定要不要上架。');
  try { await load(); }
  catch (err) { say('讀取選片紀錄失敗（' + ((err && err.code) || '未知原因') + '），請重新整理頁面再試一次。', true); render(); }
});
}
