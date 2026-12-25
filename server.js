'use strict';
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const { pipeline } = require('stream/promises');
const { WebSocketServer } = require('ws');
const C = require('./lib/config');
const auth = require('./lib/auth');
const sdk = require('./lib/sdk');
const inst = require('./lib/instances');
const stream = require('./lib/stream');
const { DEVICES, fullName } = require('./lib/catalog');
const versions = require('./lib/versions');
const clean = require('./lib/clean');
const phone = require('./lib/phone');
const finger = require('./lib/finger');
const proxy = require('./lib/proxy');
const macros = require('./lib/macros');
const snapshots = require('./lib/snapshots');

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  });
  next();
});
// Trang quản trị chỉ phát cho người đã đăng nhập; chưa đăng nhập thì đăng nhập xong sẽ quay lại.
app.use('/admin', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (auth.who(req)) next(); else if (/\.js$/i.test(req.path)) res.status(403).end(); else res.redirect('/?quan-tri');
}, express.static(path.join(__dirname, 'admin'), { cacheControl: false }));
app.use(express.static(path.join(__dirname, 'public'), { cacheControl: true, maxAge: 0 }));

const api = express.Router();
const wrap = (f) => async (req, res) => { const r = await f(req, res); if (!res.headersSent) res.json(r === undefined ? { ok: true } : r); };
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET' && !auth.sameOrigin(req)) return res.status(403).json({ error: 'Nguồn yêu cầu không hợp lệ' });
  next();
});
api.use(express.json({ limit: '256kb' }));
api.get('/session', wrap((req) => ({ ok: auth.who(req), setup: auth.needsSetup() })));
api.post('/login', wrap((req, res) => auth.login(req, res)));
api.post('/setup', wrap((req, res) => auth.setup(req, res)));
api.use((req, res, next) => { if (auth.who(req)) next(); else res.status(401).json({ error: 'Cần đăng nhập' }); });
api.post('/logout', wrap((req, res) => auth.logout(req, res)));
api.post('/password', wrap((req) => auth.change(req)));
api.use('/instances/:id', (req, res, next) => { inst.get(req.params.id); next(); }); // mã máy lạ thì báo lỗi ngay

api.get('/instances/:id/info', wrap(async (req) => ({ ...await inst.details(req.params.id), diskUsed: clean.size(path.join(C.AVD_HOME, req.params.id + '.avd')) })));

let accel = null;
api.get('/state', wrap(() => ({
  instances: inst.all().map((i) => ({ ...i, macro: macros.status(i.id) })), job: sdk.job(), accel,
  host: { ramTotal: os.totalmem(), ramFree: os.freemem(), cpus: os.cpus().length, maxRunning: C.MAX_RUNNING },
})));
api.get('/catalog', wrap(() => ({ versions: sdk.versions(), devices: DEVICES.map((d) => ({ ...d, full: fullName(d) })), update: versions.status() })));
api.post('/images/:api', wrap((req) => {
  if (req.body.acceptLicense !== true) throw Object.assign(new Error('Cần đồng ý giấy phép Android SDK'), { status: 400 });
  sdk.installImage(req.params.api, inst.anyActive());
}));
api.post('/versions/check', wrap(async () => ({ added: (await versions.check()).map((v) => v.name) })));
api.post('/emulator/update', wrap((req) => {
  if (req.body.acceptLicense !== true) throw Object.assign(new Error('Cần đồng ý giấy phép Android SDK'), { status: 400 });
  sdk.updateEmulator(inst.anyActive());
}));
api.get('/clean', wrap(() => clean.host()));
api.post('/clean', wrap((req) => clean.cleanHost(req.body.items)));
api.post('/instances', wrap((req) => inst.create(req.body || {})));
api.patch('/instances/:id', wrap((req) => inst.update(req.params.id, req.body || {})));
api.delete('/instances/:id', wrap(async (req) => { await inst.remove(req.params.id); await snapshots.forget(req.params.id); macros.forget(req.params.id); }));
api.post('/instances/:id/start', wrap((req) => inst.start(req.params.id)));
api.post('/instances/:id/reset', wrap((req) => inst.start(req.params.id, { wipe: true })));
api.post('/instances/:id/stop', wrap(async (req) => { inst.get(req.params.id); macros.stop(req.params.id); stream.closeFor(req.params.id); await inst.stop(req.params.id); }));
api.post('/instances/:id/kill', wrap(async (req) => { inst.get(req.params.id); macros.stop(req.params.id); stream.closeFor(req.params.id); await inst.kill(req.params.id); }));

const dirty = (req) => { macros.stop(req.params.id); stream.closeFor(req.params.id); };
api.get('/instances/:id/snapshots', wrap((req) => ({ snapshots: snapshots.of(req.params.id) })));
api.post('/instances/:id/snapshots', wrap(async (req) => { await snapshots.create(req.params.id, req.body.name); dirty(req); }));
api.post('/instances/:id/snapshots/:sid/restore', wrap(async (req) => { await snapshots.restore(req.params.id, req.params.sid); dirty(req); }));
api.delete('/instances/:id/snapshots/:sid', wrap((req) => snapshots.remove(req.params.id, req.params.sid)));
api.post('/instances/:id/factory', wrap((req) => { snapshots.factory(req.params.id); dirty(req); }));
const running = (id) => { inst.get(id); if (inst.stateOf(id) !== 'running') throw Object.assign(new Error('Máy chưa chạy'), { status: 409 }); return inst.serialOf(id); };
const dev = (f) => wrap((req) => f(running(req.params.id), req.body || {}, req.params.id));
api.post('/instances/:id/location', dev((s, b, id) => inst.locate(id, b)));
api.post('/instances/:id/route', dev((s, b, id) => inst.route(id, b)));
api.delete('/instances/:id/route', wrap((req) => inst.stopRoute(req.params.id)));
api.get('/instances/:id/phone', dev((s) => phone.history(s)));
api.post('/instances/:id/call', dev((s, b) => phone.call(s, b.action, b.number)));
api.post('/instances/:id/sms', dev((s, b) => (b.outgoing ? phone.smsOut : phone.smsIn)(s, b.number, b.text)));
api.get('/instances/:id/screen', dev((s) => phone.screenInfo(s)));
api.post('/instances/:id/screen', dev(async (s, b, id) => { if (inst.get(id).fold === 'closed') throw bad('Hãy mở máy ra trước khi đổi kích thước màn hình', 409); await phone.screen(s, b); return phone.screenInfo(s); }));
api.post('/instances/:id/rotate', dev(async (s, b) => { await phone.rotate(s, b.mode); }));
api.get('/instances/:id/clean', dev((s) => clean.guest(s)));
api.post('/instances/:id/clean', dev((s, b) => clean.cleanGuest(s, b)));
api.get('/instances/:id/animations', dev(async (s) => ({ on: await phone.animations(s) })));
api.post('/instances/:id/animations', dev((s, b) => phone.setAnimations(s, b.on === true)));
api.post('/instances/:id/fold', dev((s, b, id) => inst.fold(id, b.posture)));
api.get('/instances/:id/finger', dev((s, b, id) => inst.fingerState(id)));
api.post('/instances/:id/finger/add', dev((s, b, id) => inst.fingerAdd(id, String(b.pin || ''))));
api.post('/instances/:id/finger/unlock', dev((s, b, id) => inst.fingerUnlock(id, String(b.pin || ''))));
api.post('/instances/:id/finger/reset', dev((s, b, id) => inst.fingerReset(id, String(b.pin || ''), b.keepPin !== false)));
api.post('/instances/:id/finger', dev((s, b) => finger.act(s, b.action)));
api.post('/proxy-test', wrap(async (req) => {
  const i = req.body.instance && inst.get(req.body.instance), p = proxy.parse(i ? i.proxy : req.body.proxy);
  if (!p) throw Object.assign(new Error('Chưa nhập proxy'), { status: 400 });
  p.lan = true; // chủ máy chủ được dùng proxy trong mạng nội bộ của mình
  try { return { ip: await proxy.testProxy(p) }; } catch (e) { throw Object.assign(new Error(e.message), { status: 502 }); }
}));
api.get('/macros', wrap(() => ({ macros: macros.all(), timezone: macros.timezone })));
api.post('/macros', wrap((req) => macros.create(req.body || {})));
api.patch('/macros/:id', wrap((req) => macros.update(req.params.id, req.body || {})));
api.delete('/macros/:id', wrap((req) => macros.remove(req.params.id)));
api.post('/macros/:id/run', wrap((req) => macros.start(req.params.id, req.body.instance)));
api.post('/instances/:id/macro-stop', wrap((req) => { inst.get(req.params.id); macros.stop(req.params.id); }));

/* Tải tệp lên theo từng phần, để tệp lớn đi qua được các máy chủ trung gian giới hạn dung lượng mỗi yêu cầu. */
const uploads = new Map(); // id -> {file, name, size, got, at, busy}
const MAX_FILE = 4 * 2 ** 30;
const drop = (id) => { const u = uploads.get(id); uploads.delete(id); if (u) fs.rm(u.file, { force: true }, () => {}); };
for (const f of fs.readdirSync(C.TMP)) fs.rmSync(path.join(C.TMP, f), { force: true });
setInterval(() => { for (const [id, u] of uploads) if (!u.busy && Date.now() - u.at > 30 * 60e3) drop(id); }, 60e3).unref();
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
api.post('/uploads', wrap((req) => {
  const size = Number(req.body.size), name = String(req.body.name || '').replace(/[^\p{L}\p{N}._ ()-]/gu, '_').replace(/^\.+/, '').slice(-120);
  if (!name || !Number.isInteger(size) || size < 1 || size > MAX_FILE) throw bad('Tệp không hợp lệ hoặc lớn hơn 4 GB');
  if (uploads.size >= 20) throw bad('Đang có quá nhiều tệp tải lên', 429);
  const id = crypto.randomUUID(), file = path.join(C.TMP, id + (/\.apk$/i.test(name) ? '.apk' : '.bin'));
  fs.writeFileSync(file, '', { mode: 0o600 });
  uploads.set(id, { file, name, size, got: 0, at: Date.now() });
  return { id };
}));
api.put('/uploads/:id', wrap(async (req) => {
  const u = uploads.get(req.params.id), len = Number(req.headers['content-length']);
  if (!u) throw bad('Lượt tải lên đã hết hạn', 404);
  if (u.busy || Number(req.query.offset) !== u.got || !(len > 0) || u.got + len > u.size) throw bad('Phần dữ liệu không khớp', 409);
  u.busy = true;
  try {
    await pipeline(req, fs.createWriteStream(u.file, { flags: 'r+', start: u.got }));
    u.got += len; u.at = Date.now();
  } finally { u.busy = false; }
  return { got: u.got };
}));
api.post('/instances/:id/files', wrap(async (req) => {
  const s = running(req.params.id), ids = [].concat(req.body.uploads || []).slice(0, 20), us = ids.map((i) => uploads.get(i));
  if (!us.length || us.some((u) => !u || u.busy || u.got !== u.size)) throw bad('Tệp chưa tải lên đủ');
  us.forEach((u) => { u.busy = true; });
  try {
    const apks = us.filter((u) => /\.apk$/i.test(u.name)), rest = us.filter((u) => !apks.includes(u));
    // Nhiều APK gửi cùng lúc được coi là các phần của một ứng dụng.
    if (apks.length) {
      try { await sdk.adb(s, [apks.length > 1 ? 'install-multiple' : 'install', '-r', ...apks.map((u) => u.file)], { timeout: 10 * 60e3 }); } catch (e) {
        const code = (e.message.match(/INSTALL_[A-Z_]+/) || [''])[0];
        throw bad('Không cài được ứng dụng. ' + ({
          INSTALL_PARSE_FAILED_NOT_APK: 'Tệp không phải APK hợp lệ.', INSTALL_FAILED_NO_MATCHING_ABIS: 'Ứng dụng chỉ dành cho chip ARM, máy ảo này không chạy được.',
          INSTALL_FAILED_OLDER_SDK: 'Ứng dụng cần Android mới hơn.', INSTALL_FAILED_INSUFFICIENT_STORAGE: 'Máy đã đầy bộ nhớ.', INSTALL_FAILED_MISSING_SPLIT: 'Thiếu tệp APK thành phần, hãy chọn tất cả cùng lúc.',
          INSTALL_FAILED_UPDATE_INCOMPATIBLE: 'Máy đã có bản khác chữ ký, hãy gỡ bản cũ trước.', INSTALL_FAILED_VERSION_DOWNGRADE: 'Máy đang có bản mới hơn.',
        }[code] || code || 'Máy không phản hồi.'));
      }
    }
    for (const u of rest) await sdk.adb(s, ['push', u.file, '/sdcard/Download/' + u.name], { timeout: 10 * 60e3 });
    return { installed: apks.length, copied: rest.length };
  } finally { ids.forEach(drop); }
}));
api.use((req, res) => res.status(404).json({ error: 'Không có địa chỉ này' }));
app.use('/api', api);
app.use((e, req, res, next) => {
  if (res.headersSent) return next(e);
  if (!e.status) console.error(e.message);
  res.status(e.status || 500).json({ error: e.message });
});

const server = C.TLS_CERT
  ? https.createServer({ cert: fs.readFileSync(C.TLS_CERT), key: fs.readFileSync(C.TLS_KEY), minVersion: 'TLSv1.2' }, app)
  : http.createServer(app);
if (C.TLS_CERT && C.HTTP_REDIRECT_PORT) {
  http.createServer((req, res) => {
    const host = String(req.headers.host || '').match(/^([\w.-]+|\[[\da-f:]+\])(:\d+)?$/i);
    if (!host) { res.writeHead(400).end(); return; }
    res.writeHead(302, { Location: `https://${host[1]}${C.PORT === 443 ? '' : ':' + C.PORT}/` }).end();
  }).on('error', (e) => console.error('Không mở được cổng chuyển hướng:', e.message)).listen(C.HTTP_REDIRECT_PORT, C.BIND);
}
server.requestTimeout = 30 * 60e3;
const wss = new WebSocketServer({ noServer: true, maxPayload: 512 << 10, perMessageDeflate: false });
server.on('upgrade', (req, sock, head) => {
  const url = new URL(req.url, 'http://x'), m = url.pathname.match(/^\/ws\/(ac_[0-9a-f]{10})$/);
  const ok = m && auth.sameOrigin(req) && auth.who(req) && inst.all().some((x) => x.id === m[1]);
  if (!ok) { sock.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
  wss.handleUpgrade(req, sock, head, (ws) => {
    ws.alive = true; ws.on('pong', () => { ws.alive = true; }); ws.req = req;
    stream.attach(m[1], ws, url.searchParams);
  });
});
// Giữ kết nối không bị ngắt khi im lặng, và đóng khi phiên đăng nhập hết hiệu lực.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive || !auth.who(ws.req)) { ws.terminate(); continue; }
    ws.alive = false; ws.ping();
  }
}, 25000).unref();

for (const [n, f] of [['adb', C.ADB], ['emulator', C.EMULATOR], ['scrcpy-server', C.SCRCPY_JAR]]) if (!fs.existsSync(f)) { console.error(`Thiếu ${n}: ${f}`); process.exit(1); }
server.listen(C.PORT, C.BIND, async () => {
  console.log(`Android Cloud: ${C.TLS_CERT ? 'https' : 'http'}://${C.BIND}:${C.PORT}`);
  if (auth.setupCode()) console.log(`Mã thiết lập lần đầu: ${auth.setupCode()}`);
  accel = await sdk.accel();
  if (!accel.ok) console.error('Ảo hóa chưa dùng được:', accel.message);
  try { snapshots.recover(); } catch (e) { console.error('Không dọn được bản lưu dở:', e.message); }
  await inst.adopt().catch((e) => console.error('Không đọc được danh sách máy đang chạy:', e.message));
  macros.begin(); versions.begin();
});
