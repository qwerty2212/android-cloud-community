'use strict';
// Tách luồng TCP của scrcpy 5.2 thành từng gói. Xem doc/develop.md, mục "Video and audio".
class Demuxer {
  constructor({ hasSession, onCodec, onPacket }) {
    this.o = { hasSession, onCodec, onPacket };
    this.buf = Buffer.alloc(0); this.codec = null;
  }
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      const b = this.buf;
      if (this.codec === null) {
        if (b.length < 4) return;
        this.codec = b.readUInt32BE(0); this.buf = b.subarray(4); this.o.onCodec(this.codec); continue;
      }
      if (b.length < 12) return;
      if (this.o.hasSession && b[0] & 0x80) { // gói phiên: đổi kích thước hoặc xoay
        this.o.onPacket({ session: true, width: b.readUInt32BE(4), height: b.readUInt32BE(8), raw: b.subarray(0, 12) });
        this.buf = b.subarray(12); continue;
      }
      const size = b.readUInt32BE(8);
      if (size > 32 << 20) throw new Error('Gói dữ liệu bất thường: ' + size);
      if (b.length < 12 + size) return;
      this.o.onPacket({ session: false, config: !!(b[0] & 0x40), key: !!(b[0] & 0x20), raw: b.subarray(0, 12 + size) });
      this.buf = b.subarray(12 + size);
    }
  }
}
// Tin từ thiết bị: 0 = bảng tạm, 1 = xác nhận bảng tạm, 2 = UHID.
class DeviceMessages {
  constructor(onClipboard) { this.on = onClipboard; this.buf = Buffer.alloc(0); }
  push(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length) {
      const b = this.buf; let n;
      if (b[0] === 0) { if (b.length < 5) return; n = 5 + b.readUInt32BE(1); }
      else if (b[0] === 1) n = 9;
      else if (b[0] === 2) { if (b.length < 5) return; n = 5 + b.readUInt16BE(3); }
      else throw new Error('Tin thiết bị không rõ loại: ' + b[0]);
      if (b.length < n) return;
      if (b[0] === 0) this.on(b.toString('utf8', 5, n));
      this.buf = b.subarray(n);
    }
  }
}
module.exports = { Demuxer, DeviceMessages };
