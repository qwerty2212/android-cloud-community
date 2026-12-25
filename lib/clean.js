'use strict';
// Dọn rác. Mọi mục đều do máy chủ tự tính lại, trình duyệt chỉ gửi mã mục.
const fs = require('fs');
const path = require('path');
const C = require('./config');
const sdk = require('./sdk');
const versions = require('./versions');
const inst = require('./instances');
const { sh, bad } = require('./phone');

function size(p) { // dung lượng thật trên đĩa, không đi theo liên kết
  let s; try { s = fs.lstatSync(p); } catch { return 0; }
  if (!s.isDirectory()) return s.blocks != null && !C.WIN ? s.blocks * 512 : s.size;
  let n = 0; try { for (const f of fs.readdirSync(p)) n += size(path.join(p, f)); } catch {} return n;
}
const ls = (d) => { try { return fs.readdirSync(d).map((f) => path.join(d, f)); } catch { return []; } };
const old = (p, h) => { try { return Date.now() - fs.lstatSync(p).mtimeMs > h * 3600e3; } catch { return false; } };
const busy = () => sdk.job()?.state === 'running';

function items() {
  const ids = new Set(inst.all().map((i) => i.id)), used = new Set(inst.all().map((i) => i.api)), out = [];
  const add = (id, label, note, files, safe) => { const n = files.reduce((s, f) => s + size(f), 0); if (n > 0) out.push({ id, label, note, size: n, safe, files }); };
  add('tmp', 'Tệp tải lên dở dang', '', ls(C.TMP).filter((f) => old(f, 6)), true);
  add('logs', 'Nhật ký của máy đã xóa', '', ls(C.LOGS).filter((f) => { const id = path.basename(f).match(/^(ac_[a-f0-9]{10})\./); return id && !ids.has(id[1]); }), true);
  if (!busy()) {
    add('sdk', 'Tệp cài đặt Android còn sót', '', ['.temp', '.downloadIntermediates'].map((d) => path.join(C.SDK, d)).flatMap(ls), true);
    for (const v of versions.all()) if (!used.has(v.api) && versions.isInstalled(v.pkg)) add('image:' + v.api, `Bản ${v.name}`, 'Chưa máy nào dùng. Cần thì tải lại được.', [sdk.imageDir(v.pkg)], false);
  }
  return out;
}
function host() {
  const s = fs.statfsSync(C.DATA);
  return { free: s.bavail * s.bsize, total: s.blocks * s.bsize, items: items().map(({ files, ...x }) => x), machines: inst.all().map((i) => ({ id: i.id, name: i.name, size: size(path.join(C.AVD_HOME, i.id + '.avd')) })) };
}
async function cleanHost(ids) {
  if (!Array.isArray(ids) || !ids.length) throw bad('Chưa chọn mục nào');
  const pick = items().filter((x) => ids.includes(x.id)); let freed = 0;
  for (const x of pick) for (const f of x.files) { await fs.promises.rm(f, { recursive: true, force: true }); freed += x.id.startsWith('image:') ? x.size : 0; }
  for (const x of pick) if (!x.id.startsWith('image:')) freed += x.size;
  return { freed };
}

/* ---------- trong máy ảo ---------- */
async function guest(serial) {
  const [df, mem] = await Promise.all([sh(serial, 'df -k /data | tail -1'), sh(serial, 'cat /proc/meminfo')]);
  const d = df.trim().split(/\s+/), m = (k) => +(mem.match(new RegExp('^' + k + ':\\s+(\\d+)', 'm')) || [])[1] * 1024;
  return { total: d[1] * 1024, free: d[3] * 1024, ramTotal: m('MemTotal'), ramFree: m('MemAvailable') };
}
async function cleanGuest(serial, b) {
  if (!b.cache && !b.ram) throw bad('Chưa chọn mục nào');
  const a = await guest(serial);
  // trim-caches chỉ xóa thư mục cache của ứng dụng, không đụng dữ liệu, tài khoản hay ảnh.
  if (b.cache) { await sh(serial, 'pm trim-caches 999999999999', { timeout: 120000 }); }
  if (b.ram) await sh(serial, 'am kill-all');
  const c = await guest(serial);
  return { disk: Math.max(0, c.free - a.free), ram: Math.max(0, c.ramFree - a.ramFree), now: c };
}
module.exports = { host, cleanHost, guest, cleanGuest, size };
