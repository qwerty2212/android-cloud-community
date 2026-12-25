// Bảng công cụ cạnh màn hình. ctx = {h, api, act, toast, inst(), refresh, player(), catalog, instances()}
const TABS = [['phone', 'Điện thoại'], ['screen', 'Màn hình'], ['gps', 'Vị trí'], ['finger', 'Vân tay'], ['auto', 'Tự động'], ['proxy', 'Proxy'], ['clean', 'Dọn rác']];
const time = (t) => new Date(t).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const DAYS = [[1, 'T2'], [2, 'T3'], [3, 'T4'], [4, 'T5'], [5, 'T6'], [6, 'T7'], [0, 'CN']];
const KEYS = { back: 'Quay lại', home: 'Màn hình chính', apps: 'Ứng dụng gần đây', enter: 'Enter', del: 'Xóa ký tự', power: 'Phím nguồn', volup: 'Tăng âm lượng', voldown: 'Giảm âm lượng', wake: 'Bật màn hình', sleep: 'Tắt màn hình' };
const pct = (v) => Math.round(v * 100) + '%';
const say = { tap: (s) => `${s.ms ? 'Giữ' : 'Chạm'} tại ${pct(s.x)}, ${pct(s.y)}`, swipe: (s) => `Vuốt ${pct(s.x)}, ${pct(s.y)} đến ${pct(s.x2)}, ${pct(s.y2)}`, text: (s) => `Gõ "${s.text}"`, key: (s) => 'Phím ' + KEYS[s.key], app: (s) => 'Mở ' + s.pkg, url: (s) => 'Mở ' + s.url, wait: (s) => `Chờ ${String(s.sec).replace('.', ',')} giây` };

export function parsePoint(t) {
  const m = String(t).match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || String(t).match(/^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!m || Math.abs(m[1]) > 90 || Math.abs(m[2]) > 180) return null; return { lat: +m[1], lon: +m[2] };
}
// Ghi thao tác chạm thành các bước, kèm khoảng chờ giữa hai thao tác.
export class Recorder {
  constructor(onStep, now = () => performance.now()) { this.on = onStep; this.now = now; this.last = now(); this.ptr = null; this.typed = ''; }
  gap() { const g = (this.now() - this.last) / 1000; if (g >= 0.4) this.on({ t: 'wait', sec: Math.min(3600, Math.round(g * 10) / 10) }); }
  push(s) { this.flush(); this.gap(); this.on(s); this.last = this.now(); }
  touch(a, id, x, y) {
    if (a === 0) { this.flush(); if (!this.ptr) { this.gap(); this.ptr = { id, x, y, t: this.now() }; } return; }
    const p = this.ptr; if (!p || p.id !== id || a === 2) return; this.ptr = null; if (a === 3) return;
    const ms = Math.round(this.now() - p.t), far = Math.hypot(x - p.x, y - p.y) > 0.03;
    this.on(far ? { t: 'swipe', x: p.x, y: p.y, x2: x, y2: y, ms: Math.min(10000, Math.max(100, ms)) } : { t: 'tap', x: p.x, y: p.y, ms: ms > 450 ? Math.min(10000, ms) : 0 }); this.last = this.now();
  }
  type(s) { if (!this.typed) this.gap(); this.typed += s; this.last = this.now(); }
  flush() { if (this.typed) { const t = this.typed; this.typed = ''; this.on({ t: 'text', text: t.slice(0, 500) }); } }
}

export class Tools {
  constructor(ctx) {
    this.c = ctx; const { h } = ctx; this.tab = localStorage.ac_tab || 'phone'; this.body = h('div', { class: 'tbody' });
    this.nav = h('div', { class: 'tabs', role: 'tablist' }, ...TABS.map(([k, n]) => h('button', { type: 'button', role: 'tab', 'data-k': k, onclick: () => this.show(k) }, n)));
    this.el = h('aside', { class: 'tools', 'aria-label': 'Công cụ', hidden: true }, h('header', {}, h('h2', {}, 'Công cụ'), h('button', { type: 'button', class: 'quiet', onclick: () => this.toggle(false) }, 'Đóng')), this.nav, this.body);
  }
  toggle(on = this.el.hidden, tab) { this.el.hidden = !on; this.stopPoll(); if (on) this.show(tab || this.tab); else this.endRecord(); }
  close() { this.stopPoll(); this.endRecord(); }
  stopPoll() { clearInterval(this.poll); }
  url(p) { return `/instances/${this.c.inst().id}${p}`; }
  post(p, b) { return this.c.api(this.url(p), 'POST', b || {}); }
  show(k) {
    if (k !== 'auto') this.endRecord(); this.stopPoll(); this.tab = localStorage.ac_tab = k; this.seq = (this.seq || 0) + 1;
    for (const b of this.nav.children) b.setAttribute('aria-selected', b.dataset.k === k);
    this.body.replaceChildren(); this[k]();
  }
  btn(t, f, cls = '') { const { h, act } = this.c, b = h('button', { type: 'button', class: cls, onclick: async () => { b.disabled = true; await act(f)(); b.disabled = false; } }, t); return b; }
  field(l, ...x) { return this.c.h('label', { class: 'f' }, l, ...x); }
  sec(t, ...x) { return this.c.h('section', {}, this.c.h('h3', {}, t), ...x); }

  phone() {
    const { h, act, toast, api } = this.c, seq = this.seq, i = this.c.inst(), tel = (v, ph) => h('input', { type: 'text', inputMode: 'tel', maxLength: 20, value: v || '', placeholder: ph });
    const mine = tel(i.phone, 'Ví dụ 0912345678'), who = tel(localStorage.ac_from || '', 'Ví dụ 0987654321'), text = h('textarea', { rows: 3, maxLength: 500 }), stat = h('p', { class: 'small dim', role: 'status' }, 'Đang đọc trạng thái...');
    who.onchange = () => { localStorage.ac_from = who.value; };
    const calls = h('div', { class: 'log' }), sms = h('div', { class: 'log' }), S = { idle: 'Không có cuộc gọi', ringing: 'Có cuộc gọi đến, đang đổ chuông', active: 'Đang trong cuộc gọi' };
    const load = async () => {
      let d; try { d = await api(this.url('/phone')); } catch { return; } if (seq !== this.seq) return;
      stat.textContent = d.locked ? 'Máy chưa được mở khóa từ lúc bật. Mở khóa một lần để xem tin nhắn và gọi đi.' : S[d.state]; ans.disabled = d.state !== 'ringing'; end.disabled = d.state === 'idle'; inc.disabled = d.state !== 'idle'; out.disabled = d.locked || d.state !== 'idle';
      const K = { in: 'Gọi đến', out: 'Gọi đi', missed: 'Nhỡ', rejected: 'Từ chối' };
      calls.replaceChildren(...(d.calls.length ? d.calls.slice(0, 15).map((c) => h('p', {}, h('b', {}, c.number || 'Ẩn số'), h('span', { class: 'dim small' }, `${K[c.kind]}, ${c.seconds} giây, ${time(c.date)}`))) : [h('p', { class: 'dim small' }, 'Chưa có cuộc gọi.')]));
      sms.replaceChildren(...(d.sms.length ? d.sms.slice(0, 40).map((m) => h('p', { class: m.out ? 'out' : '' }, h('b', {}, (m.out ? 'Gửi tới ' : 'Từ ') + m.address), h('span', {}, m.body), h('span', { class: 'dim small' }, time(m.date) + (m.failed ? ', gửi lỗi' : '')))) : [h('p', { class: 'dim small' }, 'Chưa có tin nhắn.')]));
    };
    const call = (action) => async () => { await this.post('/call', { action, number: who.value }); setTimeout(load, 700); };
    const inc = this.btn('Gọi đến máy', call('incoming')), out = this.btn('Gọi đi', call('dial')), ans = this.btn('Nghe', call('answer'), 'pri'), end = this.btn('Kết thúc', call('hangup'), 'danger');
    this.body.append(
      this.sec('Số của tôi', h('div', { class: 'inline' }, mine, this.btn('Lưu', async () => { const r = await api(this.url(''), 'PATCH', { phone: mine.value }); mine.value = r.phone; toast(r.phone ? 'Đã lưu số. Android có thể cần bật lại máy mới hiện số mới.' : 'Đã bỏ số riêng'); }))),
      this.sec('Cuộc gọi và tin nhắn', h('p', { class: 'dim small' }, 'Giả lập trong máy ảo này, không gọi hay nhắn ra mạng di động thật.'), this.field('Số bên kia', who), stat, h('div', { class: 'grid2' }, inc, out, ans, end),
        this.field('Nội dung tin nhắn', text), h('div', { class: 'grid2' }, this.btn('Nhận tin này', async () => { await this.post('/sms', { number: who.value, text: text.value }); text.value = ''; setTimeout(load, 1500); }), this.btn('Soạn để gửi đi', async () => { await this.post('/sms', { outgoing: true, number: who.value, text: text.value }); toast('Đã mở ứng dụng nhắn tin, bấm gửi trên máy ảo'); }))),
      this.sec('Tin nhắn trong máy', sms), this.sec('Nhật ký cuộc gọi', calls));
    load(); this.poll = setInterval(load, 4000);
  }

  screen() {
    const { h, api, toast } = this.c, seq = this.seq, info = h('p', { class: 'small dim' }, 'Đang đọc...'), n = (min, max) => h('input', { type: 'number', min, max, required: true }), w = n(320, 2560), t = n(320, 3200), d = n(120, 640);
    const fill = (s) => { if (seq !== this.seq) return; w.value = s.w; t.value = s.h; d.value = s.dpi; info.textContent = `Hiện tại ${s.w} x ${s.h}, mật độ ${s.dpi}${s.custom ? ' (đã đổi)' : ''}`; for (const b of rot.children) b.setAttribute('aria-pressed', b.dataset.m === s.rotation); };
    const rot = h('div', { class: 'grid3' }, ...[['portrait', 'Dọc'], ['landscape', 'Ngang'], ['auto', 'Tự động']].map(([m, l]) => { const b = this.btn(l, async () => { await this.post('/rotate', { mode: m }); setTimeout(async () => fill(await api(this.url('/screen'))), 500); }); b.dataset.m = m; return b; }));
    const like = h('select', { onchange: () => { const x = this.c.catalog.devices.find((y) => y.id === like.value); if (!x) return; const k = this.c.inst().light && x.w > 720 ? 2 / 3 : 1; w.value = Math.round(x.w * k / 8) * 8; t.value = Math.round(x.h * k / 8) * 8; d.value = Math.round(x.dpi * k); } }, h('option', { value: '' }, 'Chọn dòng máy'), ...this.c.catalog.devices.map((x) => h('option', { value: x.id }, x.full)));
    const set = (b) => async () => { fill(await this.post('/screen', b())); toast('Đã đổi kích thước màn hình'); };
    if (this.c.inst().kind === 'flip') this.body.append(this.sec('Gập máy', h('div', { class: 'grid3' }, ...[['closed', 'Gập lại'], ['half', 'Mở nửa'], ['open', 'Mở phẳng']].map(([p, l]) => { const b = this.btn(l, async () => { await this.post('/fold', { posture: p }); await this.c.refresh(); mark(p); setTimeout(async () => fill(await api(this.url('/screen'))), 500); }); b.dataset.p = p; return b; })), h('p', { class: 'dim small' }, 'Gập lại sẽ chuyển sang màn hình ngoài. Mở nửa giúp ứng dụng có hỗ trợ tự chia đôi màn hình.')));
    const mark = (p) => this.body.querySelectorAll('[data-p]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.p === p)); mark(this.c.inst().fold || 'open');
    const anim = h('input', { type: 'checkbox', disabled: true, onchange: this.c.act(async () => { await this.post('/animations', { on: !anim.checked }); toast(anim.checked ? 'Đã tắt hiệu ứng' : 'Đã bật hiệu ứng'); }) });
    this.c.act(async () => { const r = await api(this.url('/animations')); anim.checked = !r.on; anim.disabled = false; })();
    this.body.append(this.sec('Độ mượt', h('label', { class: 'c' }, anim, h('span', {}, 'Tắt hiệu ứng chuyển động trong máy')), h('p', { class: 'dim small' }, 'Nên bật mục này khi xem qua 4G hoặc trên điện thoại.')));
    this.body.append(this.sec('Xoay màn hình', rot, h('p', { class: 'dim small' }, 'Chọn Ngang sẽ ép mọi ứng dụng xoay ngang. Vài ứng dụng chỉ thiết kế cho chiều dọc có thể hiển thị xấu.')),
      this.sec('Kích thước màn hình', info, this.field('Lấy theo dòng máy', like), h('div', { class: 'grid3' }, this.field('Rộng', w), this.field('Cao', t), this.field('Mật độ', d)),
        h('div', { class: 'grid2' }, this.btn('Áp dụng', set(() => ({ w: +w.value, h: +t.value, dpi: +d.value })), 'pri'), this.btn('Về mặc định', set(() => ({ reset: true }))))));
    this.c.act(async () => fill(await api(this.url('/screen'))))();
  }

  gps() {
    const { h, api, toast, refresh } = this.c, i = this.c.inst(), one = h('input', { placeholder: '21.0285, 105.8542', value: i.location ? `${+i.location.lat.toFixed(6)}, ${+i.location.lon.toFixed(6)}` : '' }), list = h('textarea', { rows: 5, placeholder: '21.0285, 105.8542\n21.0368, 105.8346' }), kmh = h('input', { type: 'number', min: 1, max: 300, value: 30 }), loop = h('input', { type: 'checkbox' }), st = h('p', { class: 'small dim', role: 'status' });
    const speed = h('select', { onchange: () => { kmh.value = speed.value; } }, ...[[5, 'Đi bộ'], [15, 'Xe đạp'], [30, 'Xe máy'], [60, 'Ô tô']].map(([v, l]) => h('option', { value: v, selected: v === 30 }, l)));
    const quick = [['Hà Nội', '21.0285, 105.8542'], ['Đà Nẵng', '16.0544, 108.2022'], ['TP.HCM', '10.7769, 106.7009'], ['Tokyo', '35.6812, 139.7671'], ['Singapore', '1.2839, 103.8515'], ['New York', '40.7580, -73.9855']];
    const pt = (t) => { const p = parsePoint(t); if (!p) throw new Error('Không đọc được tọa độ: ' + (t || '(trống)').slice(0, 60)); return p; };
    const go = async () => { await this.post('/location', pt(one.value)); toast('Đã đổi vị trí'); await refresh(); };
    this.body.append(this.sec('Đặt vị trí', this.field('Tọa độ hoặc liên kết Google Maps đầy đủ', one), h('div', { class: 'chips' }, ...quick.map(([n, v]) => this.btn(n, async () => { one.value = v; await go(); }))), this.btn('Đặt vị trí', go, 'pri')),
      this.sec('Di chuyển theo lộ trình', this.field('Mỗi dòng một tọa độ', list), h('div', { class: 'grid2' }, this.field('Kiểu đi', speed), this.field('Tốc độ (km/h)', kmh)), h('label', { class: 'c' }, loop, h('span', {}, 'Lặp lại vòng tròn')), st,
        h('div', { class: 'grid2' }, this.btn('Bắt đầu đi', async () => { await this.post('/route', { points: list.value.split('\n').filter((x) => x.trim()).map(pt), kmh: +kmh.value, loop: loop.checked }); await refresh(); tick(); }, 'pri'), this.btn('Dừng', async () => { await api(this.url('/route'), 'DELETE'); await refresh(); tick(); }))),
      h('p', { class: 'dim small' }, 'Ứng dụng có thể so vị trí này với địa chỉ IP. Muốn khớp, hãy đặt thêm proxy cùng khu vực.'));
    const tick = () => { const r = this.c.inst()?.route; st.textContent = r ? `Đang đi ${r.kmh} km/h${r.pos ? `, tại ${r.pos.lat.toFixed(5)}, ${r.pos.lon.toFixed(5)}` : ''}` : 'Đang đứng yên'; };
    tick(); this.poll = setInterval(tick, 1500);
  }

  finger() {
    const { h, api, toast } = this.c, seq = this.seq, n = h('p', { role: 'status', class: 'small dim' }, 'Đang đọc...'), more = h('div', { class: 'stack' }); let st = null;
    const ok = this.btn('Chạm đúng ngón', async () => { await this.post('/finger', { action: 'ok' }); }, 'pri'), wrong = this.btn('Chạm sai ngón', async () => { await this.post('/finger', { action: 'wrong' }); });
    const read = async () => { const r = await api(this.url('/finger')); if (seq === this.seq) draw(r); };
    const pin = (label) => { const x = h('input', { type: 'password', inputMode: 'numeric', pattern: '[0-9]{4,16}', minLength: 4, maxLength: 16, autocomplete: 'off', required: true }); return { x, el: this.field(label, x) }; };
    const send = (p, path, busy, done) => async (e) => { e.preventDefault(); const b = e.submitter, t = b.textContent; b.disabled = true; b.textContent = busy; await this.c.act(async () => { const r = await this.post(path, p ? { pin: p.x.value } : {}); if (done) toast(done); if (r.count !== undefined && seq === this.seq) draw(r); else await read(); })(); b.disabled = false; b.textContent = t; };
    const draw = (r) => {
      st = r; n.textContent = r.count ? `Máy đã có ${r.count} vân tay.` : 'Máy chưa có vân tay nào.'; ok.disabled = wrong.disabled = !r.count;
      const a = r.saved ? null : pin(r.pin ? 'Mã PIN hiện tại của máy' : 'Đặt mã PIN cho máy (4 đến 16 chữ số)'), u = r.pin && !r.saved ? pin('Mã PIN của máy') : null;
      more.replaceChildren(...[!r.count && this.sec('Thêm vân tay', h('form', { class: 'stack', onsubmit: send(a, '/finger/add', 'Đang thêm, khoảng 30 giây...', 'Đã thêm vân tay') }, a && a.el, h('button', { class: 'pri' }, 'Thêm vân tay')),
        h('p', { class: 'dim small' }, 'Máy chủ tự đặt mã PIN, bấm đồng ý phần giới thiệu vân tay của Android rồi quét ngón tay. Đừng chạm vào máy trong lúc chờ.')),
      r.pin && this.sec('Mở khóa máy', h('form', { class: 'stack', onsubmit: send(u, '/finger/unlock', 'Đang mở khóa...', 'Đã mở khóa') }, u && u.el, h('button', {}, 'Mở khóa bằng mã PIN')), h('p', { class: 'dim small' }, 'Cũng có thể vuốt lên và bấm mã ngay trên màn hình của máy.'))].filter(Boolean));
    };
    this.body.append(this.sec('Chạm cảm biến vân tay', n, h('div', { class: 'grid2' }, ok, wrong), h('p', { class: 'dim small' }, 'Dùng khi màn hình khóa hoặc ứng dụng yêu cầu xác thực vân tay.')), more,
      h('p', { class: 'dim small' }, 'Mã PIN nhập ở đây được lưu trên máy chủ để mở khóa và để đặt lại vân tay. Bản Android có CH Play không cho giả lập khuôn mặt; hầu hết ứng dụng chấp nhận vân tay thay thế.'));
    ok.disabled = wrong.disabled = true; this.c.act(read)();
  }

  proxy() {
    const { h, api, toast, refresh } = this.c, i = this.c.inst(), v = h('input', { autocomplete: 'off', spellcheck: false, placeholder: 'socks5://ten:matkhau@1.2.3.4:1080' }), st = h('p', { class: 'small', role: 'status' });
    const draw = (x) => { st.textContent = x.proxy ? `Đang dùng ${x.proxy}.${x.proxyRestart ? ' Tắt rồi bật lại máy để áp dụng.' : ''}${x.proxyError ? ' Lỗi gần nhất: ' + x.proxyError : ''}` : 'Chưa dùng proxy. Máy ảo đi bằng IP của máy chủ.'; };
    const save = (p) => async () => { const r = await api(this.url(''), 'PATCH', { proxy: p() }); v.value = ''; draw(r); toast(r.proxyRestart ? 'Đã lưu. Bật lại máy để áp dụng.' : 'Đã áp dụng'); refresh(); };
    this.body.append(this.sec('Proxy của máy này', st, this.field('Địa chỉ proxy', v), h('p', { class: 'dim small' }, 'Nhận http, https, socks5 hoặc dạng ip:cổng:tên:mậtkhẩu.'),
      h('div', { class: 'grid2' }, this.btn('Kiểm tra IP', async () => { const r = await api('/proxy-test', 'POST', v.value.trim() ? { proxy: v.value } : { instance: i.id }); toast('Proxy chạy tốt, IP bên ngoài là ' + r.ip); }), this.btn('Lưu', async () => { if (!v.value.trim()) throw new Error('Chưa nhập proxy'); await save(() => v.value)(); }, 'pri')), this.btn('Bỏ proxy', save(() => ''))),
      h('p', { class: 'dim small' }, 'Mọi kết nối TCP đi qua proxy; proxy hỏng thì mất mạng chứ không lộ IP. Kết nối UDP, như gọi video hoặc một phần tra cứu tên miền, vẫn đi bằng IP của máy chủ.'));
    draw(i); this.poll = setInterval(() => { const x = this.c.inst(); if (x) draw(x); }, 3000);
  }

  clean() {
    const { h, api, toast } = this.c, seq = this.seq, gb = (n) => (n / 1e9).toFixed(1).replace('.', ',') + ' GB', mb = (n) => (n >= 1e9 ? gb(n) : Math.round(n / 1e6) + ' MB'), st = h('p', { class: 'small', role: 'status' }, 'Đang đọc...');
    const draw = (x) => { if (seq === this.seq) st.textContent = `Bộ nhớ còn trống ${gb(x.free)} / ${gb(x.total)}. RAM còn trống ${gb(x.ramFree)} / ${gb(x.ramTotal)}.`; };
    const cache = h('input', { type: 'checkbox', checked: true }), ram = h('input', { type: 'checkbox', checked: true });
    this.body.append(this.sec('Dọn rác trong máy này', st, h('label', { class: 'c' }, cache, h('span', {}, 'Xóa cache ứng dụng')), h('label', { class: 'c' }, ram, h('span', {}, 'Đóng ứng dụng chạy nền để giải phóng RAM')),
      this.btn('Dọn ngay', async () => { st.textContent = 'Đang dọn...'; const r = await this.post('/clean', { cache: cache.checked, ram: ram.checked }); draw(r.now); toast(`Đã giải phóng ${mb(r.disk)} bộ nhớ và ${mb(r.ram)} RAM`); }, 'pri'),
      h('p', { class: 'dim small' }, 'Không đụng tới ảnh, tin nhắn, tài khoản hay dữ liệu ứng dụng. Chỗ trống dành cho máy này dùng tiếp, dung lượng máy chiếm trên máy chủ không giảm.')));
    this.c.act(async () => draw(await api(this.url('/clean'))))();
  }

  /* ---------- tự động hóa ---------- */
  endRecord() { const p = this.c.player(); if (this.rec) { this.rec.flush(); this.rec = null; } if (p) p.tap = null; }
  auto() {
    const { h, api, act, toast, refresh } = this.c, seq = this.seq, list = h('div', { class: 'log' }), st = h('p', { class: 'small', role: 'status' });
    const tick = () => { const r = this.c.inst()?.macro; st.textContent = r ? `Đang chạy "${r.name}": bước ${r.step}/${r.total}, lượt ${r.round}/${r.repeat}` : ''; stop.style.display = r ? '' : 'none'; };
    const stop = this.btn('Dừng chạy', async () => { await this.post('/macro-stop'); setTimeout(refresh, 500); }, 'danger');
    const load = async () => {
      const d = await api('/macros'); if (seq !== this.seq) return; this.tz = d.timezone;
      list.replaceChildren(...(d.macros.length ? d.macros.map((m) => h('div', { class: 'macro' }, h('b', {}, m.name), h('span', { class: 'dim small' }, `${m.steps.length} bước${m.repeat > 1 ? `, lặp ${m.repeat} lần` : ''}${m.schedule ? `, hẹn ${m.schedule.time}` : ''}`), m.last && h('span', { class: 'small ' + (m.last.ok ? 'dim' : 'err') }, `${time(m.last.at)}: ${m.last.message}`),
        h('div', { class: 'inline' }, this.btn('Chạy', async () => { await api(`/macros/${m.id}/run`, 'POST', { instance: this.c.inst().id }); await refresh(); tick(); }, 'pri'), this.btn('Sửa', () => this.edit(m))))) : [h('p', { class: 'dim small' }, 'Chưa có kịch bản. Bấm Ghi thao tác rồi dùng máy như bình thường.')]));
    };
    this.body.append(st, stop, h('div', { class: 'grid2' }, this.btn('Ghi thao tác', () => this.edit(null, true), 'pri'), this.btn('Tạo thủ công', () => this.edit(null))), this.sec('Kịch bản đã lưu', list));
    tick(); act(load)(); let was = !!this.c.inst()?.macro; this.poll = setInterval(() => { tick(); const now = !!this.c.inst()?.macro; if (was && !now) act(load)(); was = now; }, 1500);
  }
  edit(m, record) {
    const { h, api, toast } = this.c; this.stopPoll(); this.seq++; const steps = m ? structuredClone(m.steps) : [], s0 = m?.schedule;
    const name = h('input', { maxLength: 60, value: m?.name || 'Kịch bản mới' }), repeat = h('input', { type: 'number', min: 1, max: 1000, value: m?.repeat || 1 }), ol = h('ol', { class: 'steps' });
    const draw = () => { ol.replaceChildren(...steps.map((s, n) => h('li', {}, h('span', {}, say[s.t](s)), h('button', { type: 'button', class: 'quiet', 'aria-label': `Đưa bước ${n + 1} lên trước`, disabled: !n, onclick: () => { steps.splice(n - 1, 0, ...steps.splice(n, 1)); draw(); } }, 'Lên'), h('button', { type: 'button', class: 'quiet', 'aria-label': `Xóa bước ${n + 1}`, onclick: () => { steps.splice(n, 1); draw(); } }, 'Xóa')))); };
    const rec = this.btn('Ghi thao tác', () => {
      if (this.rec) { this.endRecord(); rec.textContent = 'Ghi tiếp'; rec.classList.remove('live'); return; }
      const p = this.c.player(); if (!p) throw new Error('Màn hình chưa kết nối');
      this.rec = new Recorder((s) => { if (steps.length < 300) steps.push(s); draw(); ol.lastElementChild?.scrollIntoView({ block: 'nearest' }); }); p.tap = this.rec; rec.textContent = 'Dừng ghi'; rec.classList.add('live');
    });
    const kind = h('select', {}, ...[['wait', 'Chờ (giây)'], ['app', 'Mở ứng dụng'], ['url', 'Mở trang web'], ['text', 'Gõ chữ'], ['key', 'Bấm phím']].map(([v, l]) => h('option', { value: v }, l))), slot = h('div', { style: 'flex:1;min-width:0' });
    const inp = () => { const k = kind.value; slot.replaceChildren(k === 'key' ? h('select', { 'aria-label': 'Phím' }, ...Object.entries(KEYS).map(([v, l]) => h('option', { value: v }, l))) : h('input', { 'aria-label': 'Giá trị', type: k === 'wait' ? 'number' : 'text', step: 'any', value: k === 'wait' ? 2 : '', placeholder: { app: 'com.android.chrome', url: 'https://', text: 'Nội dung' }[k] || '' })); }; kind.onchange = inp; inp();
    const add = this.btn('Thêm', () => { const k = kind.value, v = slot.firstChild.value.trim(); if (!v) throw new Error('Chưa nhập giá trị'); steps.push(k === 'wait' ? { t: k, sec: +v } : { t: k, [{ app: 'pkg', url: 'url', text: 'text', key: 'key' }[k]]: v }); draw(); });
    const on = h('input', { type: 'checkbox', checked: !!s0 }), at = h('input', { type: 'time', value: s0?.time || '08:00' }), days = DAYS.map(([v, l]) => h('label', { class: 'day' }, h('input', { type: 'checkbox', value: v, checked: s0 ? s0.days.includes(v) : true }), l)), off = h('input', { type: 'checkbox', checked: s0 ? s0.startIfOff : true });
    const where = h('select', {}, ...this.c.instances().map((x) => h('option', { value: x.id, selected: x.id === (s0?.instance || this.c.inst().id) }, x.name))), box = h('div', { class: 'stack' }, h('div', { class: 'grid2' }, this.field('Giờ', at), this.field('Chạy trên máy', where)), h('div', { class: 'chips' }, ...days), h('label', { class: 'c' }, off, h('span', {}, 'Tự bật máy nếu đang tắt, xong thì tắt lại'))); const sync = () => { box.style.display = on.checked ? '' : 'none'; }; on.onchange = sync; sync();
    const save = async () => {
      if (this.rec) { this.endRecord(); }
      const b = { name: name.value, repeat: +repeat.value, steps, schedule: on.checked ? { time: at.value, days: days.map((d) => d.firstChild).filter((c) => c.checked).map((c) => +c.value), instance: where.value, startIfOff: off.checked } : null };
      await (m ? api('/macros/' + m.id, 'PATCH', b) : api('/macros', 'POST', b)); toast('Đã lưu kịch bản'); this.show('auto');
    };
    const del = m && this.btn('Xóa kịch bản', async () => { if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'Bấm lần nữa để xóa'; return; } await api('/macros/' + m.id, 'DELETE'); this.show('auto'); }, 'danger');
    this.body.replaceChildren(h('div', { class: 'grid2' }, this.field('Tên', name), this.field('Số lần lặp', repeat)), this.sec('Các bước', rec, h('p', { class: 'dim small' }, 'Khi đang ghi, thao tác trên màn hình máy ảo sẽ được thêm vào đây. Đừng ghi mật khẩu.'), ol, h('div', { class: 'inline' }, kind, slot, add)), this.sec('Hẹn giờ', h('label', { class: 'c' }, on, h('span', {}, `Chạy hằng tuần theo giờ ${this.tz || 'máy chủ'}`)), box), h('div', { class: 'acts' }, ...[del, this.btn('Hủy', () => this.show('auto')), this.btn('Lưu', save, 'pri')].filter(Boolean)));
    draw(); if (record) rec.click();
  }
}
