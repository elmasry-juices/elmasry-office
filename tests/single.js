// The single-account flow: one login (the owner), the team is avatars with tasks.
// node tests/single.js   (add MULTI_ACCOUNT=1 to prove the role code still works)
process.env.PORT = process.env.PORT || '3131';
const fs = require('fs');
require('../server');
const { db, ready } = require('../db');

const B = 'http://localhost:' + process.env.PORT;
const P = (p, form, cookie) => fetch(B + p, { method: 'POST', redirect: 'manual',
  headers: Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, cookie ? { Cookie: cookie } : {}),
  body: new URLSearchParams(form) });
const G = (p, cookie) => fetch(B + p, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
const ck = r => (r.headers.get('set-cookie') || '').split(';')[0];
let pass = 0, fail = 0;
const ok = (n, v) => { if (v) { pass++; console.log('PASS ' + n); } else { fail++; console.log('**FAIL** ' + n); } };

(async () => {
  const mode = await ready;
  await new Promise(r => setTimeout(r, 400));
  console.log('engine: ' + mode + ' · MULTI_ACCOUNT=' + (process.env.MULTI_ACCOUNT === '1'));

  let pw = process.env.OWNER_PASSWORD;
  if (!pw) {
    try { pw = fs.readFileSync(__dirname + '/../data/FIRST-LOGIN.txt', 'utf8').match(/password: (\S+)/)[1]; }
    catch (e) { console.log('no owner password available'); process.exit(1); }
  }

  for (const p of ['/', '/board', '/team', '/settings']) {
    const r = await G(p);
    ok('no session ' + p + ' -> /login', r.status === 303 && (r.headers.get('location') || '') === '/login');
  }
  const r0 = await P('/login', { u: 'mahmoud', p: pw });
  const owner = ck(r0);
  ok('owner login -> 303 + cookie', r0.status === 303 && !!owner);

  const team = await (await G('/team', owner)).text();
  ok('team page has no login-name field', !team.includes('name="username"'));
  ok('team page has no password field', !team.includes('name="password"'));
  ok('team page has no account column', !team.includes('>الحساب<'));
  ok('team page still adds a member', team.includes('action="/member/new"'));

  const accBefore = Number((await db.prepare('SELECT count(*) c FROM accounts').get()).c);
  const r1 = await P('/member/new', { name: 'كريم فتحي', title: 'سواق توصيل', dept: 'deliv',
    resp: 'توصيل الأوردرات', color: '#D9A94A' }, owner);
  ok('add member with no login -> 303', r1.status === 303);
  const km = await db.prepare('SELECT * FROM members WHERE name=? ORDER BY id DESC LIMIT 1').get('كريم فتحي');
  ok('member exists as an avatar', !!km && km.dept === 'deliv' && km.title === 'سواق توصيل');
  const accAfter = Number((await db.prepare('SELECT count(*) c FROM accounts').get()).c);
  ok('no account created for the member', accAfter === accBefore &&
    !(await db.prepare('SELECT id FROM accounts WHERE member_id=?').get(km.id)));

  const st = await (await G('/settings', owner)).text();
  ok('settings has no client account screen', !st.includes('حساب عميل') && !st.includes('action="/account/client"'));
  ok('settings says one account', st.includes('حساب واحد'));
  const clientsBefore = Number((await db.prepare("SELECT count(*) c FROM accounts WHERE role='client'").get()).c);
  const r2 = await P('/account/client', { project_id: '2', username: 'nour' + Date.now(), password: 'nour-pass-2026' }, owner);
  ok('client route is inert', r2.status === 303 &&
    Number((await db.prepare("SELECT count(*) c FROM accounts WHERE role='client'").get()).c) === clientsBefore);

  const r3 = await P('/task/new', { title: 'تسليم أوردر كبير', owner_id: String(km.id), dept: 'deliv',
    due: 'اليوم', status: 'new' }, owner);
  ok('assign a task to the new member -> 303', r3.status === 303);
  const task = await db.prepare('SELECT * FROM tasks WHERE title=? ORDER BY id DESC LIMIT 1').get('تسليم أوردر كبير');
  ok('task starts in جديد', !!task && task.status === 'new' && task.owner_id === km.id);

  await P('/task/' + task.id + '/advance', {}, owner);
  await P('/task/' + task.id + '/advance', {}, owner);
  const moved = await db.prepare('SELECT status FROM tasks WHERE id=?').get(task.id);
  ok('two moves land in بانتظار المراجعة', moved.status === 'review');

  const board = await (await G('/board', owner)).text();
  ok('task is still there after a fresh page load', board.includes('تسليم أوردر كبير'));
  const home = await (await G('/?m=' + km.id, owner)).text();
  ok('member card lists the task', home.includes('تسليم أوردر كبير'));
  ok('member card carries no login wording', !home.includes('اسم المستخدم'));
  ok('pages declare a mobile viewport', home.includes('width=device-width'));

  await P('/demo/clear', {}, owner);
  ok('demo reset keeps the member he added', !!(await db.prepare('SELECT id FROM members WHERE id=?').get(km.id)));
  ok('demo reset keeps the task he added', !!(await db.prepare('SELECT id FROM tasks WHERE id=?').get(task.id)));

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERROR ' + e.stack); process.exit(1); });
