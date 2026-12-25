import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
process.env.AC_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-'));
const auth = createRequire(import.meta.url)('../lib/auth.js');
test.after(() => fs.rmSync(process.env.AC_DATA, { recursive: true, force: true }));
const req = (cookie, body = {}, from = '192.168.1.5') => ({ socket: { remoteAddress: from }, headers: cookie ? { cookie } : {}, body });
const enter = async (f, r) => { let c; await f(r, { setHeader: (k, v) => { c = v.split(';')[0]; } }); return c; };
const A = 'mat-khau-dai-1', B = 'mat-khau-dai-2';

test('đặt mật khẩu lần đầu cần đúng mã thiết lập, và chỉ đặt được một lần', async () => {
  const code = auth.setupCode(); assert.equal(auth.needsSetup(), true); assert.equal(auth.who(req()), false);
  await assert.rejects(enter(auth.login, req(null, { password: A }))); await assert.rejects(enter(auth.setup, req(null, { code: 'sai', password: A }))); await assert.rejects(enter(auth.setup, req(null, { code, password: 'ngan' })));
  const c = await enter(auth.setup, req(null, { code, password: A })); assert.equal(auth.who(req(c)), true);
  assert.equal(auth.needsSetup(), false); assert.equal(auth.setupCode(), null); await assert.rejects(enter(auth.setup, req(null, { code, password: B })));
  for (const f of ['auth', 'sessions']) assert.ok(!fs.readFileSync(path.join(process.env.AC_DATA, f + '.json'), 'utf8').match(new RegExp(A + '|' + c.split('=')[1])), f);
});
test('đổi mật khẩu thì thiết bị khác phải đăng nhập lại', async () => {
  const c1 = await enter(auth.login, req(null, { password: A })), c2 = await enter(auth.login, req(null, { password: A }));
  await assert.rejects(auth.change(req(c1, { old: 'sai', password: B }))); await auth.change(req(c1, { old: A, password: B }));
  assert.equal(auth.who(req(c1)), true); assert.equal(auth.who(req(c2)), false);
  await assert.rejects(enter(auth.login, req(null, { password: A }))); await enter(auth.logout, req(c1)); assert.equal(auth.who(req(c1)), false); assert.equal(auth.who(req('ac_sid=la')), false);
});
test('sai quá 8 lần thì bị chặn theo địa chỉ', async () => {
  const bad = req(null, { password: 'sai' }, '10.0.0.9'); for (let k = 0; k < 8; k++) await assert.rejects(enter(auth.login, bad), (e) => e.status === 401);
  await assert.rejects(enter(auth.login, { ...bad, body: { password: B } }), (e) => e.status === 429); assert.ok(await enter(auth.login, req(null, { password: B }, '10.0.0.10')));
});
test('chặn yêu cầu từ trang khác', () => {
  const o = (origin) => auth.sameOrigin({ headers: { host: 'may:8790', origin } }); assert.deepEqual([o('http://may:8790'), o('http://la.example'), o(undefined), o('null')], [true, false, false, false]);
});
