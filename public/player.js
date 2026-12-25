import * as P from './protocol.js';

export const QUALITY = {
  auto: { label: 'Tự động' },
  low: { label: 'Tiết kiệm', size: 720, kbps: 1000, fps: 24 },
  mid: { label: 'Cân bằng', size: 1024, kbps: 2500, fps: 30 },
  high: { label: 'Nét', size: 1600, kbps: 6000, fps: 60 },
};

// Chế độ tự động: mạng nghẽn thì xuống một nấc, thông lâu thì quay lên. Đổi nấc phải mở lại luồng (khoảng 1-2 giây) nên không đổi liên tục.
const LADDER = [{ size: 600, kbps: 500, fps: 20 }, QUALITY.low, QUALITY.mid];
export class Auto {
  constructor(top) { this.top = this.i = top; this.slows = []; this.last = this.changed = 0; this.wait = 60e3; }
  get q() { return LADDER[this.i]; }
  move(d, now) { this.i += d; this.changed = this.last = now; this.slows = []; return true; }
  slow(now) {
    if (now - this.changed < 4000) return false; // luồng vừa mở, chưa ổn định
    this.last = now; this.slows = [...this.slows.filter((t) => now - t < 15e3), now];
    if (this.slows.length < 3 || this.i === 0) return false;
    if (this.up) { this.wait = Math.min(600e3, this.wait * 2); this.up = false; } // vừa lên đã nghẽn: lần sau chờ lâu hơn
    return this.move(-1, now);
  }
  tick(now) { if (this.i >= this.top || now - this.last < this.wait) return false; this.up = true; return this.move(1, now); }
}
const startTier = () => { const c = navigator.connection, phone = matchMedia('(pointer:coarse)').matches; return c?.saveData ? 0 : !phone || c?.type === 'wifi' ? 2 : 1; };

export class Player {
  constructor(canvas, input, on) {
    this.cv = canvas; this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    this.input = input; this.on = on; this.ids = new Map(); this.ac = new AbortController();
    this.muted = true; this.retry = 0; this.frames = 0;
    this.bindPointer(); this.bindKeyboard(); this.bindPage();
    this.timer = setInterval(() => {
      if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ ping: Math.round(performance.now()) }));
      this.on.stats?.({ fps: this.frames, rtt: this.rtt }); this.frames = 0;
      if (this.auto && this.live && !document.hidden && this.auto.tick(performance.now())) this.open(this.id, 'auto', true);
    }, 1000);
  }
  slow() { if (this.auto && !document.hidden && this.auto.slow(performance.now())) this.open(this.id, 'auto', true); }
  // Ẩn trang (khóa màn hình, sang ứng dụng khác) thì ngừng nhận hình cho đỡ tốn 4G; quay lại thì nối ngay.
  bindPage() {
    document.addEventListener('visibilitychange', () => {
      if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ hold: document.hidden }));
      else if (!document.hidden && !this.ws && this.again) { this.retry = 0; this.open(this.id, this.quality); }
    }, { signal: this.ac.signal });
  }
  // quiet: đổi nấc chất lượng, giữ nguyên hình cũ trong lúc chờ
  open(id, quality, quiet) {
    this.id = id; this.quality = quality; clearTimeout(this.rt);
    this.drop();
    if (quality !== 'auto') this.auto = null; else this.auto ??= new Auto(startTier());
    const q = this.auto ? this.auto.q : QUALITY[quality]; this.again = false; this.rtt = null;
    const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${id}?size=${q.size}&kbps=${q.kbps}&fps=${q.fps}&audio=${window.AudioDecoder ? 1 : 0}`);
    ws.binaryType = 'arraybuffer'; this.got = 0; this.lastAck = 0;
    if (!quiet) this.on.status('connecting');
    ws.onopen = () => { if (!this.muted) ws.send(JSON.stringify({ sound: true })); if (document.hidden) ws.send(JSON.stringify({ hold: true })); };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      if (typeof e.data === 'string') return this.message(JSON.parse(e.data));
      this.got += e.data.byteLength;
      if (this.got - this.lastAck > 16384 || this.got < 65536) { this.lastAck = this.got; ws.send(JSON.stringify({ ack: this.got })); }
      const v = new DataView(e.data); if (v.getUint8(0) === 3) return this.still(new Blob([new Uint8Array(e.data, 1)], { type: 'image/png' }), ws);
      const h = P.header(v, 1), body = new Uint8Array(e.data, 13);
      if (v.getUint8(0) === 1) this.video(h, body); else this.audio(h, body);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ws = null; this.ids.clear();
      if (e.code === 4001) return this.on.status('taken', e.reason);
      if (e.code === 4003) return this.on.status('off');
      this.again = true; if (++this.retry > 6) return this.on.status('failed', e.reason);
      this.on.status('retry', e.reason); this.rt = setTimeout(() => this.open(this.id, this.quality), Math.min(8000, 600 * 2 ** (this.retry - 1)));
    };
  }
  drop() {
    const ws = this.ws; this.ws = null; if (ws) ws.close();
    for (const k of ['vd', 'ad']) { if (this[k] && this[k].state !== 'closed') this[k].close(); this[k] = null; }
    this.cfg = null; this.ids.clear(); clearTimeout(this.st); clearTimeout(this.pt); this.st = null; this.isDark = false; this.cover = false;
  }
  close() { clearInterval(this.timer); clearTimeout(this.rt); this.drop(); this.ac.abort(); this.actx?.close(); }
  send(b) { if (this.ws?.readyState === 1) this.ws.send(b); this.used = performance.now(); if (this.cover) { clearTimeout(this.st); this.st = setTimeout(() => this.ask(), 0); } }
  message(m) {
    if (m.t === 'pong') { this.rtt = Math.round(performance.now() - m.ts); if (this.rtt > 1200) this.slow(); }
    else if (m.t === 'still') this.again_();
    else if (m.t === 'turn') this.turn = m.r;
    else if (m.t === 'slow') this.slow();
    else if (m.t === 'clip') this.on.clip?.(m.text);
    else if (m.t === 'audio') this.on.audio?.(m.on);
  }
  video(h, body) {
    if (h.session) { this.w = h.width; this.h = h.height; return; }
    if (h.config) {
      this.cfg = body.slice();
      const codec = P.avcCodec(this.cfg);
      if (this.vd && this.vd.state !== 'closed') this.vd.close();
      const vd = this.vd = new VideoDecoder({
        output: (f) => {
          if (this.vd === vd) {
            if (this.cv.width !== f.displayWidth || this.cv.height !== f.displayHeight) { this.cv.width = f.displayWidth; this.cv.height = f.displayHeight; this.on.size(f.displayWidth, f.displayHeight); this.isDark = false; } // đổi khung theo hình thật, không theo báo trước
            this.probeSoon(f); if (!this.cover) { this.ctx.drawImage(f, 0, 0); this.drawLow(); } this.frames++;
            if (!this.live) { this.live = true; this.retry = 0; this.on.status('live'); }
          }
          f.close();
        },
        error: () => { if (this.vd === vd) { this.vd = null; this.send(P.simple(17)); } },
      });
      this.live = false; vd.configure({ codec, optimizeForLatency: true }); return;
    }
    if (!this.vd || this.vd.state !== 'configured') return;
    let data = body;
    if (h.key && this.cfg) { data = new Uint8Array(this.cfg.length + body.length); data.set(this.cfg); data.set(body, this.cfg.length); this.keyed = this.vd; }
    if (this.keyed !== this.vd) return; // bộ giải mã phải bắt đầu bằng khung đầy đủ
    this.vd.decode(new EncodedVideoChunk({ type: h.key ? 'key' : 'delta', timestamp: h.pts, data }));
  }
  // Phần điểm ảnh đen tuyền, đo trên bản thu nhỏ.
  black(img, box) {
    const c = this.probe ??= Object.assign(document.createElement('canvas'), { width: 24, height: 24 }), x = this.px ??= c.getContext('2d', { alpha: false, willReadFrequently: true });
    if (box) x.drawImage(img, ...box, 0, 0, 24, 24); else x.drawImage(img, 0, 0, 24, 24); const d = x.getImageData(0, 0, 24, 24).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 12) n++; return n / 576;
  }
  // Android che đen màn hình nhập mã khóa. Thấy hình gần như đen hẳn thì xin ảnh chụp từ trình giả lập, hết đen thì về luồng hình.
  // Đo tối đa 5 lần mỗi giây cho nhẹ máy; luôn đo lại khung cuối cùng trước khi hình đứng yên.
  probeSoon(f) {
    const now = performance.now(); clearTimeout(this.pt); this.pt = null;
    if (this.isDark || now - (this.probed || 0) > 200) { this.probed = now; this.dark(f); } else this.pt = setTimeout(() => { if (this.vd) { this.probed = performance.now(); this.dark(this.cv); } }, 210);
  }
  dark(f) {
    const b = this.black(f), was = this.isDark; this.level = b; this.isDark = b > 0.8;
    if (!this.isDark) { this.cover = false; clearTimeout(this.st); this.st = null; } else if (!was || !this.st) { this.gap = 0; this.ask('new'); }
  }
  busy() { return performance.now() - (this.used || 0) < 3000; }
  ask(k = this.cover && this.busy() ? 'fast' : 'more') { clearTimeout(this.st); this.st = setTimeout(() => this.ask(), 3000); if (this.ws?.readyState === 1 && !document.hidden) this.ws.send(JSON.stringify({ still: k })); } // hẹn giờ phòng khi không có trả lời
  again_() { if (!this.isDark) return; clearTimeout(this.st); this.st = setTimeout(() => this.ask(), this.cover ? (this.busy() ? 0 : 700) : this.gap = Math.min(10e3, (this.gap || 500) * 2)); }
  async still(blob, ws) {
    const m = await createImageBitmap(blob).catch(() => null); if (!m || this.ws !== ws || !this.isDark) return m?.close();
    // Khi gập, Android chỉ dùng phần giữa màn hình thật, ảnh chụp có viền đen: cắt đúng phần giữa theo tỉ lệ của luồng hình.
    const c = this.cv, side = this.turn % 2 === 1, [cw, ch] = side ? [c.height, c.width] : [c.width, c.height], k = Math.min(m.width / cw, m.height / ch), w = cw * k, t = ch * k, box = [(m.width - w) / 2, (m.height - t) / 2, w, t];
    this.cover = this.black(m, box) < this.level - 0.1; // màn hình đen thật (đang tắt, ứng dụng nền đen) thì giữ luồng hình
    if (this.cover) { const x = this.ctx; x.save(); x.translate(c.width / 2, c.height / 2); x.rotate(-Math.PI / 2 * (this.turn || 0)); x.drawImage(m, ...box, -cw / 2, -ch / 2, cw, ch); x.restore(); this.drawLow(); }
    m.close(); this.again_();
  }
  // Máy gập mở nửa: nửa dưới (hoặc nửa phải khi xoay ngang) vẽ riêng để nghiêng đi được.
  setLow(el) { this.low = el; this.drawLow(); }
  drawLow() {
    const l = this.low, c = this.cv; if (!l) return; const side = c.width > c.height, w = side ? c.width >> 1 : c.width, t = side ? c.height : c.height >> 1;
    if (l.width !== w || l.height !== t) { l.width = w; l.height = t; }
    l.getContext('2d', { alpha: false }).drawImage(c, side ? c.width - w : 0, side ? 0 : c.height - t, w, t, 0, 0, w, t);
  }
  audio(h, body) {
    if (h.config) {
      this.ad = new AudioDecoder({ output: (d) => this.play(d), error: () => { this.ad = null; } });
      this.ad.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2 }); return;
    }
    if (!this.muted && this.ad?.state === 'configured') this.ad.decode(new EncodedAudioChunk({ type: 'key', timestamp: h.pts, data: body }));
  }
  setMuted(m) { this.muted = m; if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ sound: !m })); if (!m) { this.actx ??= new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' }); this.actx.resume(); this.at = 0; } }
  play(d) {
    const now = this.actx.currentTime, b = this.actx.createBuffer(d.numberOfChannels, d.numberOfFrames, d.sampleRate);
    for (let c = 0; c < d.numberOfChannels; c++) d.copyTo(b.getChannelData(c), { planeIndex: c, format: 'f32-planar' });
    const dur = b.duration; d.close();
    if (!this.at || this.at < now) this.at = now + 0.08; // đệm 80 ms chống giật
    if (this.at > now + 0.4) return;                      // trễ dồn quá nhiều thì bỏ bớt
    const s = this.actx.createBufferSource(); s.buffer = b; s.connect(this.actx.destination); s.start(this.at); this.at += dur;
  }
  // tap: bộ ghi kịch bản, nhận tọa độ theo tỉ lệ màn hình
  rec(a, id, [x, y, w, h]) { this.tap?.touch(a, id, +(x / w).toFixed(4), +(y / h).toFixed(4)); }
  press(code, meta = 0) {
    const name = !meta && { 4: 'back', 3: 'home', 187: 'apps', 66: 'enter', 67: 'del', 26: 'power', 24: 'volup', 25: 'voldown' }[code]; if (name) this.tap?.push({ t: 'key', key: name }); this.send(P.key(0, code, meta)); this.send(P.key(1, code, meta)); }
  type(s) { if (!s) return; this.tap?.type(s); /^[\x20-\x7e]+$/.test(s) && s.length <= 300 ? this.send(P.text(s)) : this.paste(s); }
  paste(s) { this.send(P.clipboard(s.slice(0, 60000), true)); }
  simple(t) { this.send(P.simple(t)); }

  at_(e) {
    if (e.currentTarget === this.low) { // tọa độ trong phần tử đã nghiêng, trình duyệt tự tính ngược phép nghiêng
      const l = this.low, side = this.w > this.h, k = (v, n) => Math.max(0, Math.min(1, v / n)), x = k(e.offsetX, l.clientWidth), y = k(e.offsetY, l.clientHeight), g = (v, n) => Math.min(n - 1, Math.round(v * n));
      return [g(side ? 0.5 + x / 2 : x, this.w), g(side ? y : 0.5 + y / 2, this.h), this.w, this.h];
    }
    const r = this.cv.getBoundingClientRect(), f = (v, n) => Math.max(0, Math.min(n - 1, Math.round(v * n)));
    return [f((e.clientX - r.left) / r.width, this.w), f((e.clientY - r.top) / r.height, this.h), this.w, this.h];
  }
  bindPointer(cv = this.cv) {
    const o = { signal: this.ac.signal }, moved = new Map(); let mt = null;
    // Màn hình 120 Hz báo di chuyển rất dày: gửi điểm mới nhất mỗi 16 ms là đủ.
    const flush = (id) => { const p = moved.get(id); moved.delete(id); if (p && this.ids.has(id)) this.send(P.touch(2, this.ids.get(id), ...p)); };
    const pump = () => { mt = null; if (!moved.size) return; for (const id of [...moved.keys()]) flush(id); mt = setTimeout(pump, 16); };
    cv.addEventListener('pointerdown', (e) => {
      if (!this.w) return; e.preventDefault();
      if (e.pointerType === 'mouse') this.input.focus({ preventScroll: true });
      if (e.button === 2) return this.press(P.KEY.BACK);
      if (e.button !== 0) return;
      let n = 0; const used = new Set(this.ids.values()); while (used.has(n)) n++;
      if (n > 9) return;
      this.ids.set(e.pointerId, n); cv.setPointerCapture(e.pointerId); this.send(P.touch(0, n, ...this.at_(e))); this.rec(0, n, this.at_(e));
    }, o);
    cv.addEventListener('pointermove', (e) => { if (!this.ids.has(e.pointerId)) return; moved.set(e.pointerId, this.at_(e)); if (!mt) pump(); }, o);
    const up = (a) => (e) => { if (this.ids.has(e.pointerId)) { flush(e.pointerId); this.send(P.touch(a, this.ids.get(e.pointerId), ...this.at_(e))); this.rec(a, this.ids.get(e.pointerId), this.at_(e)); this.ids.delete(e.pointerId); } };
    cv.addEventListener('pointerup', up(1), o); cv.addEventListener('pointercancel', up(3), o);
    cv.addEventListener('contextmenu', (e) => e.preventDefault(), o);
    cv.addEventListener('wheel', (e) => { e.preventDefault(); if (this.w) this.send(P.scroll(...this.at_(e), -e.deltaX / 100, -e.deltaY / 100)); }, { ...o, passive: false });
  }
  // Ô nhập ẩn nhận chữ để bộ gõ tiếng Việt hoạt động. Luôn giữ một dấu cách làm mốc để bắt phím xóa trên điện thoại.
  bindKeyboard() {
    const o = { signal: this.ac.signal }, el = this.input, K = P.KEY, M = ' ';
    const map = { Enter: K.ENTER, Backspace: K.DEL, Delete: K.FWD_DEL, Tab: K.TAB, Escape: K.BACK, ArrowUp: K.UP, ArrowDown: K.DOWN, ArrowLeft: K.LEFT, ArrowRight: K.RIGHT, Home: K.MOVE_HOME, End: K.MOVE_END, PageUp: K.PAGE_UP, PageDown: K.PAGE_DOWN };
    const reset = () => { el.value = M; el.setSelectionRange(1, 1); };
    reset(); el.addEventListener('focus', reset, o);
    el.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const c = e.key.toLowerCase();
        if ('acxz'.includes(c) && c.length === 1) { e.preventDefault(); this.press(29 + c.charCodeAt(0) - 97, P.META_CTRL); }
        return; // Ctrl+V đi qua sự kiện paste
      }
      if (map[e.key]) { e.preventDefault(); this.press(map[e.key], e.shiftKey ? P.META_SHIFT : 0); }
    }, o);
    el.addEventListener('paste', (e) => { e.preventDefault(); this.paste(e.clipboardData.getData('text/plain')); }, o);
    const flush = () => {
      const v = el.value;
      if (v === '') this.press(K.DEL);
      else { const parts = (v.startsWith(M) ? v.slice(1) : v).split('\n'); parts.forEach((s, i) => { if (i) this.press(K.ENTER); this.type(s); }); }
      reset();
    };
    el.addEventListener('input', (e) => { if (!e.isComposing) flush(); }, o);
    el.addEventListener('compositionend', () => setTimeout(flush), o);
  }
}
