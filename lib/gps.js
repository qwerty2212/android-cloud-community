'use strict';
const { emu, bad } = require('./phone');
const moving = new Map(); // id -> {timer, points, seg, ...}
const R = 6371000, rad = (d) => (d * Math.PI) / 180;
const point = (p) => {
  const n = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Number(v) : NaN), lat = n(p && p.lat), lon = n(p && p.lon);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw bad('Tọa độ không hợp lệ');
  return { lat, lon };
};
const dist = (a, b) => 2 * R * Math.asin(Math.sqrt(Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2));
const fix = (serial, p, ms = 0) => emu(serial, ['geo', 'fix', p.lon.toFixed(6), p.lat.toFixed(6), '10', '10', (ms * 1.943844).toFixed(1)]);

// Vị trí sau khi đi d mét dọc theo các điểm.
function along(points, d) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], l = dist(a, b);
    if (d <= l) { const k = l ? d / l : 0; return { lat: a.lat + (b.lat - a.lat) * k, lon: a.lon + (b.lon - a.lon) * k, done: false }; }
    d -= l;
  }
  return { ...points[points.length - 1], done: true };
}
const stop = (id) => { const m = moving.get(id); if (m) { clearInterval(m.timer); moving.delete(id); } return m; };
async function set(id, serial, p) { p = point(p); stop(id); await fix(serial, p); return p; }
async function route(id, serial, { points, kmh, loop }, onEnd) {
  if (!Array.isArray(points) || points.length < 2 || points.length > 200) throw bad('Lộ trình cần từ 2 đến 200 điểm');
  points = points.map(point); kmh = Number(kmh);
  if (!(kmh >= 1 && kmh <= 300)) throw bad('Tốc độ phải từ 1 đến 300 km/h');
  if (loop) points = [...points, points[0]];
  const total = points.slice(1).reduce((s, p, i) => s + dist(points[i], p), 0);
  if (total < 1) throw bad('Các điểm trùng nhau');
  stop(id); const v = kmh / 3.6, t0 = Date.now(), m = { kmh, loop: !!loop, total, busy: false, fails: 0 };
  const step = async () => {
    if (m.busy) return; m.busy = true;
    try {
      let d = ((Date.now() - t0) / 1000) * v; if (loop) d %= total;
      const p = along(points, d); m.pos = { lat: p.lat, lon: p.lon };
      await fix(serial, p, p.done ? 0 : v); m.fails = 0;
      if (p.done && moving.get(id) === m) { stop(id); onEnd(m.pos); }
    } catch { if (++m.fails > 5 && moving.get(id) === m) stop(id); } finally { m.busy = false; }
  };
  m.timer = setInterval(step, 1000); moving.set(id, m); await step();
}
const status = (id) => { const m = moving.get(id); return m ? { kmh: m.kmh, loop: m.loop, pos: m.pos } : null; };
module.exports = { set, route, stop, status, point, along, dist, fix };
