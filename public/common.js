// Phần dùng chung của trang máy và trang quản trị.
const $ = (s, r = document) => r.querySelector(s);
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e && k !== 'list') e[k] = v; else if (v != null && v !== false) e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false)); return e;
}
const ICON = {
  back: 'M15 5l-7 7 7 7', home: 'M4 11l8-7 8 7v9H4z', apps: 'M6 6h12v12H6z', power: 'M12 4v8M7 7a7 7 0 1 0 10 0', up: 'M4 10v4h4l5 4V6L8 10zM17 9v6M14.5 12h5',
  down: 'M4 10v4h4l5 4V6L8 10zM15 12h5', rotate: 'M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5', kb: 'M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M8 14h8', file: 'M12 16V5M8 9l4-4 4 4M5 19h14',
  tab: 'M10 5H5v14h14v-5M14 4h6v6M20 4l-9 9',
  tools: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  shot: 'M4 8h4l2-3h4l2 3h4v11H4zM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6', sound: 'M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6', mute: 'M4 10v4h4l5 4V6L8 10zM16 10l4 4M20 10l-4 4', more: 'M5 12h.01M12 12h.01M19 12h.01', pin: 'M12 21c4-5 6-8 6-11a6 6 0 0 0-12 0c0 3 2 6 6 11zM12 10h.01', plus: 'M12 5v14M5 12h14', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
};
function svg(n) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICON[n]); s.append(p); return s; }
const ib = (n, label, onclick, cls = 'quiet') => h('button', { type: 'button', class: 'icon ' + cls, title: label, 'aria-label': label, onclick }, svg(n));

let tt, lost = () => {};
const onLost = (f) => { lost = f; }; // gọi khi phiên đăng nhập hết hạn
function toast(m, btn) { const t = $('#toast'); t.replaceChildren(m, ...(btn ? [h('button', { type: 'button', onclick: btn[1] }, btn[0])] : [])); t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), btn ? 10000 : 5000); }
async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !['/login', '/setup'].includes(path)) { lost(); throw new Error('Cần đăng nhập lại'); }
  if (!r.ok) throw new Error(j.error || 'Máy chủ không phản hồi'); return j;
}
const act = (f) => async (...a) => { try { await f(...a); } catch (e) { toast(e.message); } };
const link = (t, f) => h('button', { class: 'quiet', type: 'button', onclick: act(f) }, t);
const gb = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.round(n / 1e6) + ' MB');
function modal(build) { const d = h('dialog', { onclose: () => d.remove() }); d.append(h('form', { onsubmit: (e) => e.preventDefault() }, ...build(d).filter(Boolean))); document.body.append(d); d.showModal(); return d; }
const cancel = (d, t = 'Đóng') => h('button', { type: 'button', class: 'quiet', onclick: () => d.close() }, t);
const when = (t) => new Date(t).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
export { $, h, svg, ib, toast, onLost, api, act, link, gb, modal, cancel, when };
