/* 停格 TINGGE · 影片與音樂的處理工具（光桌使用）
   影片：讀長度與尺寸、抓三個畫面給 AI 看、太大就在瀏覽器裡壓成 1280px 的 WebM／MP4
   音樂：M4A／WebM 直接上傳；MP3、WAV 等先轉成 WebM（Opus）再上傳 */
window.STILL_MEDIA = (() => {
  const VIDEO = { maxSec: 180, minSide: 720, keepMB: 30, long: 1280, bps: 3000000 };
  const isVideo = (f) => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
  const isAudio = (f) => /^audio\//.test(f.type) || /\.(mp3|m4a|aac|wav|ogg|oga|flac|webm)$/i.test(f.name);
  const jpeg = (c, q) => new Promise((r) => c.toBlob(r, 'image/jpeg', q));
  const wait = (el, ev) => new Promise((ok, no) => { el.addEventListener(ev, ok, { once: true }); el.addEventListener('error', () => no(new Error('decode')), { once: true }); });

  function frame(v, max) {
    const r = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * r); c.height = Math.round(v.videoHeight * r);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); return c;
  }
  /* 讀影片：長度、尺寸、20%／50%／80% 三張畫面（給 AI），中間那張做封面 */
  async function probe(file) {
    const v = document.createElement('video'), url = URL.createObjectURL(file);
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    try {
      await wait(v, 'loadeddata');
      if (!isFinite(v.duration)) {          /* 有些檔案（例如瀏覽器錄的 WebM）一開始讀不到長度：跳到最後再讀 */
        v.currentTime = 1e7; await wait(v, 'seeked'); v.currentTime = 0; await wait(v, 'seeked');
      }
      if (!isFinite(v.duration) || !v.duration) throw new Error('duration');
      const out = { sec: v.duration, w: v.videoWidth, h: v.videoHeight, frames: [], poster: null };
      for (const p of [.2, .5, .8]) {
        v.currentTime = Math.min(v.duration - .05, v.duration * p); await wait(v, 'seeked');
        out.frames.push(await jpeg(frame(v, 768), .82));
        if (p === .5) out.poster = await jpeg(frame(v, 1600), .86);
      }
      return out;
    } finally { URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); }
  }
  /* 太大或格式不收（例如 MOV）時，在瀏覽器裡重新錄成 1280px：需要影片本身長度的時間 */
  async function transcode(file, onTick) {
    const type = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
    if (!type) throw { code: 'no_recorder' };
    const v = document.createElement('video'), url = URL.createObjectURL(file);
    v.src = url; v.playsInline = true; v.preload = 'auto';
    await wait(v, 'loadeddata');
    const c = frame(v, VIDEO.long), x = c.getContext('2d'), stream = c.captureStream(30);
    let ac = null;
    try {                                   /* 保留原聲：影片聲音接到錄音，不從喇叭放出來 */
      ac = new AudioContext(); const src = ac.createMediaElementSource(v), dst = ac.createMediaStreamDestination();
      src.connect(dst); dst.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    } catch (e) { v.muted = true; }
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: VIDEO.bps, audioBitsPerSecond: 128000 }), parts = [];
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    const done = new Promise((r) => { rec.onstop = r; });
    let raf = 0;
    const draw = () => { x.drawImage(v, 0, 0, c.width, c.height); onTick && onTick(v.currentTime / v.duration); raf = requestAnimationFrame(draw); };
    rec.start(1000);
    try { await v.play(); } catch (e) { v.muted = true; await v.play(); }
    draw();
    await wait(v, 'ended'); cancelAnimationFrame(raf); rec.stop(); await done;
    URL.revokeObjectURL(url); ac && ac.close();
    return new Blob(parts, { type: type.split(';')[0] });
  }
  /* 決定上傳哪個檔：MP4／WebM 且 30MB 內就用原檔，否則壓縮 */
  async function videoForUpload(file, onTick) {
    const kind = /\.webm$/i.test(file.name) || file.type === 'video/webm' ? 'video/webm' : /\.(mp4|m4v)$/i.test(file.name) || file.type === 'video/mp4' ? 'video/mp4' : '';
    if (kind && file.size <= VIDEO.keepMB * 1048576) return { blob: file, type: kind };
    const b = await transcode(file, onTick);
    if (b.size > 32 * 1048576) throw { code: 'too_large' };
    return { blob: b, type: b.type };
  }
  /* 音樂：M4A／MP4 → video/mp4，WebM → video/webm；其他格式先轉 */
  async function audioForUpload(file, onTick) {
    if (/\.(m4a|mp4|aac)$/i.test(file.name) || file.type === 'audio/mp4' || file.type === 'audio/x-m4a') return { blob: file, type: 'video/mp4' };
    if (/\.webm$/i.test(file.name) || file.type === 'audio/webm') return { blob: file, type: 'video/webm' };
    /* 優先轉成 AAC（MP4）：iPhone、Android、電腦都能放；瀏覽器不支援時才用 WebM */
    const type = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4;codecs=mp4a.40.5', 'audio/webm;codecs=opus', 'audio/webm'].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
    if (!type) throw { code: 'no_recorder' };
    const ac = new AudioContext(), buf = await ac.decodeAudioData(await file.arrayBuffer());
    const src = ac.createBufferSource(), dst = ac.createMediaStreamDestination(); src.buffer = buf; src.connect(dst);
    const rec = new MediaRecorder(dst.stream, { mimeType: type, audioBitsPerSecond: 192000 }), parts = [];
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    const done = new Promise((r) => { rec.onstop = r; });
    const t0 = ac.currentTime, tick = setInterval(() => onTick && onTick((ac.currentTime - t0) / buf.duration), 500);
    rec.start(1000); src.start(); await new Promise((r) => { src.onended = r; });
    clearInterval(tick); rec.stop(); await done; ac.close();
    return { blob: new Blob(parts, { type: type.split(';')[0] }), type: type.startsWith('audio/mp4') ? 'video/mp4' : 'video/webm' };
  }
  const clock = (s) => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
  return { VIDEO, isVideo, isAudio, probe, videoForUpload, audioForUpload, clock };
})();
