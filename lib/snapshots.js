'use strict';
// Bản lưu toàn bộ ổ đĩa của một máy, và khôi phục cài đặt gốc. Máy phải tắt khi chép; đang chạy thì tự tắt rồi bật lại.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const C = require('./config');
const store = require('./store');
const inst = require('./instances');
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const DIR = path.join(C.DATA, 'snapshots'), MAX = 5, SPARE = 3 * 2 ** 30;
const list = store.load('snapshots', []); // {id, machine, name, at, size, keep}
const save = () => store.save('snapshots', list);
const dirOf = (s) => path.join(DIR, s.machine, s.id);
const avd = (id) => path.join(C.AVD_HOME, id + '.avd');
const rm = (p) => fs.promises.rm(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
const pub = ({ keep, ...s }) => ({ ...s, pin: !!keep.pin });
const of = (id) => list.filter((s) => s.machine === id).map(pub).reverse();
const find = (id, sid) => list.find((s) => s.machine === id && s.id === sid) || (() => { throw bad('Không tìm thấy bản lưu', 404); })();
// Tệp khóa và tệp tạm chỉ có nghĩa khi máy đang chạy.
const skip = (p) => !/\.lock$|[\\/](bootcompleted\.ini|tmpAdbCmds|snapshots|\.man)$/.test(p);
const copy = (a, b) => fs.promises.cp(a, b, { recursive: true, filter: skip, mode: fs.constants.COPYFILE_FICLONE });
async function size(p) { const s = await fs.promises.lstat(p); if (!s.isDirectory()) return s.blocks != null && !C.WIN ? s.blocks * 512 : s.size; let n = 0; for (const f of await fs.promises.readdir(p)) if (skip(path.join(p, f))) n += await size(path.join(p, f)); return n; }
async function room(n) { const s = await fs.promises.statfs(C.DATA), free = s.bavail * s.bsize; if (free < n + SPARE) throw bad(`Ổ đĩa máy chủ không đủ chỗ: cần khoảng ${((n + SPARE) / 1e9).toFixed(1).replace('.', ',')} GB, còn ${(free / 1e9).toFixed(1).replace('.', ',')} GB`, 409); }

async function create(id, name) {
  inst.get(id); if (list.filter((s) => s.machine === id).length >= MAX) throw bad(`Mỗi máy giữ tối đa ${MAX} bản lưu. Hãy xóa bớt.`, 409);
  name = String(name || '').replace(/[\x00-\x1f]/g, '').trim().slice(0, 60); if (!name) throw bad('Đặt tên cho bản lưu');
  await room(await size(avd(id)).catch(() => 0));
  inst.offline(id, 'Đang lưu bản sao', async () => {
    const s = { id: 's_' + crypto.randomBytes(5).toString('hex'), machine: id, name, at: Date.now() }, d = dirOf(s);
    try { await room(await size(avd(id))); await fs.promises.mkdir(path.dirname(d), { recursive: true, mode: 0o700 }); await copy(avd(id), d); s.size = await size(d); s.keep = inst.diskState(id); list.push(s); save(); } catch (e) { await rm(d); throw e; }
  });
}
async function restore(id, sid) {
  const s = find(id, sid); await room(s.size);
  inst.offline(id, 'Đang khôi phục bản lưu', async () => { const n = avd(id) + '.new'; await rm(n); try { await copy(dirOf(s), n); } catch (e) { await rm(n); throw e; } await rm(avd(id)); await fs.promises.rename(n, avd(id)); inst.diskState(id, s.keep); });
}
const factory = (id) => inst.offline(id, 'Đang khôi phục cài đặt gốc', async () => { await rm(avd(id)); inst.diskState(id, {}); });
async function remove(id, sid) { const s = find(id, sid); if (inst.busy(id)) throw bad('Máy đang xử lý, chờ xong rồi thử lại', 409); list.splice(list.indexOf(s), 1); save(); await rm(dirOf(s)); }
async function forget(id) { for (let k = list.length; k--;) if (list[k].machine === id) list.splice(k, 1); save(); await rm(path.join(DIR, id)); }
// Mất điện giữa chừng: hoàn tất bước đổi thư mục, bỏ các bản chép dở.
function recover() {
  for (const n of fs.readdirSync(C.AVD_HOME).filter((x) => /^ac_[0-9a-f]{10}\.avd\.new$/.test(x))) { const p = path.join(C.AVD_HOME, n), to = p.slice(0, -4); if (fs.existsSync(to)) fs.rmSync(p, { recursive: true, force: true }); else fs.renameSync(p, to); }
  if (!fs.existsSync(DIR)) return;
  for (const m of fs.readdirSync(DIR)) for (const s of fs.readdirSync(path.join(DIR, m))) if (!list.some((x) => x.machine === m && x.id === s)) fs.rmSync(path.join(DIR, m, s), { recursive: true, force: true });
}
module.exports = { of, create, restore, factory, remove, forget, recover };
