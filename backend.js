/* 停格 TINGGE · 後端連接（Supabase）
   網站其他程式照舊呼叫 claude.use('db' | 'assets' | 'user' | 'sample')，這裡把它們接到 Supabase：
   資料 → docs 資料表（coll＝分類，id＝編號，data＝內容）
   照片／影片／音樂 → Storage 的 media 空間（公開可看）
   登入 → Supabase Auth：擁有者用 Email 收登入連結
   AI → 目前沒有（sample 回傳 null，光桌改成手動挑選） */
(() => {
  const URL_ = 'https://supygrmbhixyvuksotpg.supabase.co';
  const KEY = 'sb_publishable_3MBz7jKtIeMh-a0UmNu6Dw_1_QZNDZR';      /* 公開用的金鑰，本來就可以放在網頁上 */
  const OWNER = 'aas3361666@gmail.com';
  const BUCKET = 'media';
  const LIMIT = { bytes: 1073741824, files: 100000 };                 /* 免費方案：檔案空間 1GB */

  const sb = window.supabase.createClient(URL_, KEY, { auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  window.BLOB = (id) => id ? URL_ + '/storage/v1/object/public/' + BUCKET + '/' + encodeURIComponent(id) : '';

  /* ---- 登入 ---- */
  /* 從登入信點回來時，網址會帶登入資料：記下來，登入完成後直接進光桌 */
  const fromMail = /access_token=|refresh_token=/.test(location.hash) || /[?&]lt=1/.test(location.search);
  let sess = null;
  const ready = sb.auth.getSession().then(({ data }) => { sess = data.session; }).catch(() => {});
  sb.auth.onAuthStateChange((ev, s) => {
    sess = s;
    if (fromMail && s && (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') && location.hash !== '#lighttable') {   /* 從登入信回來：直接進光桌 */
      history.replaceState(null, '', location.pathname + '#lighttable'); window.dispatchEvent(new HashChangeEvent('hashchange'));
    }
  });
  const isOwner = () => !!(sess && sess.user && (sess.user.email || '').toLowerCase() === OWNER);
  window.TINGGE_AUTH = {
    ready, isOwner, email: () => (sess && sess.user && sess.user.email) || '',
    async sendLink(email) {
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname + '?lt=1', shouldCreateUser: true } });
      if (error) throw { code: error.status === 429 ? 'rate_limited' : 'send_failed', message: error.message };
    },
    async signInPassword(password) {
      const { error } = await sb.auth.signInWithPassword({ email: OWNER, password });
      if (error) throw { code: error.status === 429 ? 'rate_limited' : /invalid/i.test(error.message) ? 'wrong_password' : 'login_failed', message: error.message };
    },
    async setupPassword(code, password) {       /* 第一次／忘記密碼：用一次性設定碼設定密碼，不寄信 */
      const { data, error } = await sb.rpc('set_owner_password', { code, new_password: password });
      if (error) throw { code: /weak/.test(error.message) ? 'weak' : 'failed', message: error.message };
      if (!data) throw { code: 'bad_code' };
      await this.signInPassword(password);
    },
    async setPassword(password) {
      const { error } = await sb.auth.updateUser({ password });
      if (error) throw { code: /weak|short|least/i.test(error.message) ? 'weak' : /same|different/i.test(error.message) ? 'same' : 'failed', message: error.message };
    },
    async signOut() { await sb.auth.signOut(); location.hash = 'top'; location.reload(); }
  };

  /* ---- 資料 ---- */
  const err = (e) => { const x = new Error((e && e.message) || 'db_error'); x.detail = e && (e.message || e.code); x.code = (e && (e.code === '42501' || /row-level security/i.test(e.message || ''))) ? 'permission_denied' : 'db_error'; return x; };
  const snapDoc = (coll, id, row) => ({ id, exists: !!row, data: () => (row ? { ...row.data } : undefined) });
  const snapList = (rows) => ({ docs: rows.map((r) => ({ id: r.id, exists: true, data: () => ({ ...r.data }) })), size: rows.length, empty: !rows.length });
  function live(coll, id, refresh) {                    /* 有人改資料就重新讀一次 */
    let t = 0; const name = 'docs-' + coll + '-' + (id || '*') + '-' + Math.random().toString(36).slice(2, 7);
    const ch = sb.channel(name).on('postgres_changes', { event: '*', schema: 'public', table: 'docs', filter: 'coll=eq.' + coll }, (p) => {
      const rid = (p.new && p.new.id) || (p.old && p.old.id);
      if (id && rid && rid !== id) return;
      clearTimeout(t); t = setTimeout(refresh, 250);
    }).subscribe();
    return () => sb.removeChannel(ch);
  }
  function docRef(coll, id) {
    const get = async () => { await ready; const { data, error } = await sb.from('docs').select('id,data').eq('coll', coll).eq('id', id).maybeSingle(); if (error) throw err(error); return snapDoc(coll, id, data); };
    return {
      id, get,
      async set(data) {
        await ready;
        const row = { coll, id, data, at: typeof data.at === 'number' ? Math.round(data.at) : null, updated_at: new Date().toISOString() };
        if (!isOwner()) {                                /* 訪客只能新增（預約）：每次一筆新的 */
          row.id = id + '-' + Date.now().toString(36);
          const { error } = await sb.from('docs').insert(row); if (error) throw err(error); return;
        }
        const { error } = await sb.from('docs').upsert(row, { onConflict: 'coll,id' }); if (error) throw err(error);
      },
      async delete() {
        await ready;
        const { error, count } = await sb.from('docs').delete({ count: 'exact' }).eq('coll', coll).eq('id', id);
        if (error) throw err(error);
        if (count === 0 && isOwner()) { const { data } = await sb.from('docs').select('id').eq('coll', coll).eq('id', id).maybeSingle(); if (data) { const x = new Error('沒有刪除權限（登入可能過期）'); x.code = 'not_deleted'; throw x; } }
      },
      onSnapshot(cb, onErr) {
        const refresh = () => get().then(cb, (e) => onErr && onErr(e));
        refresh(); return live(coll, id, refresh);
      }
    };
  }
  function query(coll, q) {
    const run = async () => {
      await ready;
      let r = sb.from('docs').select('id,data').eq('coll', coll);
      (q.where || []).forEach(([f, op, v]) => { const m = { '<': 'lt', '<=': 'lte', '>': 'gt', '>=': 'gte', '==': 'eq' }[op]; if (f === 'at' && m) r = r[m]('at', v); });
      if (q.order) r = r.order(q.order[0] === 'at' ? 'at' : 'id', { ascending: q.order[1] !== 'desc', nullsFirst: false });
      r = r.limit(Math.min(1000, q.limit || 1000));
      const { data, error } = await r; if (error) throw err(error); return snapList(data || []);
    };
    return {
      orderBy: (f, d) => query(coll, { ...q, order: [f, d || 'asc'] }),
      where: (f, op, v) => query(coll, { ...q, where: [...(q.where || []), [f, op, v]] }),
      limit: (n) => query(coll, { ...q, limit: n }),
      doc: (id) => docRef(coll, id),
      get: run,
      onSnapshot(cb, onErr) { const refresh = () => run().then(cb, (e) => onErr && onErr(e)); refresh(); return live(coll, null, refresh); }
    };
  }
  const db = { collection: (c) => query(c, {}), doc: (p) => { const [c, ...rest] = p.split('/'); return docRef(c, rest.join('/')); } };

  /* ---- 檔案 ---- */
  const EXT = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'video/mp4': 'mp4', 'video/webm': 'webm' };
  const assets = {
    async upload(blob, opts) {
      await ready;
      const type = (opts && opts.type) || blob.type || 'application/octet-stream';
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('') + '.' + (EXT[type] || 'bin');
      const { error } = await sb.storage.from(BUCKET).upload(id, blob, { contentType: type, cacheControl: '31536000', upsert: false });
      if (error) { const x = new Error(error.message); x.code = /exceed|quota|size/i.test(error.message) ? (/maximum allowed size|too large/i.test(error.message) ? 'too_large' : 'quota_or_state') : 'upload_failed'; throw x; }
      return { id, sizeBytes: blob.size };
    },
    async list() {
      await ready;
      const out = []; let off = 0;
      for (;;) {
        const { data, error } = await sb.storage.from(BUCKET).list('', { limit: 1000, offset: off, sortBy: { column: 'created_at', order: 'asc' } });
        if (error) throw err(error);
        (data || []).filter((f) => f.id).forEach((f) => out.push({ id: f.name, size: (f.metadata && f.metadata.size) || 0, type: f.metadata && f.metadata.mimetype }));
        if (!data || data.length < 1000) break; off += 1000;
      }
      return { assets: out, usage: { bytes: out.reduce((s, a) => s + a.size, 0), files: out.length, maxBytes: LIMIT.bytes, maxFiles: LIMIT.files } };
    },
    async delete(id) { await ready; const { error } = await sb.storage.from(BUCKET).remove([id]); if (error) throw err(error); }
  };

  /* ---- 身分 ---- */
  let vid = ''; try { vid = localStorage.getItem('tingge-visitor') || ''; if (!vid) { vid = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); localStorage.setItem('tingge-visitor', vid); } } catch (e) { vid = 'v' + Date.now().toString(36); }
  const user = { canEdit: async () => { await ready; return isOwner(); }, id: async () => vid };

  window.claude = { use: async (name) => ({ db, assets, user, sample: null })[name] || null };
})();
