import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
process.env.AC_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-'));
process.env.AC_TIMEZONE = 'Asia/Ho_Chi_Minh';
const require = createRequire(import.meta.url);
const proxy = require('../lib/proxy.js'), phone = require('../lib/phone.js'), gps = require('../lib/gps.js'), macros = require('../lib/macros.js');
const { Recorder, parsePoint } = await import('../public/tools.js');
test.after(() => { fs.rmSync(process.env.AC_DATA, { recursive: true, force: true }); setImmediate(() => process.exit()); });
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));

test('số điện thoại', () => {
  for (const [a, b] of [['0912 345 678', '+84912345678'], ['84912345678', '+84912345678'], ['+1 (650) 555-1212', '+16505551212'], ['0084912345678', '+84912345678']]) assert.equal(phone.phoneNumber(a), b);
  assert.equal(phone.dialable('+84912345678'), '0912345678'); assert.equal(phone.dialable('+16505551212'), '0016505551212');
  assert.equal(phone.phoneNumber('9029', { short: true }), '9029');
  for (const x of ['', 'abc', "09'; reboot", '9029']) assert.throws(() => phone.phoneNumber(x));
});
test('đọc tin nhắn nhiều dòng, có dấu phẩy', () => {
  const r = phone.parseSms('Row: 0 _id=2, address=+84987, type=2, date=5, body=dòng 1\nRow lạ, x=1\nRow: 1 _id=1, address=9029, type=1, date=4, body=OTP, 123');
  assert.deepEqual(r.map((m) => [m.id, m.out, m.body]), [[2, true, 'dòng 1\nRow lạ, x=1'], [1, false, 'OTP, 123']]);
});
test('proxy: phân tích và che mật khẩu', () => {
  const p = proxy.parse('1.2.3.4:8080:ten:mat@khau'); assert.deepEqual([p.type, p.host, p.port, p.user, p.pass], ['http', '1.2.3.4', 8080, 'ten', 'mat@khau']);
  assert.ok(!proxy.label(proxy.parse('socks5://u:bimat@h.vn:1080')).includes('bimat')); assert.equal(proxy.parse(''), null);
  for (const x of ['ftp://a:1', 'http://a', 'http://a:99999', 'http://a b:80']) assert.throws(() => proxy.parse(x));
});
for (const type of ['socks5', 'http']) test('proxy trung gian qua ' + type + ' có mật khẩu', async () => {
  const web = http.createServer((q, r) => r.end('web:' + q.url)), wp = await listen(web); let seen = [];
  const up = net.createServer((c) => { c.on('error', () => {}); let st = 0; const go = (h, p, ok) => { seen.push(h + ':' + p); const o = net.connect(wp, '127.0.0.1', () => { c.write(ok); c.pipe(o); o.pipe(c); }); o.on('error', () => {}); };
    c.on('data', (d) => {
      if (type === 'http') { if (st) return; st = 1; c.removeAllListeners('data'); const s = d.toString(); if (!s.includes('Basic ' + Buffer.from('u:p').toString('base64'))) return c.end('HTTP/1.1 407 x\r\n\r\n'); const m = s.match(/CONNECT (\S+):(\d+)/); return go(m[1], m[2], 'HTTP/1.1 200 ok\r\n\r\n'); }
      if (st === 0) { st = 1; return c.write(Buffer.from([5, 2])); } if (st === 1) { st = 2; const ok = d.equals(Buffer.from([1, 1, 117, 1, 112])); return c.write(Buffer.from([1, ok ? 0 : 1])); }
      if (st === 2) { st = 3; c.removeAllListeners('data'); go(d[3] === 3 ? d.subarray(5, 5 + d[4]).toString() : [...d.subarray(4, 8)].join('.'), d.readUInt16BE(d.length - 2), Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0])); }
    }); }), pp = await listen(up);
  let cfg = { ...proxy.parse(`${type}://u:p@127.0.0.1:${pp}`), lan: true }; const r = new proxy.Relay(() => cfg), rp = await r.listen(0);
  const get = (host) => new Promise((ok, no) => http.get({ port: rp, host: '127.0.0.1', path: `http://${host}/a?b=1`, headers: { host }, agent: false }, (a) => { let b = ''; a.on('data', (d) => { b += d; }); a.on('end', () => ok([a.statusCode, b])); }).on('error', no));
  assert.deepEqual(await get('vidu.vn'), [200, 'web:/a?b=1']); assert.deepEqual(seen, ['vidu.vn:80']);
  const via = await new Promise((ok) => { const c = net.connect(rp, '127.0.0.1', () => c.write('CONNECT 9.9.9.9:443 HTTP/1.1\r\n\r\n')); let b = ''; c.on('data', (d) => { b += d; if (b.endsWith('\r\n\r\n') && !b.includes('web')) c.write('GET /t HTTP/1.0\r\n\r\n'); if (b.includes('web:')) { c.destroy(); ok(b); } }); });
  assert.match(via, /200 Connection[\s\S]*web:\/t/); assert.equal(seen[1], '9.9.9.9:443');
  cfg = { ...proxy.parse(`${type}://u:sai@127.0.0.1:${pp}`), lan: true }; const bad = await get('vidu.vn'); assert.equal(bad[0], 502); assert.match(r.lastError, /mật khẩu/); assert.equal(seen.length, 2, 'proxy lỗi thì không được đi thẳng');
  r.close(); up.close(); web.close(); web.closeAllConnections();
});
test('GPS: nội suy lộ trình và đọc tọa độ', () => {
  const a = { lat: 21, lon: 105 }, b = { lat: 21.01, lon: 105 }, d = gps.dist(a, b); assert.ok(Math.abs(d - 1112) < 2);
  const m = gps.along([a, b], d / 2); assert.ok(Math.abs(m.lat - 21.005) < 1e-6 && !m.done); assert.ok(gps.along([a, b], d + 1).done);
  assert.deepEqual(parsePoint('https://www.google.com/maps/place/X/@21.0285,105.8542,17z'), { lat: 21.0285, lon: 105.8542 }); assert.equal(parsePoint('95, 10'), null); assert.throws(() => gps.point({ lat: null, lon: 1 }));
});
test('kịch bản: kiểm tra đầu vào và giờ Việt Nam', () => {
  const ok = macros.clean({ name: 'a', steps: [{ t: 'tap', x: 0.5, y: 0.5, thua: 1 }, { t: 'app', pkg: 'com.android.chrome' }] }); assert.deepEqual(ok.steps[0], { t: 'tap', x: 0.5, y: 0.5, ms: 0 });
  for (const s of [{ t: 'app', pkg: 'a;reboot' }, { t: 'tap', x: 2, y: 0 }, { t: 'constructor' }, { t: 'key', key: 'toString' }, { t: 'url', url: 'file:///x' }, null]) assert.throws(() => macros.clean({ name: 'a', steps: [s] }));
  assert.deepEqual([...macros.mainSize('  Display: mDisplayId=12 (x)\n init=472x1024 cur=472x1024\n  Display: mDisplayId=0 (organized)\n init=720x1560 cur=1560x720')].slice(1), ['1560', '720']);
  assert.deepEqual(macros.clock(new Date('2026-12-24T17:30:00Z')), { day: 5, time: '00:30' });
});
test('ghi thao tác thành bước', () => {
  let t = 0; const out = [], r = new Recorder((s) => out.push(s), () => t);
  t = 1000; r.touch(0, 0, 0.5, 0.5); t = 1080; r.touch(1, 0, 0.5, 0.5); r.type('a'); r.type('b'); t = 3080; r.touch(0, 0, 0.5, 0.8); t = 3380; r.touch(1, 0, 0.5, 0.2);
  assert.deepEqual(out, [{ t: 'wait', sec: 1 }, { t: 'tap', x: 0.5, y: 0.5, ms: 0 }, { t: 'text', text: 'ab' }, { t: 'wait', sec: 2 }, { t: 'swipe', x: 0.5, y: 0.8, x2: 0.5, y2: 0.2, ms: 300 }]);
});
test('nhận phiên bản Android mới từ dữ liệu của Google', () => {
  const v = require('../lib/versions.js'), P = (path, { ch = 0, size = 2e9, emu = '37.4.0' } = {}) => { const [a, b, c] = emu.split('.'); return `<remotePackage path="${path}"><revision><major>1</major></revision><dependencies><dependency path="emulator"><min-revision><major>${a}</major><minor>${b}</minor><micro>${c}</micro></min-revision></dependency></dependencies><channelRef ref="channel-${ch}"/><archives><archive><complete>\n<size>${size}</size></complete></archive></archives></remotePackage>`; };
  const G = 'google_apis_playstore', l = v.parse([`android-38.0-beta1;${G}_ps16k;x86_64`, `android-38.0-beta2;${G}_ps16k;x86_64`, `android-37.0-beta3;${G};x86_64`, `android-37.0;${G};x86_64`, `android-37.0;${G}_ps16k;x86_64`, `android-39.0;${G}_ps16k;x86_64`, `android-36-ext19;${G};x86_64`, `android-canary-20261209;${G}_ps16k;x86_64`, `android-40.0;${G};x86_64 & calc`, `android-27;${G};x86`].map((x) => P('system-images;' + x)).join('') + P(`system-images;android-41.0;${G};x86_64`, { ch: 3 }));
  assert.deepEqual(l.map((x) => [x.api, x.name, x.pkg.includes('ps16k')]), [['39.0', 'Android 19', true], ['38.0-beta2', 'Android 18 thử nghiệm 2', true], ['37.0', 'Android 17', false], ['27', 'Android 8.1', false]]);
  assert.equal(l[0].emulator, '37.4.0'); assert.ok(v.cmp('37.10.1', '37.9.9') > 0);
  assert.equal(v.parseEmulator(P('emulator').replace('<major>1<', '<major>38<') + P('emulator', { ch: 2 }).replace('<major>1<', '<major>39<')), '38.0.0');
});
test('dọn rác chỉ đụng tới tệp cũ và máy đã xóa', async () => {
  const c = require('../lib/clean.js'), D = process.env.AC_DATA, w = (p, age = 0) => { p = path.join(D, p); fs.writeFileSync(p, 'x'.repeat(5000)); if (age) fs.utimesSync(p, new Date(Date.now() - age), new Date(Date.now() - age)); return p; };
  const oldF = w('tmp/a', 9 * 3600e3), newF = w('tmp/b'), log = w('logs/ac_0123456789.log'), other = w('logs/ghi-chu.txt');
  assert.deepEqual(c.host().items.filter((x) => x.safe && x.id !== 'sdk').map((x) => x.id), ['tmp', 'logs']);
  await c.cleanHost(['tmp', 'logs', '../..', 'image:999']); assert.deepEqual([oldF, newF, log, other].map((f) => fs.existsSync(f)), [false, true, false, true]);
  await assert.rejects(c.cleanHost([]));
});
test('tiến trình khởi động luôn tăng và không báo xong sớm', () => {
  const { progress } = require('../lib/instances.js'); let last = -1;
  for (const [step, from, to] of [[0, 0, 4], [1, 4, 90], [2, 90, 300]]) for (let t = from; t <= to; t++) { const p = progress({ bootMs: 40000 }, { startedAt: 0, step, stepAt: step ? from * 1000 : undefined }, t * 1000).percent; assert.ok(p >= last && p <= 99, [step, t, p, last].join()); last = p; }
  assert.equal(progress({}, { startedAt: 0 }, 0).usual, null);
});
test('tự chỉnh chất lượng theo mạng', async () => {
  const { Auto } = await import('../public/player.js'); const a = new Auto(2); a.changed = 0;
  assert.equal(a.slow(1000), false); assert.equal(a.slow(5000), false); assert.equal(a.slow(25e3), false); assert.equal(a.i, 2); // lác đác thì giữ nguyên
  assert.equal(a.slow(26e3), false); assert.equal(a.slow(27e3), true); assert.equal(a.i, 1);
  assert.equal(a.tick(60e3), false); assert.equal(a.tick(88e3), true); assert.equal(a.i, 2); assert.equal(a.tick(9e6), false);
  for (const t of [93e3, 94e3, 95e3]) a.slow(t); assert.equal(a.i, 1); assert.equal(a.wait, 120e3); assert.equal(a.tick(160e3), false);
  for (const t of [200e3, 201e3, 202e3, 210e3, 211e3, 212e3]) a.slow(t); assert.equal(a.i, 0);
});
test('ẩn trang thì ngừng hình, tắt tiếng thì không gửi tiếng', () => {
  const { Session } = require('../lib/stream.js'), out = [], ctl = [], s = new Session('x', { readyState: 1, send: (m) => out.push(m) }, new URLSearchParams('kbps=1000')); s.control = { write: (b) => ctl.push(b[0]) };
  const f = (key) => ({ key, raw: Buffer.alloc(1000) }), vid = () => out.filter((m) => Buffer.isBuffer(m)).length, say = (o) => s.input(JSON.stringify(o), false);
  s.video(f(true)); assert.equal(vid(), 1); say({ hold: true }); s.video(f(false)); s.video(f(true)); assert.equal(vid(), 1); assert.deepEqual(ctl, []);
  say({ hold: false }); assert.deepEqual(ctl, [17]); s.video(f(false)); assert.equal(vid(), 1); s.video(f(true)); s.video(f(false)); assert.equal(vid(), 3);
  for (let k = 0; k < 400; k++) s.video(f(false)); assert.ok(s.waitKey); assert.ok(out.some((m) => typeof m === 'string' && m.includes('slow')));
  assert.equal(s.sound, false); say({ sound: true }); assert.equal(s.sound, true);
});

test('cách ly: không dùng proxy trung gian làm đường vào mạng nội bộ', async () => {
  for (const ip of ['10.0.2.2', '127.0.0.1', '192.168.1.1', '172.20.0.1', '169.254.1.1', '100.64.0.1', '0.0.0.0', '255.255.255.255', '::1', '::ffff:127.0.0.1', 'fe80::1', 'fd00::1', '2002:7f00:1::']) assert.equal(proxy.isPublic(ip), false, ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.equal(proxy.isPublic(ip), true, ip);
  await assert.rejects(proxy.testProxy(proxy.parse('http://127.0.0.1:22')), /mạng nội bộ/); await assert.rejects(proxy.testProxy(proxy.parse('http://localhost:22')), /mạng nội bộ/);
  const http = await import('node:http'), web = http.createServer((q, s) => s.end('mật')); await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const r = new proxy.Relay(() => null), port = await r.listen(0);
  const get = (h) => new Promise((res) => http.get({ host: '127.0.0.1', port, path: `http://127.0.0.1:${web.address().port}/`, headers: h, agent: false }, (a) => { a.resume(); res(a.statusCode); }));
  const con = (h) => new Promise((res) => http.request({ host: '127.0.0.1', port, method: 'CONNECT', path: `127.0.0.1:${web.address().port}`, headers: h, agent: false }).on('connect', (a, s) => { s.destroy(); res(a.statusCode); }).end());
  assert.deepEqual([await get({}), await con({})], [502, 502]);
  r.close(); web.close();
});
test('vân tay: chọn đúng nút tiếp tục, chỉ nhận mã PIN là số', () => {
  const F = require('../lib/finger.js'), n = (c, b, x = '') => `<node class="${c}" clickable="true" enabled="true" ${x} bounds="${b}" />`, root = '<node class="android.widget.FrameLayout" clickable="false" bounds="[0,0][720,1680]" />', B = 'android.widget.Button';
  assert.deepEqual(F.nextButton(root + n(B, '[35,1533][232,1617]') + n(B, '[531,1533][685,1617]')), [608, 1575]);
  assert.equal(F.nextButton(root + n(B, '[14,1533][212,1617]')), null); assert.equal(F.nextButton(''), null); // chỉ có nút bỏ qua bên trái thì không bấm
  for (const p of ['1234', '0000000000000000']) assert.ok(F.isPin(p)); for (const p of ['123', '12a4', '1234;reboot', '1234\n', '', null, 1234]) assert.ok(!F.isPin(p), String(p));
});
