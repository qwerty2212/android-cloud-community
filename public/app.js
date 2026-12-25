import { Player, QUALITY } from './player.js';
import { KEY } from './protocol.js';
import { Tools } from './tools.js';
import { $, h, svg, ib, toast, onLost, api, act, link, gb, modal, cancel, when } from './common.js';

/* ---------- đăng nhập ---------- */
let poll, S = null, sel = null, player = null, ui = null, tools = null, catalog = null, toolsOpen = false;
const SOLO = new URLSearchParams(location.search).get('may'); // tab riêng cho một máy, không có danh sách
onLost(() => boot());
async function boot() {
  clearInterval(poll); closePlayer(); sel = null; ui = null;
  let s; try { s = await api('/session'); } catch (e) { $('#app').replaceChildren(h('div', { class: 'gate' }, h('p', {}, 'Không kết nối được máy chủ.'))); setTimeout(boot, 3000); return; }
  if (s.ok && new URLSearchParams(location.search).has('quan-tri')) { location.replace('/admin'); return; }
  if (s.ok) return shell();
  const msg = h('p', { class: 'err small', role: 'alert' });
  const f = h('form', { onsubmit: async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(f)), b = $('button', f); b.disabled = true;
    try { await api(s.setup ? '/setup' : '/login', 'POST', d); boot(); } catch (x) { msg.textContent = x.message; b.disabled = false; }
  } }, h('h1', {}, 'Android Cloud'),
  s.setup && h('label', { class: 'f' }, 'Mã thiết lập (in ở nhật ký máy chủ)', h('input', { name: 'code', required: true, autocomplete: 'off' })),
  h('label', { class: 'f' }, s.setup ? 'Đặt mật khẩu (ít nhất 12 ký tự)' : 'Mật khẩu', h('input', { name: 'password', type: 'password', required: true, minLength: s.setup ? 12 : 1, autocomplete: s.setup ? 'new-password' : 'current-password' })),
  msg, h('button', { class: 'pri' }, s.setup ? 'Đặt mật khẩu' : 'Đăng nhập'));
  $('#app').replaceChildren(h('div', { class: 'gate' }, f));
}

/* ---------- khung chính ---------- */
const STATE = { stopped: 'Đang tắt', starting: 'Đang khởi động', running: 'Đang chạy', stopping: 'Đang tắt máy', error: 'Gặp lỗi' };
async function shell() {
  ui = { list: h('div', { class: 'list' }), foot: h('footer', { class: 'small' }), stage: h('main', { class: 'stage' }) };
  ui.root = h('div', { class: 'shell' }, h('aside', { class: 'side' },
    h('header', {}, h('h1', {}, 'Máy của tôi'), h('button', { type: 'button', class: 'pri', onclick: act(createDialog) }, 'Tạo máy')), ui.list, ui.foot), ui.stage);
  ui.root.classList.toggle('solo', !!SOLO); $('#app').replaceChildren(ui.root);
  catalog = await api('/catalog'); await refresh(); if (SOLO) { sel = SOLO; const i = S.instances.find((x) => x.id === SOLO); document.title = i ? i.name : 'Android Cloud'; } stage(); poll = setInterval(refresh, 2500);
}
async function refresh() {
  let n; try { n = await api('/state'); } catch { return; }
  const old = S && sel && S.instances.find((i) => i.id === sel); S = n; if (!ui) return;
  drawList(); if (player) ui.fit?.(); drawBoot();
  const now = sel && S.instances.find((i) => i.id === sel);
  if (old?.state !== now?.state || old?.error !== now?.error || old?.name !== now?.name || old?.work !== now?.work || old?.workError !== now?.workError) stage();
}
// Bấm hai lần mới chạy, vì tắt kiểu này như rút nguồn.
const killBtn = (i, after) => h('button', { type: 'button', class: 'danger', title: 'Ngắt nguồn ngay, dữ liệu vừa thay đổi có thể mất', onclick: (e) => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Bấm lần nữa để ngắt nguồn'; return; } b.disabled = true; after?.(); mutate(i, '/kill'); } }, 'Tắt cưỡng bức');
function drawList() {
  const sig = JSON.stringify([S.instances, sel]);
  if (sig !== ui.sig) {
    ui.sig = sig;
    ui.list.replaceChildren(...S.instances.map((i) => h('div', { class: 'm' + (i.id === sel ? ' on' : '') },
      h('button', { class: 'open', type: 'button', onclick: () => select(i.id) }, h('i', { class: `shape ${i.kind} ${i.state}` }),
        h('div', { style: 'min-width:0' }, h('b', {}, i.name), h('span', { class: 'dim small' }, `${i.version}, ${i.deviceName}`), h('span', { class: 'dim small' }, (i.work || STATE[i.state]) + (i.boot ? ` ${i.boot.percent}%` : '')))),
      ib('more', 'Tùy chọn cho ' + i.name, () => manage(i)))));
  }
  const g = (n) => (n / 2 ** 30).toFixed(1).replace('.', ','), used = S.host.ramTotal - S.host.ramFree, j = S.job;
  ui.foot.replaceChildren(
    ...(S.accel && !S.accel.ok ? [h('p', { class: 'err' }, 'Máy chủ chưa bật ảo hóa nên máy ảo sẽ không chạy. ' + S.accel.message)] : []),
    ...(j?.state === 'running' ? [h('span', {}, `Đang tải ${j.name}: ${j.percent}%`), h('div', { class: 'bar' }, h('i', { style: `width:${j.percent}%` }))] : []),
    h('span', { class: 'dim' }, `RAM máy chủ: ${g(used)} / ${g(S.host.ramTotal)} GB. Tối đa ${S.host.maxRunning} máy cùng lúc.`),
    h('div', { class: 'links' }, link('Trang quản trị', () => { location.href = '/admin'; }), link('Đổi mật khẩu', passwordDialog), link('Đăng xuất', async () => { await api('/logout', 'POST'); boot(); })));
}
function select(id) { sel = id; ui.root.classList.toggle('viewing', !!id); drawList(); stage(); }
const mutate = (i, path, method = 'POST', body) => act(async () => { await api(`/instances/${i.id}${path}`, method, body); await refresh(); })();

function drawBoot() {
  const b = S.instances.find((x) => x.id === sel)?.boot, e = ui.boot; if (!b || !e?.isConnected) return;
  e.firstChild.textContent = `${b.step}: ${b.percent}%`; e.children[1].firstChild.style.width = b.percent + '%'; e.children[1].setAttribute('aria-valuenow', b.percent);
  e.lastChild.textContent = `Đã chạy ${b.seconds} giây${b.usual ? `, lần trước mất ${b.usual} giây` : '. Lần đầu có thể mất vài phút'}`;
}
function closePlayer() { tools?.close(); tools = null; player?.close(); player = null; }
function openTools(tab) { if (!tools) return; const same = !tools.el.hidden && !tab; tools.toggle(!same, tab); toolsOpen = !tools.el.hidden; }
function stage() {
  closePlayer(); const i = S.instances.find((x) => x.id === sel), st = ui.stage;
  if (!i) {
    if (SOLO) return st.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Không tìm thấy máy này'), h('a', { href: '/', style: 'color:var(--acc)' }, 'Về danh sách máy')));
    sel = null; ui.root.classList.toggle('viewing', !S.instances.length);
    return st.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, S.instances.length ? 'Chọn một máy để mở' : 'Chưa có máy nào'),
      h('p', { class: 'dim' }, S.instances.length ? 'Màn hình của máy sẽ hiện ở đây.' : 'Chọn dòng máy và phiên bản Android để tạo máy đầu tiên.'),
      !S.instances.length && h('button', { class: 'pri', onclick: act(createDialog) }, 'Tạo máy')));
  }
  const back = !SOLO && h('span', { class: 'only-m' }, ib('back', 'Về danh sách', () => select(null)));
  if (i.state !== 'running') {
    const wait = i.state === 'starting' || i.state === 'stopping';
    ui.boot = h('div', { class: 'boot' }, h('p', { role: 'status' }), h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Tiến trình khởi động', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i')), h('p', { class: 'dim small' }));
    st.replaceChildren(h('header', {}, ...[back].filter(Boolean)), h('div', { class: 'empty' }, h('i', { class: `shape ${i.kind} ${i.state}`, style: 'zoom:2' }), h('h2', {}, i.name), h('p', { class: 'dim' }, `${i.version}, ${i.deviceName}`),
      i.error && h('p', { class: 'err' }, i.error), i.work ? h('p', { role: 'status' }, i.work + '. Việc này có thể mất vài phút.') : i.workError && h('p', { class: 'err' }, i.workError), wait && (i.state === 'starting' ? ui.boot : h('p', {}, 'Đang tắt máy và lưu dữ liệu. Quá lâu thì có thể tắt cưỡng bức, nhưng dữ liệu vừa thay đổi có thể mất.')),
      h('div', { class: 'acts' }, ...[!wait && !i.work && h('button', { class: 'pri', onclick: () => mutate(i, '/start') }, 'Bật máy'), h('button', { onclick: () => act(infoDialog)(i) }, 'Thông tin máy')].filter(Boolean)), i.state === 'starting' && h('button', { onclick: () => mutate(i, '/stop') }, 'Hủy khởi động'), wait && killBtn(i)));
    return drawBoot();
  }
  view(i, back);
}

/* ---------- màn hình điều khiển ---------- */
function view(i, back) {
  const cv = h('canvas', { width: 9, height: 19 }), kb = h('textarea', { class: 'kb', autocapitalize: 'off', autocomplete: 'off', spellcheck: false, 'aria-label': 'Nhập chữ vào máy ảo' }), low = h('canvas', { class: 'low', hidden: true, width: 9, height: 9 }), over = h('div', { class: 'over' }), stat = h('span', { class: 'dim small stat' });
  const box = h('div', { class: 'view' }, cv, low, kb, over);
  tools = new Tools({ h, api, act, toast, refresh, catalog, inst: () => S.instances.find((x) => x.id === i.id), instances: () => S.instances, player: () => player });
  const mid = h('div', { class: 'mid' }, box, tools.el);
  let quality = localStorage.ac_quality; if (!QUALITY[quality]) quality = 'auto';
  let W = i.kind === 'tablet' ? 16 : 9, H = i.kind === 'tablet' ? 10 : 19.5;
  const fit = () => { const f = document.fullscreenElement === box, w = box.clientWidth - (f ? 0 : 16), t = box.clientHeight - (f ? 0 : 4), k = Math.min(w / W, t / H); cv.style.width = Math.floor(W * k) + 'px'; cv.style.height = Math.floor(H * k) + 'px';
    const half = S.instances.find((x) => x.id === i.id)?.fold === 'half', side = W > H, cw = cv.offsetWidth, ch = cv.offsetHeight; low.hidden = !half; cv.classList.toggle('bent', half); cv.classList.toggle('side', side); low.classList.toggle('side', side);
    if (half) Object.assign(low.style, { left: cv.offsetLeft + (side ? cw / 2 : 0) + 'px', top: cv.offsetTop + (side ? 0 : ch / 2) + 'px', width: (side ? cw / 2 : cw) + 'px', height: (side ? ch : ch / 2) + 'px' });
    if (player && !player.ac.signal.aborted && !!player.low !== half) player.setLow(half ? low : null); };
  ui.fit = fit;
  const ro = new ResizeObserver(fit); ro.observe(box);
  const show = (m, btn) => { over.hidden = false; over.style.display = ''; over.replaceChildren(h('p', {}, m), ...(btn ? [h('button', { class: 'pri', onclick: () => { player.retry = 0; player.open(i.id, quality); } }, btn)] : [])); };
  const snd = ib('mute', 'Bật âm thanh', () => { player.setMuted(!player.muted); snd.replaceChildren(svg(player.muted ? 'mute' : 'sound')); snd.title = player.muted ? 'Bật âm thanh' : 'Tắt âm thanh'; snd.setAttribute('aria-label', snd.title); });
  snd.disabled = true;
  const q = h('select', { 'aria-label': 'Chất lượng hình', onchange: () => { localStorage.ac_quality = quality = q.value; player.retry = 0; player.open(i.id, quality); } }, ...Object.entries(QUALITY).map(([k, v]) => h('option', { value: k, selected: k === quality }, v.label)));
  const press = (k) => () => player.press(k), pick = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { sendFiles(i, [...pick.files]); pick.value = ''; } });
  ui.stage.replaceChildren(
    h('header', {}, ...[back].filter(Boolean), h('div', { class: 't' }, h('h1', {}, i.name)), stat, q,
      ib('shot', 'Chụp màn hình', () => cv.toBlob((b) => { const a = h('a', { href: URL.createObjectURL(b), download: `android-${Date.now()}.png` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }), 'quiet wide'),
      ib('file', 'Cài APK hoặc gửi tệp', () => pick.click()), ib('tools', 'Công cụ', () => openTools()),
      !SOLO && ib('tab', 'Mở ở tab riêng', () => { window.open('/?may=' + i.id, 'may_' + i.id); }, 'quiet wide'),
      ib('full', 'Toàn màn hình riêng thiết bị (Esc để thoát)', act(async () => { await box.requestFullscreen(); kb.focus({ preventScroll: true }); }), 'quiet wide'),
      // Trên điện thoại giữ lại hàng phím bên dưới. iPhone không hỗ trợ thì ẩn nút.
      document.fullscreenEnabled && ib('full', 'Toàn màn hình', act(() => (document.fullscreenElement ? document.exitFullscreen() : ui.stage.requestFullscreen({ navigationUI: 'hide' }))), 'quiet narrow'), ib('more', 'Tùy chọn máy', () => manage(i)), pick),
    mid,
    h('nav', { class: 'nav', 'aria-label': 'Phím của máy' }, ib('back', 'Quay lại', press(KEY.BACK)), ib('home', 'Màn hình chính', press(KEY.HOME)), ib('apps', 'Ứng dụng gần đây', press(KEY.APPS)),
      ib('kb', 'Bàn phím', () => kb.focus()), ib('rotate', 'Xoay ngang hoặc dọc', act(() => api(`/instances/${i.id}/rotate`, 'POST', { mode: W > H ? 'portrait' : 'landscape' }))), ib('down', 'Giảm âm lượng', press(KEY.VOL_DOWN)), ib('up', 'Tăng âm lượng', press(KEY.VOL_UP)), snd, ib('power', 'Phím nguồn', press(KEY.POWER))));
  if (!window.VideoDecoder) return show(isSecureContext ? 'Trình duyệt này không hỗ trợ giải mã hình. Hãy dùng Chrome, Edge hoặc Safari bản mới.' : 'Cần mở trang bằng HTTPS (hoặc localhost) để xem được màn hình.');
  // Giữ màn hình điện thoại sáng khi đang xem.
  let lock = null, live = false, gone = false; const awake = async () => { if (!live || gone || lock || document.hidden || !navigator.wakeLock || !matchMedia('(pointer:coarse)').matches) return; try { const l = await navigator.wakeLock.request('screen'); if (gone) return l.release(); lock = l; l.onrelease = () => { lock = null; }; } catch { /* pin yếu hoặc trình duyệt từ chối */ } };
  document.addEventListener('visibilitychange', awake);
  player = new Player(cv, kb, {
    size: (w, t) => { W = w; H = t; fit(); },
    status: (s, why) => {
      live = s === 'live'; if (live) { over.style.display = 'none'; awake(); return; }
      if (s === 'connecting') show('Đang kết nối màn hình...');
      else if (s === 'retry') show('Mất kết nối, đang thử lại...');
      else if (s === 'taken') show(why || 'Máy này vừa được mở ở nơi khác.', 'Dùng ở đây');
      else if (s === 'off') { show('Máy đã tắt.'); refresh(); }
      else show(why || 'Không kết nối được màn hình.', 'Thử lại');
    },
    stats: ({ fps, rtt }) => { stat.textContent = rtt == null ? '' : `${rtt} ms, ${fps} hình/giây`; },
    audio: (on) => { snd.disabled = !on; if (!on) snd.title = 'Bản Android này không truyền được âm thanh'; },
    clip: (t) => navigator.clipboard?.writeText(t).then(() => toast('Đã sao chép từ máy ảo'), () => toast('Máy ảo vừa sao chép nội dung', ['Chép về máy này', () => navigator.clipboard.writeText(t).then(() => toast('Đã sao chép'), () => toast('Trình duyệt chặn quyền bảng tạm'))])),
  });
  player.bindPointer(low); const close = player.close.bind(player); player.close = () => { gone = true; lock?.release(); document.removeEventListener('visibilitychange', awake); ro.disconnect(); close(); };
  box.ondragover = (e) => e.preventDefault(); box.ondrop = (e) => { e.preventDefault(); sendFiles(i, [...e.dataTransfer.files]); };
  fit(); player.open(i.id, quality); if (toolsOpen && !matchMedia('(max-width:760px)').matches) tools.toggle(true);
}

const CHUNK = 16 << 20;
const sendFiles = act(async (i, files) => {
  if (!files.length) return; const ids = [], total = files.reduce((a, f) => a + f.size, 0); let done = 0;
  for (const f of files) {
    const { id } = await api('/uploads', 'POST', { name: f.name, size: f.size }); ids.push(id);
    for (let o = 0; o < f.size; o += CHUNK) {
      const part = f.slice(o, o + CHUNK), r = await fetch(`/api/uploads/${id}?offset=${o}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: part });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Tải lên bị gián đoạn');
      done += part.size; toast(`Đang tải lên: ${Math.round((done / total) * 100)}%`);
    }
  }
  toast('Đang chuyển vào máy...'); const r = await api(`/instances/${i.id}/files`, 'POST', { uploads: ids });
  toast(r.installed ? 'Đã cài ứng dụng' : 'Đã lưu vào thư mục Download');
});

/* ---------- hộp thoại ---------- */


const num = (vals, v, label) => h('select', {}, ...vals.map((n) => h('option', { value: n, selected: n === v }, label(n))));
const ramSelect = (v) => num([2048, 3072, 4096, 6144, 8192], v, (n) => n / 1024 + ' GB'), cpuSelect = (v) => num([1, 2, 4, 6, 8].filter((n) => n <= S.host.cpus), v, (n) => n + ' nhân');
async function infoDialog(i) {
  const x = await api(`/instances/${i.id}/info`), f = x.info;
  const table = (rows) => h('dl', { class: 'info' }, ...rows.filter((r) => r[1]).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, String(v))]));
  modal((d) => [h('h2', {}, x.name), h('p', { class: 'dim small' }, f ? (x.live ? 'Số liệu vừa đọc từ máy.' : `Máy đang tắt. Phần đọc từ Android lấy lúc ${when(f.at)}.`) : 'Máy chưa bật lần nào từ khi có mục này, nên phần đọc từ Android sẽ có sau lần bật tới.'),
    h('section', { class: 'stack' }, h('h3', {}, 'Phần cứng'), table([['Dòng máy', x.deviceName], ['Loại', { phone: 'Điện thoại', flip: 'Điện thoại gập dọc', tablet: 'Máy tính bảng' }[x.kind]], ['Màn hình', x.screen && `${x.screen.w} x ${x.screen.h}, mật độ ${x.screen.dpi}${x.light ? ' (chế độ nhẹ)' : ''}`],
      ['RAM', x.ram / 1024 + ' GB'], ['CPU', `${x.cpu} nhân, ${x.abi}`], ['Chạy được app', f?.abis?.replace(/,/g, ', ')], ['Bộ nhớ', `${x.disk} GB` + (f?.dataTotal ? `, còn trống ${gb(f.dataFree)}` : '')], ['Chiếm trên máy chủ', gb(x.diskUsed)], ['Model Android báo', f && `${f.maker} ${f.model}`]])),
    h('section', { class: 'stack' }, h('h3', {}, 'Hệ điều hành'), table([['Phiên bản', x.version], ['API', f?.sdk || x.api], ['Bản vá bảo mật', f?.patch], ['Số bản dựng', f?.build], ['Nhân Linux', f?.kernel], ['Android ID', f?.androidId]])),
    h('section', { class: 'stack' }, h('h3', {}, 'Cấu hình'), table([['Trạng thái', STATE[x.state]], ['Khởi động mất', x.bootMs && Math.round(x.bootMs / 1000) + ' giây'],
      ['Số điện thoại', x.phone], ['Proxy', x.proxy], ['Vị trí', x.location && `${x.location.lat}, ${x.location.lon}`], ['Tạo lúc', when(x.created)]])),
    h('div', { class: 'acts' }, cancel(d))]);
}
function passwordDialog() {
  modal((d) => {
    const old = h('input', { type: 'password', autocomplete: 'current-password' }), pw = h('input', { type: 'password', minLength: 12, required: true, autocomplete: 'new-password' }), err = h('p', { class: 'err small', role: 'alert' });
    return [h('h2', {}, 'Đổi mật khẩu'), h('label', { class: 'f' }, 'Mật khẩu hiện tại', old), h('label', { class: 'f' }, 'Mật khẩu mới (ít nhất 12 ký tự)', pw), err,
      h('div', { class: 'acts' }, cancel(d), h('button', { class: 'pri', onclick: async () => { if (!pw.reportValidity()) return; try { await api('/password', 'POST', { old: old.value, password: pw.value }); d.close(); toast('Đã đổi mật khẩu, các thiết bị khác phải đăng nhập lại'); } catch (e) { err.textContent = e.message; } } }, 'Đổi'))];
  });
}
async function createDialog() {
  let cat = await api('/catalog');
  modal((d) => {
    const name = h('input', { required: true, maxLength: 40, oninput: () => { name.dataset.own = name.value ? 1 : ''; } }), note = h('div', { class: 'note small' }), err = h('p', { class: 'err small', role: 'alert' });
    const ver = h('select', { onchange: draw }), go = h('button', { class: 'pri' }, 'Tạo máy');
    const fill = () => { const v = ver.value || (cat.versions.find((x) => x.installed && !x.beta) || cat.versions.find((x) => x.installed))?.api || '34'; ver.replaceChildren(...cat.versions.map((x) => h('option', { value: x.api, selected: x.api === v }, `${x.name}${x.installed ? '' : ' (chưa tải)'}`))); };
    const ram = ramSelect(S.host.ramTotal > 20 * 2 ** 30 ? 4096 : 3072), cpu = cpuSelect(Math.min(4, S.host.cpus)), disk = h('select', {}, ...[8, 16, 32, 64].map((n) => h('option', { value: n, selected: n === 16 }, n + ' GB')));
    const phone = h('input', { inputMode: 'tel', maxLength: 20, placeholder: 'Ví dụ 0912345678' }), light = h('input', { type: 'checkbox', checked: true }), auto = h('input', { type: 'checkbox' }), agree = h('input', { type: 'checkbox' });
    let t; function draw() {
      const v = cat.versions.find((x) => x.api === ver.value), j = S.job, busy = j?.state === 'running'; go.disabled = !v.installed; note.hidden = v.installed; note.style.display = v.installed ? 'none' : '';
      if (v.installed) return;
      if (busy) note.replaceChildren(h('span', {}, `Đang tải ${j.name}: ${j.percent}%`), h('div', { class: 'bar' }, h('i', { style: `width:${j.percent}%` })));
      else note.replaceChildren(h('span', {}, `Cần tải ${v.name} từ Google trước, khoảng ${(v.size / 1000).toFixed(1).replace('.', ',')} GB.${v.beta ? ' Đây là bản thử nghiệm, có thể lỗi.' : ''}${v.needsEmulator ? ' Bản này cần cập nhật trình giả lập, hãy tắt hết máy trước.' : ''}`), ...(j?.state === 'error' && j.api === v.api ? [h('span', { class: 'err' }, j.message)] : []),
        h('label', { class: 'c' }, agree, h('span', {}, 'Tôi đồng ý với ', h('a', { href: 'https://developer.android.com/studio/terms', target: '_blank', rel: 'noopener', style: 'color:var(--acc)' }, 'giấy phép Android SDK'))),
        h('button', { type: 'button', onclick: async () => { err.textContent = ''; try { await api('/images/' + v.api, 'POST', { acceptLicense: agree.checked }); await tick(); } catch (e) { err.textContent = e.message; } } }, 'Tải về máy chủ'));
    }
    async function tick() { const was = S.job?.state; await refresh(); if (S.job?.state === 'done' && was === 'running') { cat = await api('/catalog'); fill(); } if (S.job?.state === 'running' || was === 'running') draw(); }
    t = setInterval(tick, 2000); d.addEventListener('close', () => clearInterval(t));
    fill(); draw();
    let dev = cat.devices.find((x) => x.id === 'galaxy_s26') || cat.devices[0], brand = dev.brand;
    const FOLD = 'Máy gập', devs = h('div', { class: 'devs', role: 'radiogroup', 'aria-label': 'Dòng máy' }), brands = h('div', { class: 'tabs flat', role: 'group', 'aria-label': 'Hãng' });
    // Tên mặc định theo dòng máy; người dùng đã tự gõ thì giữ nguyên.
    const setName = () => { if (name.dataset.own) return; const used = new Set(S.instances.map((x) => x.name)); let n = dev.full, k = 2; while (used.has(n)) n = `${dev.full} ${k++}`; name.value = n; };
    const drawDevs = () => {
      brands.replaceChildren(...[...new Set(cat.devices.map((x) => x.brand)), FOLD].map((b) => h('button', { type: 'button', 'aria-pressed': String(b === brand), onclick: () => { brand = b; drawDevs(); } }, b)));
      devs.replaceChildren(...cat.devices.filter((x) => (brand === FOLD ? x.kind === 'flip' : x.brand === brand)).map((x) => h('label', {}, h('input', { type: 'radio', name: 'dev', value: x.id, checked: x.id === dev.id, onchange: () => { dev = x; setName(); picked.textContent = dev.full; } }), h('span', {}, brand === FOLD ? x.full : x.name), h('span', { class: 'dim small' }, `${x.w} x ${x.h}${{ flip: ', gập dọc', tablet: ', máy tính bảng' }[x.kind] || ''}`))));
    };
    const picked = h('b', {}, dev.full); drawDevs(); setName();
    go.onclick = async () => {
      if (!name.reportValidity()) return; go.disabled = true; err.textContent = '';
      try { const i = await api('/instances', 'POST', { name: name.value, api: ver.value, device: dev.id, ram: +ram.value, cpu: +cpu.value, disk: +disk.value, phone: phone.value, light: light.checked, autostart: auto.checked }); d.close(); await refresh(); select(i.id); } catch (e) { err.textContent = e.message; go.disabled = false; }
    };
    return [h('h2', {}, 'Tạo máy mới'), h('label', { class: 'f' }, 'Tên máy', name), h('label', { class: 'f' }, 'Số điện thoại của máy (không bắt buộc)', phone), h('label', { class: 'f' }, 'Phiên bản Android', ver), note,
      h('div', { style: 'display:grid;gap:8px' }, h('h3', {}, 'Dòng máy: ', picked), brands, devs, h('p', { class: 'dim small' }, 'Máy gập dọc dùng màn hình chính, không có màn hình phụ bên ngoài. Máy ảo dùng đúng kích thước màn hình của dòng máy. Tên thiết bị trong Cài đặt cũng theo dòng này, riêng mục Model vẫn là máy ảo của Google.')),
      h('div', { class: 'row' }, h('label', { class: 'f' }, 'RAM', ram), h('label', { class: 'f' }, 'CPU', cpu), h('label', { class: 'f' }, 'Bộ nhớ', disk)),
      h('label', { class: 'c' }, light, h('span', {}, 'Chế độ nhẹ', h('span', { class: 'dim small', style: 'display:block' }, 'Vẽ ở 2/3 độ phân giải. Nên bật khi máy chủ không có card đồ họa.'))),
      h('label', { class: 'c' }, auto, h('span', {}, 'Tự bật khi máy chủ khởi động')), err, h('div', { class: 'acts' }, cancel(d, 'Hủy'), go)];
  });
}
function manage(i) {
  i = S.instances.find((x) => x.id === i.id) || i;
  modal((d) => {
    const name = h('input', { value: i.name, maxLength: 40, required: true }), auto = h('input', { type: 'checkbox', checked: i.autostart }), on = ['running', 'starting', 'stopping'].includes(i.state), ram = ramSelect(i.ram), cpu = cpuSelect(i.cpu); ram.disabled = cpu.disabled = on;
    const ask = (b, q, run) => { if (b.dataset.sure) { d.close(); run(); } else { b.dataset.sure = 1; b.textContent = q; } };
    return [h('h2', {}, i.name), h('p', { class: 'dim small' }, `${i.version}, ${i.deviceName}, ${i.ram / 1024} GB RAM, ${i.cpu} nhân, ${i.disk} GB${i.phone ? ', số ' + i.phone : ''}`),
      h('label', { class: 'f' }, 'Tên máy', name), h('div', { class: 'row' }, h('label', { class: 'f' }, 'RAM', ram), h('label', { class: 'f' }, 'CPU', cpu)), h('label', { class: 'c' }, auto, h('span', {}, 'Tự bật khi máy chủ khởi động')),
      h('div', { class: 'acts', style: 'justify-content:flex-start' }, on ? h('button', { type: 'button', onclick: () => { d.close(); mutate(i, '/stop'); } }, 'Tắt máy') : h('button', { type: 'button', onclick: () => { d.close(); select(i.id); mutate(i, '/start'); } }, 'Bật máy'), on && killBtn(i, () => d.close()),
        !on && h('button', { type: 'button', class: 'danger', onclick: (e) => ask(e.target, 'Bấm lần nữa để xóa sạch dữ liệu', () => { select(i.id); mutate(i, '/reset'); }) }, 'Khôi phục cài đặt gốc'),
        !on && h('button', { type: 'button', class: 'danger', onclick: (e) => ask(e.target, 'Bấm lần nữa để xóa hẳn', () => mutate(i, '', 'DELETE')) }, 'Xóa máy')),
      h('button', { type: 'button', style: 'justify-self:start', onclick: () => { d.close(); act(infoDialog)(i); } }, 'Thông tin máy'),
      on && h('p', { class: 'dim small' }, 'Tắt máy trước nếu muốn đổi RAM, CPU, xóa hoặc khôi phục cài đặt gốc.'),
      h('div', { class: 'acts' }, cancel(d), h('button', { class: 'pri', onclick: () => { if (name.reportValidity()) { d.close(); mutate(i, '', 'PATCH', { name: name.value, autostart: auto.checked, ...(on ? {} : { ram: +ram.value, cpu: +cpu.value }) }); } } }, 'Lưu'))];
  });
}
boot();
