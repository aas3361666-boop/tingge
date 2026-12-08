/* 停格 TINGGE · 共用：分類清單、資料庫、前後台切換
   前台與光桌讀寫同一份資料：
   gallery/<id>  已上架的作品（前台讀，光桌寫）
   photos/<id>   每張照片的選片紀錄（只有光桌讀寫）
   bookings/<id> 前台送出的預約（訪客寫，光桌讀） */
window.STILL = (() => {
  const MENU = [
    { k: 'work', zh: '工作', path: '政治', en: 'Work', title: '選戰 2026', type: '政治・活動', br: ['全部作品','政治','車掃','掃街','拜戶','市場','造勢','小影片'], uses: ['新聞稿與媒體配圖','競選回顧影片','社群貼文'] },
    { k: 'landscape', zh: '風景', en: 'Landscape', title: '風景', type: '風景', br: ['風景','作品風景'], uses: ['觀光宣傳','月曆與明信片','空間掛畫'] },
    { k: 'travel', zh: '旅行', en: 'Travel', title: '旅行', type: '旅行', br: ['旅行','作品旅行'], uses: ['旅遊雜誌','飯店與民宿官網','社群貼文'] },
    { k: 'food', zh: '美食', en: 'Food', title: '美食', type: '美食', br: ['美食','作品美食'], uses: ['菜單與外送平台','餐廳官網','品牌社群'] },
    { k: 'play', zh: '玩樂', en: 'Play', title: '玩樂', type: '玩樂', br: ['玩樂','作品玩樂'], uses: ['活動紀錄','品牌社群','廣告素材'] },
    { k: 'video', zh: '小影片', en: 'Film', title: '小影片', type: '小影片', br: ['風景','旅行','美食','玩樂'], uses: ['社群短影音','廣告開場','活動回顧'] },
    { k: 'about', zh: '關於我們', en: 'About', br: [] }
  ];
  /* 光桌歸檔用：每個展廳實際的分類資料夾 */
  const FOLDERS = { work: ['政治','車掃','掃街','拜戶','市場','造勢'], landscape: ['風景'], travel: ['旅行'], food: ['美食'], play: ['玩樂'] };
  const pad = (n) => (n < 10 ? '0' : '') + n;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const caps = Promise.all(['db','assets','sample','user'].map((n) => window.claude && claude.use ? claude.use(n).catch(() => null) : Promise.resolve(null)))
    .then(([db, assets, sample, user]) => ({ db, assets, sample, user }));

  /* 質感分數 0–100（舊紀錄是 1–5 分，換算成百分） */
  const score = (w) => { const q = +w.quality || 0; return q > 0 && q <= 5 ? q * 20 : q; };

  /* 前台的分類規則：小分支要顯示哪些作品 */
  function filter(list, sec, br) {
    return list.filter((w) => {
      if (sec === 'video') return w.video && w.section === ({ '風景':'landscape','旅行':'travel','美食':'food','玩樂':'play' })[br];
      if (w.section !== sec) return false;
      if (sec === 'work') return br === '全部作品' ? true : br === '小影片' ? !!w.video : !w.video && w.branch === br;
      if (w.video) return false;          /* 影片只放在「小影片」 */
      return br.indexOf('作品') === 0 ? score(w) >= 80 : true;
    });
  }

  function route() {
    const back = location.hash === '#lighttable';
    $('front').hidden = back; $('back').hidden = !back;
    document.title = back ? '光桌 選片台' : '停格 TINGGE';
    window.dispatchEvent(new CustomEvent('still:route', { detail: { back } }));
  }
  window.addEventListener('hashchange', route);
  document.addEventListener('DOMContentLoaded', route);

  return { MENU, FOLDERS, pad, $, esc, caps, filter, score };
})();
