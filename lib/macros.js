'use strict';
// Kịch bản tự động: chuỗi bước chạy trên máy chủ, không cần mở trình duyệt.
const crypto = require('crypto');
const C = require('./config');
const store = require('./store');
const inst = require('./instances');
const stream = require('./stream');
const phone = require('./phone');
const { sh, q, bad } = phone;

const list = store.load('macros', []);
const persist = () => store.save('macros', list);
const runs = new Map(); // id máy -> {macro, name, step, total, round, cancel}
const num = (v, lo, hi, what) => { const n = Number(v); if (v === '' || v == null || !(n >= lo && n <= hi)) throw bad(`${what} phải từ ${lo} đến ${hi}`); return n; };
const str = (v, max, what) => { const s = String(v ?? ''); if (!s.trim() || s.length > max) throw bad(`${what} phải có 1 đến ${max} ký tự`); return s; };
const KEYS = { back: 4, home: 3, apps: 187, enter: 66, del: 67, power: 26, volup: 24, voldown: 25, wake: 224, sleep: 223 };
const u = (v) => num(v, 0, 1, 'Tọa độ');
const STEP = {
  tap: (s) => ({ x: u(s.x), y: u(s.y), ms: s.ms ? num(s.ms, 1, 10000, 'Thời gian giữ') : 0 }),
  swipe: (s) => ({ x: u(s.x), y: u(s.y), x2: u(s.x2), y2: u(s.y2), ms: num(s.ms, 50, 10000, 'Thời gian vuốt') }),
  text: (s) => ({ text: str(s.text, 500, 'Nội dung') }),
  key: (s) => { if (!Object.hasOwn(KEYS, s.key)) throw bad('Phím không hợp lệ'); return { key: s.key }; },
  app: (s) => { if (!/^[A-Za-z]\w*(\.\w+)+$/.test(s.pkg || '') || s.pkg.length > 200) throw bad('Mã ứng dụng không hợp lệ, ví dụ com.android.chrome'); return { pkg: s.pkg }; },
  url: (s) => { if (!/^https?:\/\/\S+$/i.test(s.url || '') || s.url.length > 1000) throw bad('Địa chỉ web phải bắt đầu bằng http:// hoặc https://'); return { url: s.url }; },
  wait: (s) => ({ sec: num(s.sec, 0.1, 3600, 'Thời gian chờ') }),
};
function clean(b, old = {}) {
  const m = { ...old };
  if ('name' in b || !old.id) m.name = str(b.name, 60, 'Tên kịch bản').trim();
  if ('steps' in b || !old.id) {
    if (!Array.isArray(b.steps) || !b.steps.length || b.steps.length > 300) throw bad('Kịch bản cần từ 1 đến 300 bước');
    m.steps = b.steps.map((s, i) => { if (!s || !Object.hasOwn(STEP, s.t)) throw bad('Bước không hợp lệ'); try { return { t: s.t, ...STEP[s.t](s) }; } catch (e) { throw bad(`Bước ${i + 1}: ${e.message}`); } });
  }
  if ('repeat' in b || !old.id) m.repeat = Math.round(num(b.repeat ?? 1, 1, 1000, 'Số lần lặp'));
  if ('schedule' in b) {
    const s = b.schedule;
    if (!s) m.schedule = null;
    else {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time || '')) throw bad('Giờ chạy không hợp lệ');
      const days = [...new Set([].concat(s.days || []).map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
      if (!days.length) throw bad('Chọn ít nhất một ngày'); inst.get(s.instance);
      m.schedule = { time: s.time, days, instance: s.instance, startIfOff: !!s.startIfOff };
    }
  }
  return m;
}
const find = (id) => list.find((m) => m.id === id) || (() => { throw bad('Không tìm thấy kịch bản', 404); })();
function create(b) { if (list.length >= 100) throw bad('Tối đa 100 kịch bản'); const m = { ...clean(b), id: crypto.randomBytes(5).toString('hex') }; list.push(m); persist(); return m; }
function update(id, b) { const m = find(id); Object.assign(m, clean(b, m)); persist(); return m; }
function remove(id) { list.splice(list.indexOf(find(id)), 1); persist(); }

// Khi trình duyệt đang xem, scrcpy có thể tạo thêm màn hình ảo, nên phải lấy đúng màn hình số 0.
const mainSize = (out) => (out.split(/Display: mDisplayId=/).find((p) => /^0\b/.test(p)) || '').match(/cur=(\d+)x(\d+)/);
async function size(serial) {
  const m = mainSize(await sh(serial, 'dumpsys window displays'));
  if (!m) throw new Error('Không đọc được kích thước màn hình'); return [+m[1], +m[2]];
}
async function exec(id, serial, s) {
  if (s.t === 'tap' || s.t === 'swipe') {
    const [w, h] = await size(serial), X = (v) => Math.min(w - 1, Math.round(v * w)), Y = (v) => Math.min(h - 1, Math.round(v * h));
    if (s.t === 'tap' && !s.ms) return sh(serial, `input tap ${X(s.x)} ${Y(s.y)}`);
    return sh(serial, `input swipe ${X(s.x)} ${Y(s.y)} ${X(s.x2 ?? s.x)} ${Y(s.y2 ?? s.y)} ${Math.round(s.ms)}`);
  }
  if (s.t === 'key') return sh(serial, 'input keyevent ' + KEYS[s.key]);
  // `input text` chỉ gõ được ký tự ASCII và hiểu %s là dấu cách; còn lại dán qua bảng tạm.
  if (s.t === 'text') return /^[\x20-\x7e]+$/.test(s.text) && !s.text.includes('%') ? sh(serial, 'input text ' + q(s.text.replace(/ /g, '%s'))) : stream.paste(id, s.text);
  if (s.t === 'app') {
    const o = await sh(serial, `monkey -p ${s.pkg} -c android.intent.category.LAUNCHER 1 2>&1`).catch((e) => e.message);
    if (/No activities found|aborted/i.test(o)) throw new Error('Máy chưa cài ứng dụng ' + s.pkg); return;
  }
  if (s.t === 'url') return sh(serial, 'am start -a android.intent.action.VIEW -d ' + q(s.url));
}
function start(id, instance) {
  const m = find(id); inst.get(instance);
  if (inst.stateOf(instance) !== 'running') throw bad('Máy chưa chạy', 409);
  if (runs.has(instance)) throw bad('Máy đang chạy một kịch bản khác', 409);
  const r = { macro: id, name: m.name, step: 0, total: m.steps.length, round: 1, repeat: m.repeat, cancelled: false };
  runs.set(instance, r);
  r.done = loop(m, instance, r).then(() => ({ ok: !r.cancelled, message: r.cancelled ? 'Đã dừng' : 'Chạy xong' }), (e) => ({ ok: false, message: `Bước ${r.step}: ${e.message}`.slice(0, 300) }))
    .then((x) => { runs.delete(instance); m.last = { at: Date.now(), ...x }; if (list.includes(m)) persist(); return x; });
  return r;
}
async function loop(m, instance, r) {
  const serial = inst.serialOf(instance), steps = m.steps, wait = async (ms) => { const end = Date.now() + ms; while (!r.cancelled && Date.now() < end) await new Promise((f) => setTimeout(f, Math.min(200, end - Date.now()))); };
  for (r.round = 1; r.round <= r.repeat; r.round++) for (let i = 0; i < steps.length; i++) {
    if (r.cancelled) return;
    if (inst.stateOf(instance) !== 'running') throw new Error('Máy đã tắt');
    r.step = i + 1;
    if (steps[i].t === 'wait') await wait(steps[i].sec * 1000); else await exec(instance, serial, steps[i]);
  }
}
const stop = (instance) => { const r = runs.get(instance); if (r) r.cancelled = true; };
const status = (instance) => { const r = runs.get(instance); return r ? { macro: r.macro, name: r.name, step: r.step, total: r.total, round: Math.min(r.round, r.repeat), repeat: r.repeat } : null; };

/* ---------- hẹn giờ (theo múi giờ cấu hình, không theo giờ hệ điều hành) ---------- */
const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: C.TIMEZONE, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function clock(d = new Date()) { const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value])); return { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), time: `${p.hour}:${p.minute}` }; }
async function fire(m) {
  const s = m.schedule; let started = false;
  try {
    inst.get(s.instance);
    if (inst.stateOf(s.instance) !== 'running') {
      if (!s.startIfOff) throw new Error('Máy đang tắt');
      if (['stopped', 'error'].includes(inst.stateOf(s.instance))) { await inst.start(s.instance); started = true; }
      const end = Date.now() + 5 * 60e3;
      while (inst.stateOf(s.instance) !== 'running') { if (Date.now() > end || inst.stateOf(s.instance) === 'error') throw new Error('Máy không khởi động được'); await new Promise((f) => setTimeout(f, 2000)); }
      await new Promise((f) => setTimeout(f, 8000)); await sh(inst.serialOf(s.instance), 'input keyevent 224; wm dismiss-keyguard');
    }
    await start(m.id, s.instance).done;
  } catch (e) { m.last = { at: Date.now(), ok: false, message: e.message }; persist(); } finally { if (started) { stream.closeFor(s.instance); await inst.stop(s.instance).catch(() => {}); } }
}
let lastTick = '';
function tick(d) {
  const c = clock(d), key = c.day + c.time; if (key === lastTick) return []; lastTick = key;
  const due = list.filter((m) => m.schedule && m.schedule.time === c.time && m.schedule.days.includes(c.day)); due.forEach(fire); return due;
}
const begin = () => { const c = clock(); lastTick = c.day + c.time; setInterval(tick, 10000).unref(); };
const forget = (instance) => { let ch = false; for (const m of list) if (m.schedule && m.schedule.instance === instance) { m.schedule = null; ch = true; } if (ch) persist(); };
module.exports = { mainSize, all: () => list, create, update, remove, start, stop, status, begin, forget, clean, clock, timezone: C.TIMEZONE };
