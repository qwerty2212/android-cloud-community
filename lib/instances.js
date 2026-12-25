'use strict';
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const C = require('./config');
const { DEVICES, screenOf, fullName } = require('./catalog');
const versions = require('./versions');
const sdk = require('./sdk');
const store = require('./store');
const phone = require('./phone');
const gps = require('./gps');
const proxy = require('./proxy');
const finger = require('./finger');

const list = store.load('instances', []);
const live = new Map(); // id -> {state, port, pid, error, startedAt, exited}
const persist = () => store.save('instances', list);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const get = (id) => list.find((i) => i.id === id) || (() => { throw bad('Không tìm thấy máy', 404); })();
const st = (id) => live.get(id) || { state: 'stopped' };
const serialOf = (id) => 'emulator-' + st(id).port;
const avdDir = (id) => path.join(C.AVD_HOME, id + '.avd');
const intIn = (v, lo, hi, what) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) throw bad(`${what} phải từ ${lo} đến ${hi}`);
  return n;
};
const checkRam = (v) => intIn(v, 2048, 16384, 'RAM (MB)');
const checkCpu = (v) => intIn(v, 1, Math.min(16, os.cpus().length), 'Số nhân CPU');
const cleanName = (s) => {
  const n = String(s || '').replace(/[\x00-\x1f]/g, '').trim();
  if (!n || n.length > 40) throw bad('Tên máy phải có 1 đến 40 ký tự');
  return n;
};

function view(i) {
  const s = st(i.id), v = versions.find(i.api), d = DEVICES.find((x) => x.id === i.device);
  const { pin, relayPort, named, openSize, port, bootMs, calm, info, proxy: px, ...pub } = i;
  return { ...pub, proxy: px ? proxy.label(proxy.parse(px)) : '', proxyRestart: active(s.state) && !!px && !s.relay, proxyError: s.relay ? s.relay.lastError : null, route: gps.status(i.id), version: v ? v.name : i.api, boot: s.state === 'starting' ? progress(i, s) : null, deviceName: d ? fullName(d) : i.device, kind: d ? d.kind : 'phone', state: s.state, error: s.error || null, work: work.get(i.id)?.text || null, workError: workErrors.get(i.id) || null };
}

// Android không báo phần trăm và chỉ trả lời khi gần xong, nên ước lượng theo mốc đã qua và thời gian của lần bật trước.
const STEPS = [['Đang bật máy ảo', 0, 10], ['Đang nạp Android', 10, 85], ['Đang mở màn hình chính', 85, 99]];
// Chậm hơn dự kiến thì thanh đi chậm dần chứ không đứng yên hay báo xong sớm.
const ease = (x) => (x < 0.8 ? x : 0.8 + 0.2 * (1 - Math.exp(-(x - 0.8) / 0.5)));
function progress(i, s, now = Date.now()) {
  const [step, lo, hi] = STEPS[s.step || 0], total = i.bootMs || 50e3;
  const x = (now - (s.stepAt || s.startedAt)) / (total * (hi - lo) / 99);
  return { step, percent: Math.floor(lo + ease(Math.max(0, x)) * (hi - lo)), seconds: Math.round((now - s.startedAt) / 1000), usual: i.bootMs ? Math.round(i.bootMs / 1000) : null };
}
const setStep = (s, k) => { if (k > (s.step || 0)) { s.step = k; s.stepAt = Date.now(); } };
// Máy gập dọc: bản lề nằm ngang giữa màn hình, các tư thế 1 gập, 2 mở một nửa, 3 mở phẳng.
const hinge = (s) => ({
  'hw.sensor.hinge': 'yes', 'hw.sensor.hinge.count': 1, 'hw.sensor.hinge.type': 0, 'hw.sensor.hinge.sub_type': 1, 'hw.sensor.hinge.ranges': '0-180', 'hw.sensor.hinge.defaults': 180,
  'hw.sensor.hinge.areas': `0-${Math.round(s.h / 2)}-${s.w}-1`, 'hw.sensor.posture_list': '1, 2, 3', 'hw.sensor.hinge_angles_posture_definitions': '0-30, 30-150, 150-180',
  'hw.sensor.hinge.fold_to_displayRegion.0.1_at_posture': 1, 'hw.keyboard.lid': 'yes',
});

// Ổ đĩa dùng chung giữa web và người dùng acvm của máy ảo, qua nhóm acvm.
const vmGid = () => +fs.readFileSync('/etc/group', 'utf8').match(/^acvm:[^:]*:(\d+):/m)[1];
function share(dir) {
  if (!C.VM_UNIT) return;
  const gid = vmGid(), me = process.getuid();
  const walk = (p) => {
    const x = fs.lstatSync(p); if (x.isSymbolicLink()) return;
    if (x.uid === me && (x.gid !== gid || (x.mode & 0o060) !== 0o060)) { fs.chownSync(p, -1, gid); fs.chmodSync(p, x.isDirectory() ? 0o2770 : 0o660); }
    if (x.isDirectory()) for (const n of fs.readdirSync(p)) walk(path.join(p, n));
  };
  walk(dir);
}
function writeAvd(i) {
  const v = versions.find(i.api), d = DEVICES.find((x) => x.id === i.device);
  const s = screenOf(d, i.light), tablet = d.kind === 'tablet';
  const cfg = {
    AvdId: i.id, 'avd.ini.displayname': i.id, 'avd.ini.encoding': 'UTF-8', 'PlayStore.enabled': 'true',
    'abi.type': v.pkg.split(';')[3], 'hw.cpu.arch': v.pkg.split(';')[3], 'hw.cpu.ncore': i.cpu, 'hw.ramSize': i.ram,
    'disk.dataPartition.size': i.disk + 'G', 'image.sysdir.1': v.pkg.split(';').join('/') + '/',
    'tag.id': 'google_apis_playstore', 'tag.display': 'Google Play', target: 'android-' + i.api,
    'hw.lcd.width': s.w, 'hw.lcd.height': s.h, 'hw.lcd.density': s.dpi,
    'hw.initialOrientation': tablet ? 'landscape' : 'portrait',
    'hw.device.manufacturer': 'Google', 'hw.device.name': i.device, 'skin.name': `${s.w}x${s.h}`, 'skin.path': `${s.w}x${s.h}`, showDeviceFrame: 'no',
    'hw.keyboard': 'yes', 'hw.mainKeys': 'no', 'hw.gpu.enabled': 'yes', 'hw.gpu.mode': C.GPU, 'hw.audioInput': 'no',
    'hw.gps': 'yes', 'hw.battery': 'yes', 'hw.accelerometer': 'yes', 'hw.gyroscope': 'yes', 'hw.sdCard': 'no',
    'hw.camera.back': 'emulated', 'hw.camera.front': 'emulated', 'vm.heapSize': 256, 'fastboot.forceColdBoot': 'yes',
    ...(d.kind === 'flip' ? hinge(s) : {}),
  };
  fs.mkdirSync(avdDir(i.id), { recursive: true });
  fs.rmSync(path.join(avdDir(i.id), 'config.ini'), { force: true }); // tạo mới, không ghi theo liên kết có sẵn
  fs.writeFileSync(path.join(avdDir(i.id), 'config.ini'), Object.entries(cfg).map(([k, x]) => `${k}=${x}`).join('\n') + '\n');
  fs.writeFileSync(path.join(C.AVD_HOME, i.id + '.ini'), `avd.ini.encoding=UTF-8\npath=${avdDir(i.id)}\npath.rel=avd/${i.id}.avd\ntarget=android-${i.api}\n`, { mode: 0o644 });
  share(avdDir(i.id));
}

function create(b) {
  const v = versions.find(b.api), d = DEVICES.find((x) => x.id === b.device);
  if (!v) throw bad('Chọn phiên bản Android');
  if (!d) throw bad('Chọn dòng máy');
  if (!sdk.isInstalled(v.pkg)) throw bad(`${v.name} chưa được tải về`);
  const i = {
    id: 'ac_' + crypto.randomBytes(5).toString('hex'), name: cleanName(b.name), api: v.api, device: d.id,
    ram: checkRam(b.ram), cpu: checkCpu(b.cpu),
    disk: intIn(b.disk, 6, 256, 'Bộ nhớ (GB)'), phone: b.phone ? phone.phoneNumber(b.phone) : '', light: !!b.light, autostart: !!b.autostart, created: new Date().toISOString(),
  };
  writeAvd(i); list.push(i); persist();
  return view(i);
}
function update(id, b) {
  const i = get(id);
  if ('name' in b) i.name = cleanName(b.name);
  if ('phone' in b) {
    const n = b.phone ? phone.phoneNumber(b.phone) : '';
    if (n !== (i.phone || '')) { i.phone = n; if (n && st(id).state === 'running') phone.emu(serialOf(id), ['phonenumber', n.slice(1)]).catch(() => {}); }
  }
  if ('proxy' in b) {
    proxy.parse(b.proxy); i.proxy = String(b.proxy || '').trim();
    const s = st(id); if (s.relay && s.state === 'running') applyProxy(i, s).catch(() => {});
  }
  if ('autostart' in b) i.autostart = !!b.autostart;
  if (('ram' in b && b.ram !== i.ram) || ('cpu' in b && b.cpu !== i.cpu)) {
    if (active(st(id).state)) throw bad('Hãy tắt máy trước khi đổi RAM hoặc CPU', 409);
    const ram = 'ram' in b ? checkRam(b.ram) : i.ram, cpu = 'cpu' in b ? checkCpu(b.cpu) : i.cpu;
    Object.assign(i, { ram, cpu }); // config.ini được ghi lại mỗi lần bật máy
  }
  persist(); return view(i);
}

const portFree = (p) => new Promise((r) => {
  const s = net.createServer().once('error', () => r(false)).once('listening', () => s.close(() => r(true))).listen(p, '127.0.0.1');
});
async function pickPort() {
  const used = new Set([...live.values()].filter((s) => s.state !== 'stopped' && s.state !== 'error').map((s) => s.port));
  for (let p = 5600; p <= 5680; p += 2) if (!used.has(p) && await portFree(p) && await portFree(p + 1)) return p;
  throw bad('Hết cổng cho máy ảo');
}
// Việc cần máy tắt (lưu, khôi phục). Chạy nền, xong thì bật lại nếu lúc đầu máy đang chạy.
const work = new Map(), workErrors = new Map();
const busy = (id) => work.has(id);
const idle = (id) => { if (busy(id)) throw bad('Máy đang xử lý: ' + work.get(id).text + '. Chờ xong rồi thử lại.', 409); };
function offline(id, text, f) {
  get(id); idle(id); const was = st(id).state; if (['starting', 'stopping'].includes(was)) throw bad('Chờ máy khởi động hoặc tắt xong rồi thử lại', 409);
  workErrors.delete(id); work.set(id, { text });
  (async () => {
    let ok = false;
    try { if (was === 'running') await stop(id); await settled(id); await f(); ok = true; } catch (e) { console.error(id, text, e.message); workErrors.set(id, `${text} không thành công: ${e.status ? e.message : 'lỗi đọc ghi ổ đĩa'}`); }
    work.delete(id); if (was === 'running') await start(id).catch((e) => { if (ok) workErrors.set(id, 'Đã xong nhưng chưa bật lại được máy: ' + e.message); });
  })();
}
// Chờ dịch vụ máy ảo dừng hẳn, gồm cả bước mở quyền đọc ổ đĩa cho web.
async function settled(id) { if (!C.VM_UNIT) return; for (let k = 0; k < 60; k++) { const s = await sdk.run('systemctl', ['is-active', unitOf(id)]).catch((e) => e.message); if (/^(inactive|failed|unknown)/.test(s)) return; await sleep(500); } throw bad('Máy ảo chưa tắt hẳn'); }
// Phần thông tin gắn với nội dung ổ đĩa, đi kèm bản lưu.
const DISK = ['pin', 'named', 'calm', 'info'];
function diskState(id, v) {
  const i = get(id); if (!v) return Object.fromEntries(DISK.filter((k) => i[k] !== undefined).map((k) => [k, i[k]]));
  for (const k of DISK) if (v[k] === undefined) delete i[k]; else i[k] = v[k];
  i.fold = 'open'; i.openSize = null; persist();
}
const active = (s) => ['starting', 'running', 'stopping'].includes(s);

let startLock = Promise.resolve();
function start(id, opt) { // tuần tự để hai lần bấm không lấy cùng một cổng
  const p = startLock.then(() => doStart(id, opt));
  startLock = p.catch(() => {});
  return p;
}
// sdkmanager chỉ cho chủ sở hữu chạy trình giả lập; mở quyền chạy (không mở quyền ghi) cho người dùng acvm.
function openEmulator() {
  if (fs.statSync(C.EMULATOR).mode & 0o001) return;
  const walk = (d) => { for (const n of fs.readdirSync(d)) { const p = path.join(d, n), x = fs.lstatSync(p); if (x.isDirectory()) walk(p); else if (x.isFile() && x.mode & 0o100 && p !== C.EMULATOR) fs.chmodSync(p, x.mode | 0o055); } };
  walk(path.dirname(C.EMULATOR)); fs.chmodSync(C.EMULATOR, 0o755);
}
const unitOf = (id) => `${C.VM_UNIT}@${id}.service`;
async function doStart(id, { wipe = false } = {}) {
  const i = get(id);
  if (active(st(id).state)) throw bad('Máy đang chạy', 409);
  idle(id);
  const job = sdk.job(); if (job && job.state === 'running' && job.exclusive) throw bad('Đang cập nhật trình giả lập, chờ xong rồi bật máy', 409);
  if ([...live.values()].filter((s) => active(s.state)).length >= C.MAX_RUNNING) throw bad(`Chỉ chạy được ${C.MAX_RUNNING} máy cùng lúc. Hãy tắt bớt một máy.`, 409);
  const free = os.freemem() / 2 ** 20;
  if (free < i.ram + 512) throw bad(`Không đủ RAM: máy này cần khoảng ${i.ram + 512} MB, còn trống ${Math.floor(free)} MB`, 409);
  writeAvd(i);
  const port = await pickPort();
  const logFile = path.join(C.LOGS, id + '.log');
  const fd = fs.openSync(logFile, 'w', 0o600);
  const args = ['-avd', id, '-port', String(port), '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-no-metrics', '-gpu', C.GPU, '-timezone', C.TIMEZONE];
  if (wipe) { args.push('-wipe-data'); i.named = null; i.calm = false; i.info = null; i.fold = 'open'; i.openSize = null; delete i.pin; }
  if (i.phone) args.push('-phone-number', i.phone.slice(1));
  const relay = i.proxy ? await openRelay(i) : null;
  if (relay) args.push('-http-proxy', `http://127.0.0.1:${relay.port}`);
  if (C.VM_UNIT) {
    openEmulator(); args.push('-dns-server', C.VM_DNS, '-feature', '-WiFiPacketStream'); // giữ BluetoothEmulation: tắt đi thì dịch vụ Bluetooth trong Android quay vòng, ăn trọn một nhân CPU
    if (args.some((a) => /[\s"'\\$%]/.test(a))) throw bad('Tham số máy ảo không hợp lệ');
    fs.writeFileSync(path.join(C.VM_DIR, id + '.env'), `VM_PORT=${port}\nVM_RELAY=${relay ? relay.port : 'none'}\nVM_ARGS=${args.slice(2).join(' ')}\n`, { mode: 0o600 });
    await sdk.run('systemctl', ['reset-failed', unitOf(id)]).catch(() => {});
  }
  // systemctl --wait sống tới khi máy ảo tắt nên dùng được như tiến trình của máy ảo.
  const p = spawn(C.VM_UNIT ? 'systemctl' : C.EMULATOR, C.VM_UNIT ? ['start', '--wait', '--no-ask-password', unitOf(id)] : args, { env: C.childEnv, detached: true, stdio: ['ignore', fd, fd], windowsHide: true });
  fs.closeSync(fd);
  const s = { state: 'starting', port, pid: p.pid, startedAt: Date.now(), relay };
  s.exited = new Promise((r) => {
    const end = (msg) => {
      cleanup(id, s);
      if (live.get(id) === s) {
        if (s.state === 'stopping') { s.state = 'stopped'; s.error = null; }
        else { s.state = 'error'; s.error = msg; }
      }
      r();
    };
    p.on('error', (e) => end('Không mở được trình giả lập: ' + e.message));
    p.on('exit', (code) => {
      let tail = '';
      try { tail = fs.readFileSync(logFile, 'utf8').split(/\r?\n/).filter((l) => /ERROR|FATAL|PANIC/.test(l)).slice(-2).join(' '); } catch { /* chưa có nhật ký */ }
      end(`Máy ảo đã dừng đột ngột (mã ${code}). ${tail}`.trim().slice(0, 400));
    });
  });
  p.unref();
  i.port = port; persist(); // để nhận lại máy khi web khởi động lại
  live.set(id, s);
  waitBoot(id, s);
  return view(i);
}
async function waitBoot(id, s) {
  const limit = Date.now() + 10 * 60e3;
  while (live.get(id) === s && s.state === 'starting') {
    if (!s.told && !await portFree(s.port + 1)) { s.told = true; setStep(s, 1); if (C.VM_UNIT) await sdk.announce(s.port); } // trình giả lập đã mở cổng
    try {
      const done = (await sdk.adb('emulator-' + s.port, ['shell', 'getprop sys.boot_completed'], { timeout: 8000 })).trim();
      setStep(s, 2);
      if (done === '1') { if (s.state === 'starting') { s.state = 'running'; if (s.exited) { const i = get(id); i.bootMs = Date.now() - s.startedAt; persist(); } afterBoot(id, s).catch((e) => console.error(id, 'thiết lập sau khởi động:', e.message)); } return; }
    } catch { /* chưa lên */ }
    if (Date.now() > limit) { s.error = 'Khởi động quá 10 phút. Hãy tắt rồi mở lại.'; return; }
    await sleep(2000);
  }
}
// Proxy trung gian giữ nguyên cổng để máy ảo vẫn có mạng sau khi máy chủ web khởi động lại.
async function openRelay(i, mustKeep) {
  const r = new proxy.Relay(() => (i.proxy ? { ...proxy.parse(i.proxy), lan: true } : null));
  // Tường lửa chỉ cho máy ảo gọi vào dải cổng này.
  const ports = mustKeep ? [i.relayPort] : [...new Set([i.relayPort, ...Array.from({ length: 100 }, (_, k) => 5700 + k)])].filter((p) => p >= 5700 && p < 5800);
  for (const p of ports) { try { await r.listen(p); break; } catch (e) { if (p === ports.at(-1)) throw e; } }
  i.relayPort = r.port; persist();
  return r;
}
const applyProxy = (i, s) => phone.sh('emulator-' + s.port, i.proxy && s.relay ? `settings put global http_proxy 10.0.2.2:${s.relay.port}` : 'settings put global http_proxy :0');
function cleanup(id, s) { gps.stop(id); if (s.relay) { s.relay.close(); s.relay = null; } }
async function afterBoot(id, s) {
  const i = get(id), serial = 'emulator-' + s.port, d = DEVICES.find((x) => x.id === i.device);
  await applyProxy(i, s);
  if (i.fold && i.fold !== 'open') await fold(id, 'open'); // máy luôn bật lên ở tư thế mở phẳng
  if (i.location) await gps.fix(serial, i.location);
  if (!i.calm) { await phone.setAnimations(serial, false); i.calm = true; persist(); } // hình truyền qua mạng đỡ giật; chỉ làm một lần
  if (i.named !== i.device && d) { // chỉ đặt một lần, để người dùng đổi tên trong Android vẫn giữ được
    const n = phone.q(fullName(d));
    await phone.sh(serial, `settings put global device_name ${n}; settings put secure bluetooth_name ${n}`); i.named = i.device; persist();
  }
  await inspect(id);
}
// Thông số đọc từ Android, lưu lại để xem được cả khi máy tắt.
async function inspect(id) {
  const i = get(id), x = await phone.details(serialOf(id)); i.info = { ...x, at: Date.now() }; persist(); return i.info;
}
async function details(id) {
  const i = get(id), d = DEVICES.find((x) => x.id === i.device), v = versions.find(i.api), on = st(id).state === 'running';
  if (on) await inspect(id).catch(() => {}); // máy đang bận thì dùng số liệu lần trước
  return { ...view(i), screen: d ? screenOf(d, i.light) : null, abi: v ? v.pkg.split(';')[3] : '', info: i.info || null, live: on, bootMs: i.bootMs || null };
}
// Mã PIN đặt qua web được giữ lại (không gửi ra trình duyệt) để mở khóa máy và để đặt lại vân tay mà không cần hỏi người dùng.
const keepPin = (id, p) => { const i = get(id); if (p) i.pin = p; else delete i.pin; persist(); };
const fingerState = (id) => finger.state(serialOf(id), get(id).pin);
const fingerAdd = (id, pin) => finger.add(serialOf(id), pin, get(id).pin, (p) => keepPin(id, p));
async function fingerUnlock(id, pin) { keepPin(id, await finger.unlock(serialOf(id), pin, get(id).pin)); }
async function fingerReset(id, pin, keep) { const { used, ...r } = await finger.reset(serialOf(id), pin, get(id).pin, keep); keepPin(id, r.pin ? used || get(id).pin : null); return r; }
async function fold(id, p) {
  const i = get(id); if (view(i).kind !== 'flip') throw bad('Máy này không phải máy gập');
  i.openSize = await phone.fold(serialOf(id), p, i.fold || 'open', i.openSize || null); i.fold = p; persist(); return { fold: p };
}
async function locate(id, p) { const i = get(id); i.location = await gps.set(id, serialOf(id), p); persist(); }
const route = (id, b) => { const i = get(id); return gps.route(id, serialOf(id), b, (pos) => { i.location = pos; persist(); }); };
function stopRoute(id) { const i = get(id), m = gps.stop(id); if (m && m.pos) { i.location = m.pos; persist(); } }
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
async function gone(s, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (s.pid ? !alive(s.pid) : await portFree(s.port)) return true;
    if (s.exited && await Promise.race([s.exited.then(() => true), sleep(500).then(() => false)])) return true;
    if (!s.exited) await sleep(500);
  }
  return false;
}
// Chỉ dùng khi máy ảo treo, không còn nghe lệnh tắt.
async function forceKill(id, s) {
  if (C.VM_UNIT) { await sdk.run('systemctl', ['kill', '--no-ask-password', '-s', 'SIGKILL', unitOf(id)]).catch(() => {}); return; }
  if (C.WIN) {
    if (s.pid) { await sdk.run('taskkill', ['/T', '/F', '/PID', String(s.pid)]).catch(() => {}); return; }
    // Máy nhận lại sau khi web khởi động lại thì không có mã tiến trình, nên tìm tiến trình đang giữ cổng của máy ảo.
    const m = (await sdk.run('netstat', ['-ano', '-p', 'TCP']).catch(() => '')).match(new RegExp(`127\\.0\\.0\\.1:${s.port}\\s+0\\.0\\.0\\.0:0\\s+\\S+\\s+(\\d+)`));
    if (m) await sdk.run('taskkill', ['/T', '/F', '/FI', 'PID eq ' + m[1], '/FI', 'IMAGENAME eq qemu-system*']).catch(() => {});
    return;
  }
  for (const p of fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
    try {
      const a = fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').split('\0');
      if (a[0].startsWith(path.join(C.SDK, 'emulator')) && a[a.indexOf('-avd') + 1] === id) process.kill(+p, 'SIGKILL');
    } catch { /* tiến trình đã thoát hoặc của người khác */ }
  }
}
// Tắt nguồn đúng cách để Android ghi hết dữ liệu; chỉ ép tắt khi quá lâu.
async function stop(id) {
  get(id);
  const s = st(id);
  if (!['starting', 'running'].includes(s.state)) return;
  const booted = s.state === 'running', serial = 'emulator-' + s.port;
  s.state = 'stopping';
  if (booted) { try { await sdk.adb(serial, ['shell', 'reboot', '-p'], { timeout: 10000 }); } catch { /* adb ngắt khi máy tắt */ } }
  if (!booted || !await gone(s, 30000)) {
    try { await sdk.adb(serial, ['emu', 'kill'], { timeout: 10000 }); } catch { /* có thể đã tắt */ }
    if (!await gone(s, 15000)) {
      await forceKill(id, s);
      if (!await gone(s, 8000)) { s.state = 'starting'; s.error = 'Máy ảo bị treo ở mức hệ điều hành, cần khởi động lại máy chủ.'; throw bad(s.error, 500); }
    }
  }
  cleanup(id, s); if (live.get(id) === s) live.delete(id);
}
// Như rút nguồn: không chờ Android ghi dữ liệu. Dùng được cả khi máy đang kẹt ở bước tắt.
async function kill(id) {
  get(id); const s = st(id);
  if (!active(s.state)) throw bad('Máy đang tắt sẵn', 409);
  s.state = 'stopping'; await forceKill(id, s);
  if (!await gone(s, 8000)) { s.error = 'Máy ảo bị treo ở mức hệ điều hành, cần khởi động lại máy chủ.'; throw bad(s.error, 500); }
  cleanup(id, s); if (live.get(id) === s) live.delete(id);
}
async function remove(id) {
  const i = get(id); idle(id);
  if (active(st(id).state)) throw bad('Hãy tắt máy trước khi xóa', 409);
  fs.rmSync(avdDir(i.id), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  fs.rmSync(path.join(C.AVD_HOME, i.id + '.ini'), { force: true });
  fs.rmSync(path.join(C.LOGS, i.id + '.log'), { force: true }); fs.rmSync(path.join(C.VM_DIR, i.id + '.env'), { force: true });
  live.delete(id); workErrors.delete(id); list.splice(list.indexOf(i), 1); persist();
}
// Khi máy chủ web khởi động lại, nhận lại các máy ảo vẫn đang chạy.
async function adopt() {
  if (C.VM_UNIT) { // mã mở bảng điều khiển trình giả lập, máy ảo cần đọc được
    const f = path.join(process.env.HOME, '.emulator_console_auth_token'); if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(12).toString('base64url').slice(0, 16), { mode: 0o600 });
    const k = path.join(process.env.HOME, '.android', 'adbkey'); if (!fs.existsSync(k)) await sdk.run(C.ADB, ['start-server']);
    for (const x of [f, k]) { fs.chownSync(x, -1, vmGid()); fs.chmodSync(x, 0o640); }
  }
  await sdk.run(C.ADB, ['start-server']);
  if (C.VM_UNIT) { // adb vừa khởi động lại thì chưa biết các máy đang chạy
    for (const i of list) if (i.port && !await portFree(i.port + 1)) await sdk.announce(i.port);
    await sleep(1500);
  }
  const out = await sdk.run(C.ADB, ['devices']);
  for (const m of out.matchAll(/^emulator-(\d+)\s+(\w+)/gm)) {
    try {
      const name = (await sdk.adb('emulator-' + m[1], ['emu', 'avd', 'name'], { timeout: 5000 })).split(/\r?\n/)[0].trim();
      if (!list.some((i) => i.id === name)) continue;
      const s = { state: 'starting', port: +m[1], startedAt: Date.now() };
      const i = get(name);
      if (i.relayPort && (await phone.sh('emulator-' + s.port, 'settings get global http_proxy').catch(() => '')).endsWith(':' + i.relayPort) || i.proxy) s.relay = await openRelay(i, true).catch(() => null);
      live.set(name, s); waitBoot(name, s);
    } catch { /* không phải máy của hệ thống này */ }
  }
  for (const i of list) if (i.autostart && !live.has(i.id)) start(i.id).catch((e) => live.set(i.id, { state: 'error', error: e.message }));
}
// Máy được nhận lại không có tiến trình con để theo dõi, nên kiểm tra qua cổng.
setInterval(async () => {
  for (const [id, s] of live) if (!s.exited && s.state === 'running' && await portFree(s.port) && live.get(id) === s && s.state === 'running') { cleanup(id, s); live.delete(id); }
}, 10000).unref();

module.exports = { offline, busy, diskState, fold, fingerState, fingerAdd, fingerUnlock, fingerReset, details, progress, anyActive: () => [...live.values()].some((s) => active(s.state)), locate, route, stopRoute, all: () => list.map(view), get, view, create, update, start, stop, kill, remove, adopt, serialOf, stateOf: (id) => st(id).state };
