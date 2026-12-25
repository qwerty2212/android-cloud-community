'use strict';
// Một mật khẩu duy nhất cho cả hệ thống. Lần chạy đầu cần mã thiết lập in ở nhật ký máy chủ.
const crypto = require('crypto');
const { promisify } = require('util');
const store = require('./store');
const scrypt = promisify(crypto.scrypt);

let cred = store.load('auth', null); // {salt, hash}
const setupCode = cred ? null : crypto.randomBytes(5).toString('hex');
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const same = (a, b) => crypto.timingSafeEqual(Buffer.from(sha(String(a))), Buffer.from(sha(String(b))));
const sessions = new Map(store.load('sessions', [])); // băm của mã phiên -> hạn dùng
const TTL = 14 * 86400e3;
const saveSessions = () => store.save('sessions', [...sessions]);
const fails = new Map();

async function hashed(pw) {
  pw = String(pw || ''); if (pw.length < 12 || pw.length > 256) throw err('Mật khẩu phải có ít nhất 12 ký tự');
  const salt = crypto.randomBytes(16); return { salt: salt.toString('hex'), hash: (await scrypt(pw, salt, 64)).toString('hex') };
}
async function check(pw) {
  const h = await scrypt(String(pw || '').slice(0, 256), Buffer.from(cred.salt, 'hex'), 64);
  return crypto.timingSafeEqual(h, Buffer.from(cred.hash, 'hex'));
}

const sidOf = (req) => ((req.headers.cookie || '').match(/(?:^|;\s*)ac_sid=([^;]+)/) || [])[1];
function who(req) {
  const sid = sidOf(req), k = sid && sha(sid), exp = k && sessions.get(k);
  if (!exp) return false;
  if (exp < Date.now()) { sessions.delete(k); return false; }
  return true;
}
function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return false;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
}
const secure = (req) => (req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');
function issue(req, res) {
  const sid = crypto.randomBytes(32).toString('base64url');
  for (const [k, exp] of sessions) if (exp < Date.now()) sessions.delete(k);
  sessions.set(sha(sid), Date.now() + TTL); saveSessions();
  res.setHeader('Set-Cookie', `ac_sid=${sid}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${TTL / 1000}${secure(req)}`);
}
// Đếm trước khi băm để nhiều yêu cầu song song không vượt giới hạn.
function throttle(req) {
  const now = Date.now(), ip = req.socket.remoteAddress;
  for (const [k, f] of fails) if (now - f.t > 15 * 60e3) fails.delete(k);
  const f = fails.get(ip) || { n: 0, t: now };
  if (f.n >= 8) throw err('Sai quá nhiều lần. Hãy thử lại sau 15 phút.', 429);
  f.n++; f.t = now; fails.set(ip, f);
  return () => fails.delete(ip);
}
async function login(req, res) {
  if (!cred) throw err('Chưa đặt mật khẩu');
  const ok = throttle(req);
  if (!await check(req.body.password)) throw err('Mật khẩu không đúng', 401);
  ok(); issue(req, res);
}
async function setup(req, res) {
  if (cred) throw err('Đã đặt mật khẩu trước đó', 409);
  const ok = throttle(req);
  if (!same(req.body.code || '', setupCode)) throw err('Mã thiết lập không đúng', 401);
  const c = await hashed(req.body.password);
  if (cred) throw err('Đã đặt mật khẩu trước đó', 409);
  cred = c; store.save('auth', cred); ok(); issue(req, res);
}
// Đổi mật khẩu thì các thiết bị khác phải đăng nhập lại.
async function change(req) {
  const ok = throttle(req);
  if (!await check(req.body.old)) throw err('Mật khẩu hiện tại không đúng', 403);
  cred = await hashed(req.body.password); store.save('auth', cred); ok();
  const keep = sha(sidOf(req)); for (const k of sessions.keys()) if (k !== keep) sessions.delete(k); saveSessions();
}
function logout(req, res) {
  const sid = sidOf(req);
  if (sid) { sessions.delete(sha(sid)); saveSessions(); }
  res.setHeader('Set-Cookie', 'ac_sid=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0' + secure(req));
}
module.exports = { who, sameOrigin, login, setup, change, logout, needsSetup: () => !cred, setupCode: () => (cred ? null : setupCode) };
