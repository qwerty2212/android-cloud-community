'use strict';
// Danh sách bản Android: gốc trong catalog.js, cộng các bản Google công bố thêm sau này.
const fs = require('fs');
const path = require('path');
const C = require('./config');
const store = require('./store');
const { VERSIONS: BASE } = require('./catalog');

const REPO = 'https://dl.google.com/android/repository/';
const PKG = /^system-images;android-(\d+(?:\.\d+)?)(?:-beta(\d+))?;google_apis_playstore(_ps16k)?;(x86_64|x86)$/;
const OLD = { 24: '7.0', 25: '7.1', 26: '8.0', 27: '8.1', 28: '9', 29: '10', 30: '11', 31: '12', 32: '12L', 33: '13', 34: '14', 35: '15' };
const saved = store.load('versions', { list: [], feed: 5, checked: 0, emulator: null });
let error = null;

const cmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
// Từ API 36, số Android = API - 20 (36 là Android 16, 37 là 17, 38 là 18).
const nameOf = (lv, beta) => {
  const [maj, min] = lv.split('.'), n = OLD[maj] ? `Android ${OLD[maj]}` : `Android ${maj - 20}${+min ? ` (${lv})` : ''}`;
  return beta ? `${n} thử nghiệm ${beta}` : n;
};
const rev = (x) => (x ? ['major', 'minor', 'micro'].map((k) => (x.match(new RegExp(`<${k}>(\\d+)<`)) || [])[1] || 0).join('.') : null);
const packages = (xml) => xml.match(/<remotePackage [\s\S]*?<\/remotePackage>/g) || [];

function parse(xml) {
  const best = new Map();
  for (const p of packages(xml)) {
    const pkg = (p.match(/ path="([^"]+)"/) || [])[1] || '', m = pkg.match(PKG);
    if (!m || !/channelRef ref="channel-0"/.test(p)) continue; // bỏ bản dựng hằng ngày và bản mở rộng
    const [, lv, beta, ps16, abi] = m, api = beta ? `${lv}-beta${beta}` : lv;
    const size = Math.round((+(p.match(/<complete>\s*<size>(\d+)/) || [])[1] || 0) / 1e6);
    const v = { api, name: nameOf(lv, beta), size, pkg, lv, beta: +beta || 0, emulator: rev((p.match(/path="emulator">([\s\S]*?)<\/dependency>/) || [])[1]) };
    const score = (abi === 'x86_64' ? 2 : 0) + (ps16 ? 0 : 1), old = best.get(api);
    if (!old || score > old.score) best.set(api, { ...v, score });
  }
  const all = [...best.values()];
  return all.filter((v) => !v.beta || !all.some((o) => o.lv === v.lv && (!o.beta || o.beta > v.beta))) // chỉ giữ bản thử nghiệm mới nhất, và khi chưa có bản chính thức
    .sort((a, b) => cmp(b.lv, a.lv)).map(({ score, lv, beta, ...v }) => ({ ...v, ...(beta ? { beta: true } : {}) }));
}
const parseEmulator = (xml) => packages(xml).filter((p) => / path="emulator"/.test(p) && /ref="channel-0"/.test(p)).map((p) => rev(p.match(/<revision>[\s\S]*?<\/revision>/)[0])).sort(cmp).pop() || null;

const valid = (v) => v && PKG.test(v.pkg) && typeof v.name === 'string';
const isInstalled = (pkg) => ['system.img', 'package.xml'].every((f) => fs.existsSync(path.join(C.SDK, ...pkg.split(';'), f)));
// Bản Google đã gỡ vẫn được giữ nếu còn trên máy chủ, để máy cũ tiếp tục chạy.
function all() {
  const l = saved.list.filter(valid); if (!l.length) return BASE;
  const extra = [...BASE, ...(saved.past || []).filter(valid)].filter((v, i, a) => !l.some((x) => x.api === v.api) && a.findIndex((x) => x.api === v.api) === i && isInstalled(v.pkg));
  return [...l, ...extra].sort((a, b) => cmp(b.api.split('-')[0], a.api.split('-')[0]));
}
const find = (api) => all().find((v) => v.api === api);
const emulator = () => { try { return fs.readFileSync(path.join(C.SDK, 'emulator', 'source.properties'), 'utf8').match(/Pkg\.Revision=([\d.]+)/)[1]; } catch { return null; } };
const needsEmulator = (v) => !!(v.emulator && emulator() && cmp(v.emulator, emulator()) > 0);

const get = async (u) => { const r = await fetch(REPO + u, { signal: AbortSignal.timeout(30000) }); return r.ok ? r.text() : r.status === 404 ? null : Promise.reject(new Error('Google trả mã ' + r.status)); };
let busy = null;
function check() { // trả về các bản vừa xuất hiện
  return (busy ||= (async () => {
    try {
      let n = saved.feed, xml = await get(`sys-img/google_apis_playstore/sys-img2-${n}.xml`);
      for (;;) { const next = await get(`sys-img/google_apis_playstore/sys-img2-${n + 1}.xml`); if (!next) break; xml = next; n++; } // Google tăng số này khi đổi định dạng
      const list = xml ? parse(xml) : []; if (list.length < 5) throw new Error('Danh sách của Google có định dạng lạ');
      const before = all(), added = list.filter((v) => !before.some((o) => o.api === v.api));
      saved.past = [...saved.list, ...(saved.past || [])].filter((v, i, a) => !list.some((x) => x.api === v.api) && a.findIndex((x) => x.api === v.api) === i);
      const tools = await get('repository2-3.xml').catch(() => null);
      Object.assign(saved, { list, feed: n, checked: Date.now(), emulator: (tools && parseEmulator(tools)) || saved.emulator });
      store.save('versions', saved); error = null; return added;
    } catch (e) { error = e.name === 'TimeoutError' || e.message === 'fetch failed' ? 'Không kết nối được tới Google' : e.message; throw Object.assign(new Error(error), { status: 502 }); } finally { busy = null; }
  })());
}
const begin = () => { const go = () => { if (Date.now() - saved.checked > 24 * 3600e3) check().catch((e) => console.error('Kiểm tra bản Android mới:', e.message)); }; go(); setInterval(go, 3600e3).unref(); };
const status = () => { const e = emulator(); return { checked: saved.checked, error, emulator: e, emulatorNew: e && saved.emulator && cmp(saved.emulator, e) > 0 ? saved.emulator : null }; };
module.exports = { all, find, check, begin, status, needsEmulator, isInstalled, parse, parseEmulator, nameOf, cmp };
