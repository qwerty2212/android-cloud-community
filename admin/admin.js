import { $, h, toast, onLost, api, act, gb, modal, when } from '/common.js';

// Máy chủ chỉ phát trang này cho người đã đăng nhập, và các API bên dưới cũng tự kiểm tra.
const out = () => { location.replace('/?quan-tri'); }; onLost(out);
const PAGES = { 'thiet-bi': ['Thiết bị', () => devicePage()], android: ['Phiên bản Android', () => serverPage('android')], 'don-rac': ['Dọn rác', () => serverPage('clean')] };
const body = h('main', { class: 'page' }), nav = h('nav', { class: 'tabs', 'aria-label': 'Mục quản trị' }), job = h('div', { class: 'job', hidden: true }); let S, turn = 0;
const at = () => (PAGES[location.hash.slice(1)] ? location.hash.slice(1) : 'thiet-bi');
async function refresh() {
  S = await api('/state'); const j = S.job?.state === 'running' && S.job, was = !job.hidden; job.hidden = !j;
  if (j) job.replaceChildren(h('span', {}, `Đang tải ${j.name}: ${j.percent}%`), h('div', { class: 'bar' }, h('i', { style: `width:${j.percent}%` })));
  if (at() === 'thiet-bi' && devSeen && devSeen !== devSig()) show();
  if (!j && was) { if (S.job?.error) toast(S.job.error); if (at() === 'android') show(); }
}
async function show() {
  const n = ++turn, k = at(); document.title = PAGES[k][0] + ' - Quản trị';
  nav.replaceChildren(...Object.entries(PAGES).map(([id, [t]]) => h('a', { href: '#' + id, 'aria-current': id === k ? 'page' : null }, t)));
  let p; try { p = await PAGES[k][1](); } catch (e) { p = [h('p', { class: 'err' }, e.message), h('div', {}, h('button', { type: 'button', onclick: show }, 'Thử lại'))]; }
  if (n === turn) body.replaceChildren(...p.filter(Boolean)); // bỏ kết quả của mục đã rời đi
}
const devSig = () => JSON.stringify(S.instances.map((i) => [i.id, i.name, i.state, i.work, i.workError])); let devSeen = '';
async function devicePage() {
  devSeen = devSig();
  const rows = await Promise.all(S.instances.map(async (i) => { const on = i.state === 'running' && !i.work; const [f, s] = await Promise.all([on ? api(`/instances/${i.id}/finger`).catch((e) => ({ error: e.message })) : null, api(`/instances/${i.id}/snapshots`)]); return { i, on, f, s: s.snapshots, still: !i.work && ['running', 'stopped'].includes(i.state) }; }));
  const pin = (i, f) => i.work || (!f ? (i.state === 'stopped' ? 'Đang tắt, bật máy để xóa mã PIN hay vân tay' : 'Đang bật hoặc tắt') : f.error || `Đang chạy, ${!f.pin ? 'không có mã khóa' : f.saved ? 'có mã PIN' : 'có mã khóa do người dùng tự đặt'}, ${f.count ? f.count + ' vân tay' : 'chưa có vân tay'}`);
  return [h('div', { class: 'top' }, h('h2', {}, 'Thiết bị'), h('button', { type: 'button', onclick: show }, 'Đọc lại')), rows.length ? h('div', { class: 'items' }, ...rows.map(({ i, on, f, s, still }) => { const lock = on && f && !f.error && f.pin; return h('div', { class: 'item dev' }, h('span', {}, i.name, h('span', { class: 'dim small', role: i.work ? 'status' : null }, pin(i, f)), i.workError && !i.work ? h('span', { class: 'err small' }, i.workError) : '', h('span', { class: 'dim small' }, s.length ? `${s.length} bản lưu, mới nhất ${when(s[0].at)}` : 'Chưa có bản lưu')),
    h('span', { class: 'acts two' }, h('button', { type: 'button', disabled: !lock, 'aria-label': 'Xóa mã PIN của ' + i.name, onclick: () => fingerDialog(i, f, true) }, 'Xóa mã PIN'), h('button', { type: 'button', disabled: !lock || !f.count, 'aria-label': 'Xóa vân tay của ' + i.name, onclick: () => fingerDialog(i, f, false) }, 'Xóa vân tay'), h('button', { type: 'button', disabled: !!i.work, 'aria-label': 'Bản lưu của ' + i.name, onclick: () => snapDialog(i, s, still) }, 'Bản lưu'), h('button', { type: 'button', class: 'danger', disabled: !still, 'aria-label': 'Khôi phục cài đặt gốc ' + i.name, onclick: () => factoryDialog(i, s) }, 'Cài đặt gốc'))); })) : h('p', { class: 'dim small' }, 'Chưa có máy nào.')];
}
const cutNote = (i) => (i.state === 'running' ? 'Máy đang chạy sẽ tắt trong lúc làm rồi tự bật lại.' : 'Máy vẫn tắt sau khi làm xong.');
// Hộp hỏi lại trước khi mất dữ liệu.
function sure(title, text, label, f) {
  modal((d) => { const err = h('p', { class: 'err small', role: 'alert' }); return [h('h2', {}, title), ...text.map((t) => h('p', {}, t)), err, h('div', { class: 'acts' }, h('button', { type: 'button', class: 'quiet', onclick: () => d.close() }, 'Đóng'), h('button', { type: 'button', class: 'danger', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await f(); d.close(); await refresh(); show(); } catch (x) { err.textContent = x.message; b.disabled = false; } } }, label))]; });
}
const factoryDialog = (i, s) => sure('Khôi phục cài đặt gốc ' + i.name, ['Xóa hết ứng dụng, tài khoản, ảnh, mã khóa và vân tay trong máy. Không lấy lại được, trừ khi có bản lưu.', (s.length ? `Máy có ${s.length} bản lưu, các bản này vẫn được giữ. ` : 'Máy chưa có bản lưu nào. ') + cutNote(i)], 'Xóa sạch máy', () => api(`/instances/${i.id}/factory`, 'POST', {}));
function snapDialog(i, s, still) {
  modal((d) => {
    const name = h('input', { maxLength: 60, required: true, value: 'Bản lưu ' + when(Date.now()) }), err = h('p', { class: 'err small', role: 'alert' });
    return [h('h2', {}, 'Bản lưu của ' + i.name), h('p', { class: 'dim small' }, 'Bản lưu giữ nguyên cả máy: ứng dụng, tài khoản, ảnh và mã khóa. Mỗi máy tối đa 5 bản, nằm trên ổ đĩa máy chủ. ' + cutNote(i)),
      s.length ? h('div', { class: 'items' }, ...s.map((x) => h('div', { class: 'item' }, h('span', {}, x.name, h('span', { class: 'dim small' }, `${when(x.at)}, ${gb(x.size)}`)), h('span', { class: 'acts two' }, h('button', { type: 'button', disabled: !still, onclick: () => { d.close(); sure('Khôi phục "' + x.name + '"', [`${i.name} trở về đúng lúc ${when(x.at)}. Mọi thay đổi sau đó sẽ mất.`, 'Muốn giữ hiện trạng thì tạo thêm một bản lưu trước. ' + cutNote(i)], 'Khôi phục', () => api(`/instances/${i.id}/snapshots/${x.id}/restore`, 'POST', {})); } }, 'Khôi phục'), h('button', { type: 'button', class: 'danger', onclick: () => { d.close(); sure('Xóa "' + x.name + '"', ['Bản lưu này sẽ mất hẳn. Máy hiện tại không bị ảnh hưởng.'], 'Xóa bản lưu', () => api(`/instances/${i.id}/snapshots/${x.id}`, 'DELETE')); } }, 'Xóa'))))) : h('p', {}, 'Chưa có bản lưu nào.'),
      h('label', { class: 'f' }, 'Tên bản lưu mới', name), err, h('div', { class: 'acts' }, h('button', { type: 'button', class: 'quiet', onclick: () => d.close() }, 'Đóng'), h('button', { type: 'button', class: 'pri', disabled: !still, onclick: async (e) => { if (!name.reportValidity()) return; const b = e.currentTarget; b.disabled = true; try { await api(`/instances/${i.id}/snapshots`, 'POST', { name: name.value }); toast('Đang tạo bản lưu'); d.close(); await refresh(); show(); } catch (x) { err.textContent = x.message; b.disabled = false; } } }, 'Tạo bản lưu'))];
  });
}
function fingerDialog(i, f, drop) {
  modal((d) => {
    const pin = h('input', { type: 'password', inputMode: 'numeric', pattern: '[0-9]{4,16}', maxLength: 16, autocomplete: 'off', required: true }), err = h('p', { class: 'err small', role: 'alert' });
    return [h('h2', {}, (drop ? 'Xóa mã PIN của ' : 'Xóa vân tay của ') + i.name), h('p', {}, (drop ? 'Máy sẽ không còn khóa màn hình. ' : 'Mã PIN được giữ nguyên. ') + 'Mọi vân tay trong máy cũng bị xóa. Ứng dụng đăng nhập bằng vân tay có thể yêu cầu đăng nhập lại.'), !f.saved && h('label', { class: 'f' }, 'Mã PIN hiện tại của máy', pin), !f.saved && h('p', { class: 'dim small' }, 'Máy chủ không biết mã này vì nó được đặt hoặc đổi trong Android. Android mã hóa dữ liệu bằng mã này nên không thể gỡ nếu thiếu mã. Không ai nhớ thì chỉ còn cách khôi phục bản lưu hoặc cài đặt gốc.'),
      err, h('div', { class: 'acts' }, h('button', { type: 'button', class: 'quiet', onclick: () => d.close() }, 'Đóng'),
        h('button', { type: 'button', class: 'danger', onclick: async (e) => { if (!f.saved && !pin.reportValidity()) return; const b = e.currentTarget; b.disabled = true; b.textContent = 'Đang xóa...'; try { await api(`/instances/${i.id}/finger/reset`, 'POST', { pin: pin.value, keepPin: !drop }); toast((drop ? 'Đã xóa mã PIN của ' : 'Đã xóa vân tay của ') + i.name); d.close(); show(); } catch (x) { err.textContent = x.message; b.disabled = false; b.textContent = drop ? 'Xóa mã PIN' : 'Xóa vân tay'; } } }, drop ? 'Xóa mã PIN' : 'Xóa vân tay'))].filter(Boolean);
  });
}
async function serverPage(part) {
  const [cat, junk] = await Promise.all([api('/catalog'), api('/clean')]), u = cat.update;
    const err = h('p', { class: 'err small', role: 'alert' }), agree = h('input', { type: 'checkbox' }), again = show;
    const run = (f) => async (e) => { const b = e.currentTarget; b.disabled = true; err.textContent = ''; try { await f(b); } catch (x) { err.textContent = x.message; } b.disabled = false; };
    const get = (path) => run(async () => { await api(path, 'POST', { acceptLicense: agree.checked }); await refresh(); toast('Đang tải, tiến độ hiện ở đầu trang'); });
    const vers = cat.versions.map((v) => h('div', { class: 'item' }, h('span', {}, v.name, h('span', { class: 'dim small' }, v.installed ? 'Đã có trên máy chủ' : `Tải khoảng ${(v.size / 1000).toFixed(1).replace('.', ',')} GB${v.needsEmulator ? ', cần cập nhật trình giả lập' : ''}`)), !v.installed && h('button', { type: 'button', 'aria-label': 'Tải ' + v.name, onclick: get('/images/' + v.api) }, 'Tải')));
    const boxes = junk.items.map((x) => ({ x, c: h('input', { type: 'checkbox', checked: x.safe, onchange: () => sum() }) })), go = h('button', { type: 'button', class: 'pri', onclick: run(async (b) => {
      const pick = boxes.filter((k) => k.c.checked); if (pick.some((k) => !k.x.safe) && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Bấm lần nữa để xóa bản Android đã chọn'; return; }
      const r = await api('/clean', 'POST', { items: pick.map((k) => k.x.id) }); toast('Đã dọn ' + gb(r.freed)); again(); }) });
    const sum = () => { const n = boxes.filter((k) => k.c.checked).reduce((a, k) => a + k.x.size, 0); go.disabled = !n; delete go.dataset.sure; go.textContent = n ? 'Dọn ' + gb(n) : 'Dọn'; }; sum();
    return part === 'android' ? [h('h2', {}, 'Phiên bản Android'), h('p', { class: 'dim small' }, `Tự hỏi Google mỗi ngày. ${u.checked ? 'Lần gần nhất: ' + new Date(u.checked).toLocaleString('vi-VN') : 'Chưa kiểm tra lần nào'}.${u.error ? ' Lỗi: ' + u.error : ''}`),
        h('div', { class: 'inline' }, h('button', { type: 'button', onclick: run(async () => { const r = await api('/versions/check', 'POST', {}); toast(r.added.length ? 'Có thêm: ' + r.added.join(', ') : 'Không có bản mới'); again(); }) }, 'Kiểm tra bản mới')),
        h('label', { class: 'c' }, agree, h('span', {}, 'Tôi đồng ý với ', h('a', { href: 'https://developer.android.com/studio/terms', target: '_blank', rel: 'noopener', style: 'color:var(--acc)' }, 'giấy phép Android SDK'), ' khi tải')),
        h('div', { class: 'items' }, h('div', { class: 'item' }, h('span', {}, 'Trình giả lập ' + (u.emulator || ''), h('span', { class: 'dim small' }, u.emulatorNew ? `Có bản ${u.emulatorNew}. Cần tắt hết máy ảo khi cập nhật.` : 'Đang là bản mới nhất')), u.emulatorNew && h('button', { type: 'button', onclick: get('/emulator/update') }, 'Cập nhật')), ...vers), err]
      : [h('h2', {}, 'Dọn rác trên máy chủ'), h('p', { class: 'dim small' }, `Ổ đĩa còn trống ${gb(junk.free)} / ${gb(junk.total)}. ${junk.machines.map((m) => `${m.name}: ${gb(m.size)}`).join(', ')}`),
        boxes.length ? h('div', { class: 'items' }, ...boxes.map(({ x, c }) => h('label', { class: 'c' }, c, h('span', {}, `${x.label}: ${gb(x.size)}`, x.note && h('span', { class: 'dim small', style: 'display:block' }, x.note))))) : h('p', { class: 'small' }, 'Không có gì cần dọn.'), boxes.length > 0 && h('div', {}, go),
        h('p', { class: 'dim small' }, 'Dọn cache bên trong một máy: mở máy đó, Công cụ, Dọn rác.'), err];
}

const s = await api('/session').catch(() => null);
if (s && !s.ok) out();
else {
  $('#app').replaceChildren(h('div', { class: 'admin' }, h('header', {}, h('h1', {}, 'Quản trị'), h('a', { class: 'btn', href: '/' }, 'Về trang máy')), nav, job, body));
  addEventListener('hashchange', show); setInterval(() => refresh().catch(() => {}), 3000); await act(refresh)(); show();
}
