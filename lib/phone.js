'use strict';
// Cuộc gọi, tin nhắn, vị trí, màn hình. Mọi lệnh đi qua adb tới máy đang chạy.
const sdk = require('./sdk');
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const sh = (serial, cmd, opt) => sdk.adb(serial, ['shell', cmd], opt);
const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

// SIM ảo là SIM Mỹ, số không có mã nước sẽ bị thêm +1, nên đổi số Việt Nam về dạng quốc tế.
function phoneNumber(s, { short = false } = {}) {
  let n = String(s || '').replace(/[\s().-]/g, '');
  if (/^00\d/.test(n)) n = '+' + n.slice(2);
  if (/^0\d{8,10}$/.test(n)) n = '+84' + n.slice(1);
  if (/^84\d{8,10}$/.test(n)) n = '+' + n;
  if (/^\+\d{7,15}$/.test(n) || (short && /^\d{3,8}$/.test(n))) return n;
  throw bad('Số điện thoại không hợp lệ');
}
async function emu(serial, args) {
  const out = await sdk.adb(serial, ['emu', ...args]);
  const ko = out.match(/KO:?\s*(.*)/); if (ko) throw bad('Trình giả lập từ chối: ' + ko[1], 502);
  return out;
}
// Modem ảo cúp máy ngay với số có dấu +, nên gọi đi phải dùng dạng quay số trong nước hoặc 00.
const dialable = (n) => n.replace(/^\+84/, '0').replace(/^\+/, '00');
// Máy có mã PIN mà chưa mở khóa lần nào từ lúc bật thì Android chưa giải mã tin nhắn, danh bạ, ứng dụng.
const isLocked = async (serial) => (await sh(serial, 'getprop sys.user.0.ce_available')).trim() !== 'true';
const needUnlock = async (serial) => { if (await isLocked(serial)) throw bad('Hãy mở khóa máy ảo một lần trước đã', 409); };
const CALL = ['idle', 'ringing', 'active'];
const callState = async (serial) => CALL[+((await sh(serial, 'dumpsys telephony.registry')).match(/mCallState=(\d)/) || [])[1]] || 'idle';

async function call(serial, action, number) {
  if (action === 'incoming') {
    if (await callState(serial) !== 'idle') throw bad('Máy đang có cuộc gọi khác', 409);
    await emu(serial, ['gsm', 'call', phoneNumber(number, { short: true })]);
  } else if (action === 'dial') {
    await needUnlock(serial);
    if (await callState(serial) !== 'idle') throw bad('Máy đang có cuộc gọi khác', 409);
    await sh(serial, 'input keyevent 224; wm dismiss-keyguard; am start -a android.intent.action.CALL -d ' + q('tel:' + dialable(phoneNumber(number, { short: true }))));
  } else if (action === 'answer') await sh(serial, 'input keyevent 5');
  else if (action === 'hangup') await sh(serial, 'input keyevent 6');
  else throw bad('Thao tác không hợp lệ');
}
async function smsIn(serial, from, text) {
  text = String(text || '').replace(/\r?\n/g, ' ').trim();
  if (!text || text.length > 500) throw bad('Tin nhắn phải có 1 đến 500 ký tự');
  await emu(serial, ['sms', 'send', phoneNumber(from, { short: true }), text]);
}
// Mở ứng dụng nhắn tin với nội dung soạn sẵn; người dùng bấm gửi.
async function smsOut(serial, to, text) {
  text = String(text || '').trim(); if (!text || text.length > 500) throw bad('Tin nhắn phải có 1 đến 500 ký tự');
  await needUnlock(serial);
  await sh(serial, `am start -a android.intent.action.SENDTO -d ${q('smsto:' + phoneNumber(to, { short: true }))} --es sms_body ${q(text)}`);
}
function parseSms(out) {
  return out.split(/^Row: \d+ /m).slice(1).map((r) => {
    const m = r.match(/^_id=(\d+), address=(.*?), type=(\d+), date=(\d+), body=([\s\S]*)$/);
    return m && { id: +m[1], address: m[2], out: m[3] !== '1', failed: m[3] === '5', date: +m[4], body: m[5].replace(/\r?\n$/, '') };
  }).filter(Boolean);
}
const CTYPE = { 1: 'in', 2: 'out', 3: 'missed', 5: 'rejected' };
async function history(serial) {
  const [s, c, state, locked] = await Promise.all([
    sh(serial, 'content query --uri content://sms --projection _id:address:type:date:body --sort "date DESC"'),
    sh(serial, 'content query --uri content://call_log/calls --projection number:type:date:duration --sort "date DESC"').catch(() => ''), callState(serial), isLocked(serial)]);
  return { state, locked, sms: parseSms(s).slice(0, 100), calls: [...c.matchAll(/number=(.*?), type=(\d+), date=(\d+), duration=(\d+)/g)].slice(0, 50).map((m) => ({ number: m[1], kind: CTYPE[m[2]] || 'in', date: +m[3], seconds: +m[4] })) };
}

/* ---------- màn hình ---------- */
async function screen(serial, b) {
  if (b.reset) return sh(serial, 'wm size reset; wm density reset');
  const w = Number(b.w), h = Number(b.h), dpi = Number(b.dpi), int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!int(w, 320, 2560) || !int(h, 320, 3200) || !int(dpi, 120, 640)) throw bad('Kích thước phải từ 320 đến 2560 x 3200, mật độ từ 120 đến 640');
  if (Math.min(w, h) / (dpi / 160) < 240) throw bad('Mật độ quá cao so với kích thước, chữ sẽ to tới mức không dùng được');
  await sh(serial, `wm size ${w}x${h}; wm density ${dpi}`);
}
async function screenInfo(serial) {
  const o = await sh(serial, 'wm size; wm density; settings get system accelerometer_rotation; settings get system user_rotation');
  const last = (re) => [...o.matchAll(re)].pop(), s = last(/size: (\d+)x(\d+)/g), d = last(/density: (\d+)/g), n = o.split(/\r?\n/).slice(-2);
  return { w: +s[1], h: +s[2], dpi: +d[1], custom: /Override/.test(o), rotation: n[0].trim() === '1' ? 'auto' : +n[1] % 2 ? 'landscape' : 'portrait' };
}
// tablet có chiều tự nhiên có thể là ngang, nên tính theo kích thước thật của màn hình.
async function rotate(serial, mode) {
  if (!['auto', 'portrait', 'landscape'].includes(mode)) throw bad('Hướng xoay không hợp lệ');
  await sh(serial, 'input keyevent 224'); // màn hình đang tắt thì xoay không ra hình mới
  // Khi ép ngang thì bỏ qua yêu cầu giữ dọc, để cả màn hình chính cũng xoay (Android 12 trở lên; bản cũ bỏ qua lệnh lạ).
  const force = mode === 'landscape', pre = `cmd window set-ignore-orientation-request ${force} >/dev/null 2>&1; cmd window fixed-to-user-rotation ${force ? 'enabled' : 'default'} >/dev/null 2>&1; `;
  if (mode === 'auto') return sh(serial, pre + 'settings put system user_rotation 0; settings put system accelerometer_rotation 1; sleep 0.4; settings put system accelerometer_rotation 1'); // bỏ ép ngang có thể làm Android khóa hướng lại sau đó một nhịp
  const i = await screenInfo(serial), r = force === i.w > i.h ? 0 : 1;
  // Ghi hướng trước rồi mới khóa: khóa trước thì Android có thể ghi đè hướng hiện tại lên.
  await sh(serial, `${pre}settings put system user_rotation ${r}; settings put system accelerometer_rotation 0; sleep 0.3; settings put system user_rotation ${r}`);
}
const POSTURE = { closed: 1, half: 2, open: 3 };
// Màn hình ngoài gần vuông như Flip thật, chữ to tương đương màn hình trong.
const cover = (s) => { const w = Math.min(s.w, s.h), r = (x) => Math.round(x / 8) * 8; return { w: r(w * 0.878), h: r(w * 0.97), dpi: Math.round(s.dpi * 0.85) }; };
// opened: kích thước tự đặt của màn hình trong (null là mặc định). Trả về kích thước này để lần mở ra dùng lại.
async function fold(serial, p, was, opened) {
  if (!Object.hasOwn(POSTURE, p)) throw bad('Tư thế không hợp lệ');
  await emu(serial, ['posture', String(POSTURE[p])]);
  if (p === 'closed' && was !== 'closed') {
    const s = await screenInfo(serial), c = cover(s); opened = s.custom ? { w: s.w, h: s.h, dpi: s.dpi } : null;
    await sh(serial, `wm size ${c.w}x${c.h}; wm density ${c.dpi}`);
  } else if (p !== 'closed' && was === 'closed') await sh(serial, opened ? `wm size ${opened.w}x${opened.h}; wm density ${opened.dpi}` : 'wm size reset; wm density reset');
  await sh(serial, 'input keyevent 224'); return opened;
}
// Mỗi dòng một thông số; lệnh nào không có thì dòng đó trống.
async function details(serial) {
  const P = { release: 'ro.build.version.release', sdk: 'ro.build.version.sdk', patch: 'ro.build.version.security_patch', build: 'ro.build.display.id', model: 'ro.product.model', maker: 'ro.product.manufacturer', abis: 'ro.product.cpu.abilist', gl: 'ro.hardware.egl' }, k = Object.keys(P);
  const out = (await sh(serial, k.map((x) => `getprop ${P[x]}`).join('; ') + '; uname -r; settings get secure android_id; cat /proc/meminfo | grep MemTotal; df -k /data | tail -1; cat /proc/uptime')).split(/\r?\n/);
  const o = Object.fromEntries(k.map((x, n) => [x, out[n]])), d = (out[k.length + 3] || '').trim().split(/\s+/);
  return { ...o, kernel: out[k.length], androidId: out[k.length + 1], ram: +((out[k.length + 2] || '').match(/\d+/) || [0])[0] * 1024, dataTotal: d[1] * 1024 || 0, dataFree: d[3] * 1024 || 0 };
}
const ANIM = ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'];
const animations = async (serial) => (await sh(serial, 'settings get global ' + ANIM[0])).trim() !== '0';
const setAnimations = (serial, on) => sh(serial, ANIM.map((k) => `settings put global ${k} ${on ? 1 : 0}`).join('; '));
module.exports = { details, animations, setAnimations, fold, bad, dialable, sh, q, emu, phoneNumber, call, callState, smsIn, smsOut, history, parseSms, screen, screenInfo, rotate, cover };
