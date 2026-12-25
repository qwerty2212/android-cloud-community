'use strict';
// Proxy trung gian trên máy chủ. Máy ảo luôn trỏ tới đây (10.0.2.2), còn đây chuyển tiếp tới proxy của người dùng.
// Nhờ vậy hỗ trợ được HTTP/SOCKS5 có mật khẩu và đổi proxy không cần bật lại máy. Proxy hỏng thì báo lỗi, không đi thẳng.
const http = require('http');
const net = require('net');
const tls = require('tls');
const dns = require('dns').promises;

const bad = (m) => Object.assign(new Error(m), { status: 400 });
function parse(s) {
  s = String(s || '').trim();
  if (!s) return null;
  const four = s.match(/^([^\s:/@]+):(\d+):([^\s:]+):(\S+)$/); // dạng ip:cổng:tài_khoản:mật_khẩu
  if (four) s = `http://${encodeURIComponent(four[3])}:${encodeURIComponent(four[4])}@${four[1]}:${four[2]}`;
  if (!/^[a-z0-9]+:\/\//i.test(s)) s = 'http://' + s;
  const m = s.match(/^(http|https|socks5h?):\/\/(?:([^:@/]*)(?::([^@/]*))?@)?(\[[\da-f:]+\]|[\w.-]+):(\d{1,5})\/?$/i);
  if (!m || +m[5] < 1 || +m[5] > 65535) throw bad('Proxy không hợp lệ. Ví dụ: socks5://ten:matkhau@1.2.3.4:1080');
  const dec = (x) => { try { return decodeURIComponent(x || ''); } catch { throw bad('Tài khoản hoặc mật khẩu proxy có ký tự không hợp lệ'); } };
  const p = { type: m[1].toLowerCase().replace('socks5h', 'socks5'), user: dec(m[2]), pass: dec(m[3]), host: m[4].replace(/^\[|\]$/g, ''), port: +m[5] };
  if (Buffer.byteLength(p.user) > 255 || Buffer.byteLength(p.pass) > 255) throw bad('Tài khoản hoặc mật khẩu proxy quá dài');
  return p;
}
const label = (p) => (p ? `${p.type}://${p.user ? p.user + ':•••@' : ''}${p.host.includes(':') ? `[${p.host}]` : p.host}:${p.port}` : '');
const authLine = (p) => (p.user || p.pass ? 'Basic ' + Buffer.from(`${p.user}:${p.pass}`).toString('base64') : null);

// Đọc đủ dữ liệu tới khi hàm need trả về độ dài phần cần lấy; phần dư trả lại socket.
function readUntil(s, need) {
  return new Promise((resolve, reject) => {
    let b = Buffer.alloc(0);
    const end = (f, v) => { s.off('data', on); s.off('error', er); s.off('close', cl); f(v); };
    const er = (e) => end(reject, e), cl = () => end(reject, new Error('Proxy đã ngắt kết nối'));
    const on = (d) => {
      b = Buffer.concat([b, d]); const n = need(b);
      if (n > 0) { s.pause(); if (b.length > n) s.unshift(b.subarray(n)); end(resolve, b.subarray(0, n)); } else if (b.length > 16384) end(reject, new Error('Proxy trả lời không hợp lệ'));
    };
    s.on('data', on); s.on('error', er); s.on('close', cl); s.resume();
  });
}
// Web nằm trong mạng nội bộ nên không được để người thuê dùng proxy làm đường vào mạng đó.
const inside = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) inside.addSubnet(a, n);
const outside = new net.BlockList(); outside.addSubnet('2000::', 3, 'ipv6'); inside.addSubnet('2002::', 16, 'ipv6');
const isPublic = (ip) => (net.isIPv4(ip) ? !inside.check(ip) : outside.check(ip, 'ipv6') && !inside.check(ip, 'ipv6'));
// Trả về địa chỉ đã kiểm tra để nối thẳng tới đó, tránh tên miền đổi địa chỉ giữa hai lần hỏi.
async function publicIp(host) {
  const a = await dns.lookup(host, { all: true }).catch(() => { throw new Error('Không tìm thấy địa chỉ ' + host); });
  if (!a.length || !a.every((x) => isPublic(x.address))) throw bad('Không được dùng địa chỉ trong mạng nội bộ');
  return a[0].address;
}
const connectUp = async (p) => { const host = p.lan ? p.host : await publicIp(p.host); return new Promise((resolve, reject) => {
  const o = { host, port: p.port }, s = p.type === 'https' ? tls.connect({ ...o, servername: net.isIP(p.host) ? '' : p.host }) : net.connect(o);
  s.setTimeout(20000, () => s.destroy(new Error('Proxy không phản hồi')));
  s.once('error', reject); s.once(p.type === 'https' ? 'secureConnect' : 'connect', () => { s.off('error', reject); resolve(s); });
}); };
async function tunnel(p, host, port) {
  const s = await connectUp(p);
  try {
    if (p.type === 'socks5') {
      const auth = !!(p.user || p.pass);
      s.write(Buffer.from([5, 1, auth ? 2 : 0]));
      const m = await readUntil(s, (b) => (b.length >= 2 ? 2 : 0));
      if (m[0] !== 5 || m[1] !== (auth ? 2 : 0)) throw new Error('Proxy SOCKS5 từ chối cách đăng nhập');
      if (auth) {
        const u = Buffer.from(p.user), w = Buffer.from(p.pass);
        s.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([w.length]), w]));
        if ((await readUntil(s, (b) => (b.length >= 2 ? 2 : 0)))[1] !== 0) throw new Error('Sai tài khoản hoặc mật khẩu proxy');
      }
      const h = Buffer.from(host), pt = Buffer.alloc(2); pt.writeUInt16BE(port);
      if (h.length > 255) throw new Error('Tên miền quá dài');
      const addr = net.isIPv4(host) ? Buffer.from([1, ...host.split('.').map(Number)]) : Buffer.concat([Buffer.from([3, h.length]), h]);
      s.write(Buffer.concat([Buffer.from([5, 1, 0]), addr, pt])); // tên miền do proxy phân giải, không lộ DNS
      const r = await readUntil(s, (b) => { if (b.length < 5) return 0; const n = b[3] === 1 ? 10 : b[3] === 4 ? 22 : 7 + b[4]; return b.length >= n ? n : 0; });
      if (r[1] !== 0) throw new Error('Proxy không kết nối được tới đích (mã ' + r[1] + ')');
    } else {
      const t = `${net.isIPv6(host) ? `[${host}]` : host}:${port}`, a = authLine(p);
      s.write(`CONNECT ${t} HTTP/1.1\r\nHost: ${t}\r\n${a ? `Proxy-Authorization: ${a}\r\n` : ''}\r\n`);
      const code = +((await readUntil(s, (b) => { const i = b.indexOf('\r\n\r\n'); return i < 0 ? 0 : i + 4; })).toString('latin1').match(/^HTTP\/1\.\d (\d{3})/) || [])[1];
      if (code === 407) throw new Error('Sai tài khoản hoặc mật khẩu proxy');
      if (!(code >= 200 && code < 300)) throw new Error(`Proxy từ chối kết nối (mã ${code || 'lạ'})`);
    }
    s.setTimeout(0); return s;
  } catch (e) { s.on('error', () => {}); s.destroy(); throw e; }
}
const splitHost = (t) => { const m = String(t).match(/^(?:\[([\da-f:]+)\]|([^:\s/]+)):(\d{1,5})$/i); return m && +m[3] > 0 && +m[3] < 65536 ? [m[1] || m[2], +m[3]] : null; };

class Relay {
  constructor(getProxy) {
    this.get = getProxy; this.lastError = null;
    this.server = http.createServer((q, r) => this.plain(q, r));
    this.server.on('connect', (q, c, head) => this.connect(q, c, head));
    this.server.on('clientError', (e, s) => s.destroy());
  }
  listen(port) { return new Promise((res, rej) => { this.server.once('error', rej); this.server.listen(port, '127.0.0.1', () => { this.port = this.server.address().port; res(this.port); }); }); }
  close() { this.server.close(); this.server.closeAllConnections(); }
  async open(host, port) {
    // Ứng dụng theo cài đặt proxy của Android gọi vào chính cổng này; nối vòng lại thay vì gửi ra proxy ngoài.
    if (['10.0.2.2', '127.0.0.1'].includes(host) && port === this.port) return net.connect(this.port, '127.0.0.1');
    const p = this.get();
    // Proxy do quản trị đặt có thể nằm trong mạng nội bộ, nên không nhờ nó nối vào mạng đó.
    if (net.isIP(host) && !isPublic(host)) throw bad('Không được dùng địa chỉ trong mạng nội bộ');
    if (!p) { const ip = await publicIp(host); return new Promise((res, rej) => { const s = net.connect({ host: ip, port, timeout: 20000 }, () => { s.setTimeout(0); s.off('error', rej); res(s); }); s.once('error', rej); s.once('timeout', () => s.destroy(new Error('Hết thời gian chờ'))); }); } // đã gỡ proxy khi máy đang chạy
    try { const s = await tunnel(p, host, port); this.lastError = null; return s; } catch (e) { this.lastError = e.message; throw e; }
  }
  async connect(q, c, head) {
    c.on('error', () => c.destroy());
    const t = splitHost(q.url); if (!t) return c.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    let up; try { up = await this.open(...t); } catch { return c.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); }
    if (c.destroyed) return up.destroy();
    up.on('error', () => c.destroy()); up.on('close', () => c.destroy()); c.on('close', () => up.destroy());
    c.write('HTTP/1.1 200 Connection Established\r\n\r\n'); if (head.length) up.write(head);
    c.pipe(up); up.pipe(c);
  }
  // HTTP thường cũng đi qua đường hầm để mọi loại proxy xử lý giống nhau.
  async plain(q, r) {
    let u; try { u = new URL(q.url); if (u.protocol !== 'http:') throw 0; } catch { r.writeHead(400).end(); return; }
    let up; try { up = await this.open(u.hostname.replace(/^\[|\]$/g, ''), +u.port || 80); } catch (e) { r.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }).end(e.message); return; }
    const h = { ...q.headers }; for (const k of ['proxy-connection', 'proxy-authorization', 'connection', 'keep-alive']) delete h[k];
    const o = http.request({ createConnection: () => up, method: q.method, path: u.pathname + u.search, headers: { ...h, connection: 'close' } }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r); });
    o.on('socket', () => up.resume()); // readUntil đã tạm dừng socket, http không tự mở lại
    o.on('error', () => (r.headersSent ? r.destroy() : r.writeHead(502).end())); r.on('close', () => up.destroy()); q.pipe(o);
  }
}
// Hỏi địa chỉ IP nhìn từ bên ngoài khi đi qua proxy.
async function testProxy(p) {
  const s = await tunnel(p, 'api.ipify.org', 443);
  return new Promise((res, rej) => {
    const t = tls.connect({ socket: s, servername: 'api.ipify.org' }); let b = '';
    t.setTimeout(15000, () => t.destroy(new Error('Proxy không phản hồi'))); t.on('error', rej);
    t.on('secureConnect', () => t.write('GET / HTTP/1.1\r\nHost: api.ipify.org\r\nConnection: close\r\n\r\n'));
    t.on('data', (d) => { b += d; }); t.on('close', () => { const ip = b.split('\r\n\r\n')[1]?.match(/[\da-f.:]{7,45}/i)?.[0]; ip ? res(ip) : rej(new Error('Không đọc được địa chỉ IP')); });
  });
}
module.exports = { parse, label, Relay, testProxy, tunnel, isPublic };
