'use strict';
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const net = require('net');
const C = require('./config');
const sdk = require('./sdk');
const inst = require('./instances');
const { Demuxer, DeviceMessages } = require('./demux');

const current = new Map(); // id -> Session; mỗi máy một người xem, người mới giành quyền
const KIND = { video: 1, audio: 2, still: 3 };
const RESET_VIDEO = Buffer.from([17]);
const ALLOWED = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 17]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi, d) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Math.round(+v))) : d);

class Session {
  constructor(id, ws, q) {
    this.id = id; this.ws = ws; this.socks = [];
    this.maxSize = clamp(q.get('size'), 480, 1920, 1280);
    this.bitRate = clamp(q.get('kbps'), 300, 12000, 3000) * 1000;
    this.fps = clamp(q.get('fps'), 10, 60, 30);
    this.wantAudio = q.get('audio') !== '0';
    this.sent = 0; this.acked = 0; this.waitKey = false; this.closed = false;
    this.hold = false; this.sound = false; // người xem đang ẩn trang; người xem có bật tiếng
  }
  dbg(...a) { if (process.env.AC_DEBUG) console.log(new Date().toISOString().slice(14, 23), this.id, ...a); }
  json(o) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }

  connect(port) {
    return new Promise((resolve, reject) => {
      const s = net.connect(port, '127.0.0.1');
      s.setNoDelay(true); this.socks.push(s);
      s.once('error', reject); s.once('connect', () => { s.off('error', reject); s.on('error', () => this.close()); resolve(s); });
    });
  }
  // adb nhận kết nối kể cả khi scrcpy chưa sẵn sàng; byte đầu tiên cho biết đã thông.
  async connectFirst(port) {
    for (let n = 0; n < 60 && !this.closed; n++) {
      try {
        const s = await this.connect(port);
        const ok = await new Promise((r) => {
          const no = () => r(false);
          s.once('close', no); s.once('readable', () => { s.off('close', no); r(s.read(1) !== null); });
        });
        if (ok) return s;
        s.destroy(); this.socks.pop();
      } catch { this.socks.pop(); }
      await sleep(150);
    }
    throw new Error(this.closed ? 'Đã ngắt' : 'Không kết nối được tới màn hình của máy. ' + this.log.slice(-200));
  }
  async open() {
    this.log = '';
    const serial = inst.serialOf(this.id);
    const api = +(await sdk.adb(serial, ['shell', 'getprop', 'ro.build.version.sdk']));
    const audio = this.wantAudio && api >= 30; // Android 10 trở xuống không cho thu âm thanh
    await sdk.adb(serial, ['push', C.SCRCPY_JAR, '/data/local/tmp/scrcpy-server.jar'], { timeout: 60000 });
    if (this.closed) return;
    const scid = (crypto.randomBytes(4).readUInt32BE() & 0x7fffffff).toString(16).padStart(8, '0');
    const port = +(await sdk.adb(serial, ['forward', 'tcp:0', 'localabstract:scrcpy_' + scid]));
    this.unforward = () => sdk.adb(serial, ['forward', '--remove', 'tcp:' + port]).catch(() => {});
    if (this.closed) return this.unforward();
    this.proc = spawn(C.ADB, ['-s', serial, 'shell', 'CLASSPATH=/data/local/tmp/scrcpy-server.jar', 'app_process', '/', 'com.genymobile.scrcpy.Server', C.SCRCPY_VERSION,
      'scid=' + scid, 'log_level=info', 'tunnel_forward=true', 'send_device_meta=false', 'video_codec=h264', 'audio_codec=opus', 'audio=' + audio,
      'max_size=' + this.maxSize, 'video_bit_rate=' + this.bitRate, 'max_fps=' + this.fps, 'stay_awake=true', 'audio_bit_rate=96000'],
    { env: C.childEnv, windowsHide: true });
    const lg = (b) => { this.dbg(String(b).trim()); this.log = (this.log + b).slice(-3000); };
    this.proc.stdout.on('data', lg); this.proc.stderr.on('data', lg);
    this.proc.on('error', () => this.close()); this.proc.on('exit', () => this.close(4002, 'Luồng hình đã dừng'));

    const video = await this.connectFirst(port);
    const aud = audio ? await this.connect(port) : null;
    this.control = await this.connect(port);
    if (this.closed) return;

    const v = new Demuxer({ hasSession: true, onCodec: (c) => { if (c <= 1) this.close(4002, 'Máy không mã hóa được hình'); }, onPacket: (p) => this.video(p) });
    this.pipe(video, v);
    if (aud) this.pipe(aud, new Demuxer({ hasSession: false, onCodec: (c) => this.json({ t: 'audio', on: c > 1 }), onPacket: (p) => { if (p.config || (this.sound && !this.behind(0.5))) this.send(KIND.audio, p.raw); } }));
    else this.json({ t: 'audio', on: false });
    this.pipe(this.control, new DeviceMessages((text) => { this.json({ t: 'clip', text }); }));
    this.json({ t: 'ready', api });
  }
  pipe(sock, parser) {
    sock.on('data', (b) => { try { parser.push(b); } catch (e) { console.error(this.id, e.message); this.close(4002, 'Lỗi luồng dữ liệu'); } });
    sock.on('close', () => this.close(4002, 'Luồng hình đã dừng'));
  }
  send(kind, raw) {
    if (this.ws.readyState !== 1) return;
    const m = Buffer.allocUnsafe(raw.length + 1); m[0] = kind; raw.copy(m, 1);
    this.sent += m.length; this.ws.send(m);
  }
  // Trình duyệt báo lại số byte đã nhận. Quá nhiều dữ liệu còn trên đường thì mạng đang chậm.
  behind(sec) { return this.sent - this.acked > Math.max(120e3, (this.bitRate / 8) * sec); }
  video(p) {
    if (p.session || p.config) { this.dbg(p.session ? 'phiên' : 'cấu hình'); if (p.config) this.waitKey = false; return this.send(KIND.video, p.raw); }
    // Mạng chậm: bỏ khung cũ, chờ thông rồi xin khung đầy đủ mới, tránh trễ dồn.
    if (this.hold) { this.waitKey = true; this.asked = 0; return; }
    if (!this.waitKey && this.behind(1.5)) { this.waitKey = true; this.asked = 0; this.json({ t: 'slow' }); this.dbg('nghẽn', this.sent - this.acked); }
    if (this.waitKey) {
      this.askKey();
      if (!(p.key && this.asked)) return;
      this.waitKey = false;
    }
    this.send(KIND.video, p.raw);
  }
  // Gọi cả khi màn hình đứng yên (không có khung mới); xin lại nếu quá 3 giây chưa thấy khung đầy đủ.
  askKey() {
    if (this.hold || !this.waitKey || !this.control || this.behind(0.3) || (this.asked && Date.now() - this.asked < 3000)) return;
    this.asked = Date.now(); this.control.write(RESET_VIDEO); this.dbg('xin khung mới');
  }
  // Android che đen màn hình nhập mã khóa khi truyền hình. Trình giả lập vẫn chụp được, nên trình duyệt thấy đen thì xin ảnh ở đây.
  // wait: vừa có thao tác, chụp liên tục tới khi hình đổi (tối đa 0,8 giây) để thấy phím bấm sớm nhất có thể.
  async still(wait) {
    if (this.hold || this.closed || this.behind(0.5)) return;
    if (this.shooting) { this.next = { wait }; return; } this.shooting = true; this.next = null;
    const dir = path.join(C.AVD_HOME, this.id + '.avd', '.man'), end = Date.now() + (wait ? 800 : 0);
    try {
      await fs.promises.mkdir(dir, { recursive: true }); await fs.promises.chmod(dir, 0o2770); // máy ảo chạy bằng người dùng khác, cùng nhóm
      for (;;) {
        await sdk.adb(inst.serialOf(this.id), ['emu', 'screenrecord', 'screenshot', dir], { timeout: 5000 });
        const f = (await fs.promises.readdir(dir)).filter((x) => x.endsWith('.png')).sort().pop(), png = f && await fs.promises.readFile(path.join(dir, f));
        if (png && png.length < 8e6 && png.subarray(-8, -4).toString() === 'IEND') {
          const h = crypto.createHash('sha1').update(png).digest('hex');
          if (h !== this.lastStill) {
            // Ảnh chụp luôn theo chiều tự nhiên của màn hình thật, trình duyệt cần biết Android đang xoay hướng nào.
            if (!this.lastStill) { const o = await sdk.adb(inst.serialOf(this.id), ['shell', 'dumpsys window displays | grep -m1 -oE "mCurrentRotation=(ROTATION_)?[0-9]+"; true'], { timeout: 5000 }), r = +(o.match(/(\d+)\s*$/) || [])[1] || 0; this.json({ t: 'turn', r: r > 3 ? r / 90 : r }); }
            this.lastStill = h; this.send(KIND.still, png); break; }
        }
        if (Date.now() >= end || this.closed || this.hold) { this.json({ t: 'still' }); break; }
        if (f) await fs.promises.rm(path.join(dir, f), { force: true });
      }
    } catch (e) { this.dbg('chụp', e.message); }
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {}); this.shooting = false;
    if (this.next) this.still(this.next.wait);
  }
  input(data, isBinary) {
    if (isBinary) { if (this.control && data.length && data.length < 300e3 && ALLOWED.has(data[0])) this.control.write(data); return; }
    let m; try { m = JSON.parse(data); } catch { return; }
    if (m.ack > this.acked && m.ack <= this.sent) {
      this.acked = m.ack;
      this.askKey();
    }
    if (m.still) { if (m.still === 'new') this.lastStill = null; this.still(m.still === 'fast'); }
    if (typeof m.sound === 'boolean') this.sound = m.sound;
    if (typeof m.hold === 'boolean') { this.hold = m.hold; if (m.hold) { this.waitKey = true; this.asked = 0; } else this.askKey(); }
    if (m.ping) { if (this.waitKey && !this.hold && this.behind(0.3)) this.json({ t: 'slow' }); this.askKey(); this.json({ t: 'pong', ts: m.ping }); }
  }
  close(code = 1000, reason = '') {
    if (this.closed) return; this.closed = true;
    if (current.get(this.id) === this) current.delete(this.id);
    for (const s of this.socks) s.destroy();
    if (this.unforward) this.unforward();
    if (this.proc) { const p = this.proc; setTimeout(() => p.kill(), 1500).unref(); }
    if (this.ws.readyState <= 1) this.ws.close(code, reason);
  }
}

function attach(id, ws, query) {
  const old = current.get(id);
  if (old) old.close(4001, 'Máy đã được mở ở nơi khác');
  if (inst.stateOf(id) !== 'running') return ws.close(4003, 'Máy chưa chạy');
  const s = new Session(id, ws, query);
  current.set(id, s);
  ws.on('message', (d, bin) => s.input(d, bin));
  ws.on('close', () => s.close()); ws.on('error', () => s.close());
  s.open().catch((e) => { console.error(id, e.message); s.close(4002, Buffer.from(e.message).subarray(0, 110).toString().replace(/\uFFFD/g, '')); });
}
// Dán chữ có dấu khi chạy kịch bản: dùng phiên đang mở, hoặc mở tạm một phiên chỉ điều khiển.
function clip(text) { const b = Buffer.from(text), m = Buffer.alloc(14 + b.length); m[0] = 9; m[9] = 1; m.writeUInt32BE(b.length, 10); b.copy(m, 14); return m; }
async function paste(id, text) {
  const cur = current.get(id);
  if (cur && cur.control) { cur.control.write(clip(text)); return sleep(400); }
  const serial = inst.serialOf(id), s = new Session(id, { readyState: 3 }, new URLSearchParams()); s.log = '';
  try {
    await sdk.adb(serial, ['push', C.SCRCPY_JAR, '/data/local/tmp/scrcpy-server.jar'], { timeout: 60000 });
    const scid = (crypto.randomBytes(4).readUInt32BE() & 0x7fffffff).toString(16).padStart(8, '0');
    const port = +(await sdk.adb(serial, ['forward', 'tcp:0', 'localabstract:scrcpy_' + scid]));
    s.unforward = () => sdk.adb(serial, ['forward', '--remove', 'tcp:' + port]).catch(() => {});
    s.proc = spawn(C.ADB, ['-s', serial, 'shell', 'CLASSPATH=/data/local/tmp/scrcpy-server.jar', 'app_process', '/', 'com.genymobile.scrcpy.Server', C.SCRCPY_VERSION,
      'scid=' + scid, 'tunnel_forward=true', 'send_device_meta=false', 'video=false', 'audio=false', 'cleanup=false', 'power_on=false'], { env: C.childEnv, windowsHide: true, stdio: 'ignore' });
    s.proc.on('error', () => {});
    const c = await s.connectFirst(port); c.write(clip(text)); await sleep(700);
  } finally { s.close(); }
}
module.exports = { Session, paste, attach, closeFor: (id) => current.get(id)?.close(4003, 'Máy đã tắt') };
