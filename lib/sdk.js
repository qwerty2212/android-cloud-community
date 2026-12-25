'use strict';
const net = require('net');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const C = require('./config');
const versions = require('./versions');

function run(cmd, args, { timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { env: C.childEnv, timeout, windowsHide: true, maxBuffer: 8 << 20 }, (err, out, stderr) => {
      if (err) { err.message = (String(stderr).trim() || String(out).trim() || err.message).slice(-600); return reject(err); }
      resolve(String(out).trim());
    });
  });
}
const adb = (serial, args, opt) => run(C.ADB, ['-s', serial, ...args], opt);

const imageDir = (pkg) => path.join(C.SDK, ...pkg.split(';'));
const isInstalled = versions.isInstalled;

let job = null; // mỗi lúc chỉ cài một thứ
const running = () => job && job.state === 'running';
// pkgs chỉ gồm tên gói đã qua kiểm tra mẫu trong versions.js hoặc hằng số, không phải chuỗi người dùng gửi lên.
function install(pkgs, info, done) {
  const j = (job = { ...info, state: 'running', percent: 0, message: 'Đang chuẩn bị' });
  const p = C.WIN
    ? spawn(`"${C.SDKMANAGER}" --install ${pkgs.map((x) => `"${x}"`).join(' ')}`, { env: C.childEnv, shell: true, windowsHide: true })
    : spawn(C.SDKMANAGER, ['--install', ...pkgs], { env: C.childEnv });
  let tail = '';
  const onData = (b) => {
    tail = (tail + b).slice(-2000);
    const m = [...tail.matchAll(/(\d{1,3})%\s*([^\r\n[]*)/g)].pop();
    if (m) { j.percent = +m[1]; j.message = m[2].trim() || j.message; }
  };
  p.stdout.on('data', onData); p.stderr.on('data', onData);
  p.stdin.on('error', () => {});
  p.stdin.end('y\ny\ny\ny\n'); // người dùng đã đồng ý giấy phép trên giao diện
  p.on('error', (e) => { j.state = 'error'; j.message = e.message; });
  p.on('close', (code) => {
    if (j.state !== 'running') return;
    if (done(code)) { j.state = 'done'; j.percent = 100; j.message = 'Đã cài xong'; } else { j.state = 'error'; j.message = `Cài đặt lỗi (mã ${code}): ` + tail.trim().slice(-300); }
  });
}
const bad = (m, status = 409) => Object.assign(new Error(m), { status });
const EXCL = 'Hãy tắt hết máy ảo trước, vì cần cập nhật trình giả lập';
function installImage(api, anyActive) {
  const v = versions.find(api);
  if (!v) throw bad('Không có phiên bản này', 404);
  if (running()) throw bad('Đang có một bản cài đặt khác chạy');
  if (isInstalled(v.pkg)) throw bad('Phiên bản này đã có sẵn');
  const exclusive = versions.needsEmulator(v); // sdkmanager sẽ kéo theo trình giả lập mới
  if (exclusive && anyActive) throw bad(`${v.name} cần trình giả lập mới hơn. ${EXCL}.`);
  install([v.pkg], { api, name: v.name, exclusive }, () => isInstalled(v.pkg));
}
function updateEmulator(anyActive) {
  if (running()) throw bad('Đang có một bản cài đặt khác chạy');
  if (anyActive) throw bad(EXCL + '.');
  install(['emulator', 'platform-tools'], { name: 'trình giả lập', exclusive: true }, (code) => code === 0 && !versions.status().emulatorNew);
}
// Báo cho máy chủ adb biết có máy ảo ở cổng này. Trước đây trình giả lập tự báo, nay nó không được gọi vào máy chủ.
const announce = (port) => new Promise((r) => {
  const m = `host:emulator:${port + 1}`, s = net.connect(+process.env.ANDROID_ADB_SERVER_PORT || 5037, '127.0.0.1', () => s.end(m.length.toString(16).padStart(4, '0') + m));
  s.on('error', () => r()); s.on('close', () => r()); s.setTimeout(3000, () => s.destroy()); s.resume();
});
module.exports = {
  announce,
  run, adb, imageDir, isInstalled, installImage, updateEmulator,
  versions: () => versions.all().map((v) => { const { pkg, emulator, ...x } = v; return { ...x, installed: isInstalled(pkg), needsEmulator: versions.needsEmulator(v) }; }),
  job: () => job,
  accel: async () => {
    try { return { ok: true, message: await run(C.EMULATOR, ['-accel-check']) }; } catch (e) { return { ok: false, message: e.message }; }
  },
};
