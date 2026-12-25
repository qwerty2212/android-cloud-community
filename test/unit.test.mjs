import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as P from '../public/protocol.js';
const require = createRequire(import.meta.url);
const { Demuxer, DeviceMessages } = require('../lib/demux.js');
const { DEVICES, VERSIONS, screenOf } = require('../lib/catalog.js');
const hex = (b) => Buffer.from(b).toString('hex');

test('tách gói đúng dù TCP cắt ở bất kỳ chỗ nào', () => {
  const pkt = (flags, body) => { const h = Buffer.alloc(12); h[0] = flags; h.writeUInt32BE(77, 4); h.writeUInt32BE(body.length, 8); return Buffer.concat([h, body]); };
  const ses = Buffer.alloc(12); ses[0] = 0x80; ses.writeUInt32BE(1080, 4); ses.writeUInt32BE(2400, 8);
  const all = Buffer.concat([Buffer.from('h264'), ses, pkt(0x40, Buffer.from('cfg')), pkt(0x20, Buffer.from('key!')), pkt(0, Buffer.from('p'))]);
  for (let step = 1; step <= all.length; step++) {
    const got = [];
    const d = new Demuxer({ hasSession: true, onCodec: (c) => got.push(c.toString(16)), onPacket: (p) => got.push(p.session ? `${p.width}x${p.height}` : `${+p.config}${+p.key}${p.raw.subarray(12)}`) });
    for (let i = 0; i < all.length; i += step) d.push(all.subarray(i, i + step));
    assert.deepEqual(got, ['68323634', '1080x2400', '10cfg', '01key!', '00p']);
  }
});
test('đọc bảng tạm tiếng Việt từ thiết bị', () => {
  const t = Buffer.from('Xin chào'), m = Buffer.concat([Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 9, 0, 0, 0, 0, t.length]), t]), got = [];
  const d = new DeviceMessages((s) => got.push(s)); for (const b of m) d.push(Buffer.from([b]));
  assert.deepEqual(got, ['Xin chào']);
});
test('tin điều khiển đúng định dạng scrcpy 5.2', () => {
  assert.equal(hex(P.key(1, 66, 1)), '00010000004200000000' + '00000001');
  assert.equal(hex(P.touch(0, 2, 100, 200, 1080, 1920)), '0200' + '0000000000000002' + '00000064' + '000000c8' + '0438' + '0780' + 'ffff' + '00000000' + '00000000');
  assert.equal(hex(P.scroll(1, 2, 3, 4, 0, -16)), '03' + '00000001' + '00000002' + '0003' + '0004' + '0000' + '8000' + '00000000');
  assert.equal(hex(P.clipboard('é', true)), '09' + '0000000000000000' + '01' + '00000002' + 'c3a9');
  assert.equal(P.avcCodec(new Uint8Array([0, 0, 0, 1, 0x67, 0x42, 0xc0, 0x29, 1])), 'avc1.42c029');
});
test('danh mục máy hợp lệ', () => {
  assert.equal(new Set(DEVICES.map((d) => d.id)).size, DEVICES.length);
  assert.equal(new Set(VERSIONS.map((d) => d.api)).size, VERSIONS.length);
  for (const d of DEVICES) { const s = screenOf(d, true); assert.ok(s.w % 8 === 0 || s.w === d.w); assert.ok(Math.abs(s.w / s.dpi / (d.w / d.dpi) - 1) < 0.05, d.id); assert.ok(d.h > d.w && d.w / (d.dpi / 160) >= 340, d.id); }
});
