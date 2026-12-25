// Tin điều khiển scrcpy 5.2 (trình duyệt -> thiết bị). Mọi số đều big-endian.
export const KEY = { HOME: 3, BACK: 4, UP: 19, DOWN: 20, LEFT: 21, RIGHT: 22, VOL_UP: 24, VOL_DOWN: 25, POWER: 26, TAB: 61, ENTER: 66, DEL: 67, PAGE_UP: 92, PAGE_DOWN: 93, FWD_DEL: 112, MOVE_HOME: 122, MOVE_END: 123, APPS: 187 };
export const META_CTRL = 0x1000, META_SHIFT = 1;
const enc = new TextEncoder();
const make = (n, type) => { const v = new DataView(new ArrayBuffer(n)); v.setUint8(0, type); return v; };
export function key(action, code, meta = 0) { const v = make(14, 0); v.setUint8(1, action); v.setUint32(2, code); v.setUint32(10, meta); return v.buffer; }
export function text(s) { const b = enc.encode(s), v = make(5 + b.length, 1); v.setUint32(1, b.length); new Uint8Array(v.buffer).set(b, 5); return v.buffer; }
export function touch(action, id, x, y, w, h) {
  const v = make(32, 2);
  v.setUint8(1, action); v.setBigUint64(2, BigInt(id)); v.setInt32(10, x); v.setInt32(14, y); v.setUint16(18, w); v.setUint16(20, h);
  v.setUint16(22, action === 1 || action === 3 ? 0 : 0xffff); return v.buffer;
}
export function scroll(x, y, w, h, dx, dy) {
  const v = make(21, 3), f = (n) => Math.max(-0x8000, Math.min(0x7fff, Math.round((n / 16) * 0x8000)));
  v.setInt32(1, x); v.setInt32(5, y); v.setUint16(9, w); v.setUint16(11, h); v.setInt16(13, f(dx)); v.setInt16(15, f(dy)); return v.buffer;
}
export function clipboard(s, paste) { const b = enc.encode(s), v = make(14 + b.length, 9); v.setUint8(9, paste ? 1 : 0); v.setUint32(10, b.length); new Uint8Array(v.buffer).set(b, 14); return v.buffer; }
export const simple = (type) => make(1, type).buffer; // 5 mở thông báo, 7 đóng, 11 xoay, 17 xin khung mới
// Đọc phần đầu 12 byte của gói hình/tiếng.
export function header(v, o = 0) {
  const b = v.getUint8(o);
  if (b & 0x80) return { session: true, width: v.getUint32(o + 4), height: v.getUint32(o + 8) };
  return { session: false, config: !!(b & 0x40), key: !!(b & 0x20), pts: (v.getUint32(o) & 0x1fffffff) * 2 ** 32 + v.getUint32(o + 4) };
}
// Chuỗi codec cho WebCodecs, lấy từ SPS trong gói cấu hình H.264.
export function avcCodec(u8) {
  for (let i = 0; i + 6 < u8.length; i++) if (u8[i] === 0 && u8[i + 1] === 0 && u8[i + 2] === 1 && (u8[i + 3] & 31) === 7) return 'avc1.' + [...u8.subarray(i + 4, i + 7)].map((x) => x.toString(16).padStart(2, '0')).join('');
  return null;
}
