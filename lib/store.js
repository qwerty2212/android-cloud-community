'use strict';
const fs = require('fs');
const path = require('path');
const { DATA } = require('./config');
const file = (n) => path.join(DATA, n + '.json');
exports.load = (n, dflt) => {
  let raw;
  try { raw = fs.readFileSync(file(n), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return dflt; throw e; }
  return JSON.parse(raw); // tệp hỏng thì dừng, không âm thầm ghi đè
};
exports.save = (n, v) => {
  const t = file(n) + '.tmp';
  fs.writeFileSync(t, JSON.stringify(v, null, 2), { mode: 0o600 });
  fs.renameSync(t, file(n));
};
