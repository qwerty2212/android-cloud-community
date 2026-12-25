'use strict';
// Vân tay ảo. Android che đen các màn hình nhập mã PIN khi truyền hình (cờ SECURE), nên mã PIN được nhập trên web và máy chủ tự đi hết các bước.
const { emu, sh, bad } = require('./phone');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GOOD = '1', WRONG = '9', busy = new Set();
async function touch(serial, id, hold = 500) { await emu(serial, ['finger', 'touch', id]); await sleep(hold); await emu(serial, ['finger', 'remove']); }
const count = async (serial) => +((await sh(serial, 'dumpsys fingerprint')).match(/"count":(\d+)/) || [])[1] || 0;
const isPin = (p) => typeof p === 'string' && /^\d{4,16}$/.test(p);
// Mã PIN chỉ gồm chữ số (đã kiểm tra) nên đưa thẳng vào lệnh được. Lệnh luôn kết thúc bằng true để lỗi không kéo theo mã PIN vào nhật ký.
const verify = async (serial, pin) => /verified successfully/i.test(await sh(serial, `locksettings verify${pin ? ' --old ' + pin : ''} 2>&1; true`));
const secure = async (serial) => !await verify(serial, '');
const top = async (serial) => ((await sh(serial, 'dumpsys activity activities 2>/dev/null | grep -iE "(topResumedActivity|mResumedActivity|ResumedActivity)[=:]" | head -1; true')).match(/\s([\w.]+\/[\w.$]+)/) || [])[1] || '';
async function state(serial, saved) {
  const [n, locked] = await Promise.all([count(serial), secure(serial)]);
  return { count: n, pin: locked, saved: locked && !!saved && await verify(serial, saved) };
}
// Các nút ở hàng dưới cùng của màn hình giới thiệu; nút tiếp tục luôn nằm bên phải, ở mọi ngôn ngữ.
function nextButton(xml) {
  const box = (n) => (n.match(/bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/) || []).slice(1).map(Number), nodes = xml.match(/<node[^>]*>/g) || [];
  if (!nodes.length) return null;
  const w = box(nodes[0])[2], h = box(nodes[0])[3];
  const c = nodes.filter((n) => /class="android\.widget\.Button"/.test(n) && /clickable="true"/.test(n) && !/enabled="false"/.test(n)).map(box).filter((b) => b[1] > h / 2 && (b[0] + b[2]) / 2 > w / 2).sort((a, b) => b[3] - a[3] || b[0] - a[0])[0];
  return c ? [Math.round((c[0] + c[2]) / 2), Math.round((c[1] + c[3]) / 2)] : null;
}
const screenXml = (serial) => sh(serial, 'rm -f /data/local/tmp/ac.xml; uiautomator dump /data/local/tmp/ac.xml >/dev/null 2>&1; cat /data/local/tmp/ac.xml 2>/dev/null; true', { timeout: 20000 });
async function only(serial, f) {
  if (busy.has(serial)) throw bad('Máy đang xử lý vân tay, chờ xong rồi thử lại', 409);
  busy.add(serial); try { return await f(); } finally { busy.delete(serial); }
}
async function usePin(serial, pin, saved) {
  const locked = await secure(serial), p = pin || (locked ? saved : '');
  if (!isPin(p)) throw bad(locked ? 'Nhập mã PIN hiện tại của máy' : 'Mã PIN phải có 4 đến 16 chữ số');
  if (locked) { if (!await verify(serial, p)) throw bad(pin ? 'Mã PIN không đúng với mã đang dùng trong máy' : 'Mã PIN trong máy đã đổi, hãy nhập mã hiện tại', 409); } else {
    await sh(serial, `locksettings set-pin ${p} >/dev/null 2>&1; true`);
    if (!await verify(serial, p)) throw bad('Android không nhận mã PIN này. Hãy chọn mã khác, khó đoán hơn.', 409);
  }
  return p;
}
const typePin = (serial, p) => sh(serial, `input text ${p}; input keyevent 66`);
// Mở khóa máy; trả về false nếu vẫn khóa.
async function unlock(serial, p) {
  const locked = async () => /(isKeyguardShowing|mShowingLockscreen|KeyguardShowing)=true/i.test(await sh(serial, 'dumpsys window policy 2>/dev/null; dumpsys activity activities 2>/dev/null | grep -i KeyguardShowing; true'));
  await sh(serial, 'input keyevent 224'); if (!await locked()) return true;
  await sh(serial, 'wm dismiss-keyguard'); await sleep(1200); await typePin(serial, p);
  for (let k = 0; k < 16; k++) { await sleep(500); if (!await locked()) return true; } // máy vừa bật phản hồi chậm
  return false;
}
function add(serial, pin, saved, keep) {
  return only(serial, async () => {
    const before = await count(serial); if (before) throw bad('Máy đã có vân tay rồi. Bấm "Chạm đúng ngón" để dùng.', 409);
    const p = await usePin(serial, pin, saved); keep(p);
    if (!await unlock(serial, p)) throw bad('Chưa mở khóa được máy, hãy thử lại', 502);
    // Đóng lần đăng ký dở trước đó, nếu không Android quay lại đúng màn hình đang dở.
    await sh(serial, 'am force-stop com.android.settings; am start -a android.settings.FINGERPRINT_ENROLL >/dev/null 2>&1; true');
    let asked = 0, touches = 0;
    for (const until = Date.now() + 80e3; Date.now() < until;) {
      await sleep(700); const a = await top(serial);
      if (/ConfirmLock/i.test(a)) { if (asked++ < 3) { await sleep(500); await typePin(serial, p); await sleep(1200); } else break; } else if (/FindSensor|Enrolling/i.test(a)) {
        await touch(serial, GOOD, 400); if (++touches > 30) break;
        if (touches > 2 && await count(serial) > before) break;
      } else if (/Finish/i.test(a) || (touches && await count(serial) > before)) break;
      else if (/fingerprint|biometric/i.test(a)) {
        const b = nextButton(await screenXml(serial)), now = await top(serial); // màn hình có thể đã đổi trong lúc đọc
        if (now === a && b) await sh(serial, `input tap ${b[0]} ${b[1]}`); else if (now === a && touches) await touch(serial, GOOD, 400);
      }
    }
    const n = await count(serial); await sh(serial, 'input keyevent 3');
    if (n <= before) throw bad('Android chưa lưu được vân tay. Hãy thử lại.', 502);
    return { count: n, pin: true, saved: true };
  });
}
// Gỡ mã khóa màn hình thì Android xóa luôn mọi vân tay; sau đó đặt lại đúng mã cũ nếu cần giữ.
function reset(serial, pin, saved, keepPin) {
  return only(serial, async () => {
    if (!await secure(serial)) return { count: await count(serial), pin: false, saved: false };
    const p = await usePin(serial, pin, saved);
    await sh(serial, `locksettings clear --old ${p} >/dev/null 2>&1; true`);
    if (await secure(serial)) throw bad('Android không cho gỡ mã khóa của máy này', 502);
    let n; for (let k = 0; k < 10 && (n = await count(serial)); k++) await sleep(500);
    if (keepPin) { await sh(serial, `locksettings set-pin ${p} >/dev/null 2>&1; true`); if (!await verify(serial, p)) throw bad('Đã xóa vân tay nhưng chưa đặt lại được mã PIN. Máy đang không có mã khóa.', 502); }
    if (n) throw bad('Android vẫn giữ vân tay cũ', 502);
    return { count: 0, pin: !!keepPin, saved: !!keepPin, used: p };
  });
}
async function act(serial, action) {
  if (action === 'ok') return touch(serial, GOOD);
  if (action === 'wrong') return touch(serial, WRONG);
  throw bad('Thao tác không hợp lệ');
}
module.exports = { act, count, state, add, reset, unlock: (s, pin, saved) => only(s, async () => { const p = await usePin(s, pin, saved); if (!await unlock(s, p)) throw bad('Chưa mở khóa được máy', 502); return p; }), nextButton, isPin };
