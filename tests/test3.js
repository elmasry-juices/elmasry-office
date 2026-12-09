process.env.PORT = '3105';
require('../server');
const fs = require('fs');
const { db } = require('../db');
const B = 'http://localhost:3105';
const pw = fs.readFileSync('../data/FIRST-LOGIN.txt', 'utf8').match(/password: (\S+)/)[1];
const P = (p, form, cookie) => fetch(B + p, { method: 'POST', redirect: 'manual',
  headers: Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, cookie ? { Cookie: cookie } : {}),
  body: new URLSearchParams(form) });
const G = (p, cookie) => fetch(B + p, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
const txt = async r => (await r.text());
const ck = r => (r.headers.get('set-cookie') || '').split(';')[0];
const ok = (n, v) => console.log((v ? 'PASS ' : '**FAIL** ') + n);
(async () => {
  await new Promise(r => setTimeout(r, 500));
  db.exec("DELETE FROM accounts WHERE username IN ('karim','nour'); DELETE FROM members WHERE name='كريم فتحي'; DELETE FROM sessions;");
  // 1. no session
  let r = await G('/'); ok('no session GET / -> 303', r.status === 303);
  ok('  redirects to /login', (r.headers.get('location') || '') === '/login');
  r = await G('/board'); ok('no session GET /board -> 303', r.status === 303);
  r = await G('/team'); ok('no session GET /team -> 303', r.status === 303);
  r = await G('/settings'); ok('no session GET /settings -> 303', r.status === 303);
  const loginHtml = await txt(await G('/login'));
  ok('login page has no member names', !loginHtml.includes('سارة') && !loginHtml.includes('أحمد'));
  r = await G('/office.svg'); ok('artwork asset public 200', r.status === 200);
  // 2. bad login
  r = await P('/login', { u: 'mahmoud', p: 'wrong-password' }); ok('wrong password -> 401', r.status === 401);
  ok('  no cookie issued', !r.headers.get('set-cookie'));
  // 3. owner login
  r = await P('/login', { u: 'mahmoud', p: pw });
  const ownerCk = ck(r);
  const setc = r.headers.get('set-cookie') || '';
  ok('owner login -> 303', r.status === 303);
  ok('  cookie HttpOnly + SameSite=Lax', /HttpOnly/.test(setc) && /SameSite=Lax/.test(setc));
  r = await G('/', ownerCk); const home = await txt(r);
  ok('owner sees office data', r.status === 200 && home.includes('التشغيل والكاشير'));
  ok('owner sees team names', home.includes('سارة'));
  // 4. member with own account
  r = await P('/member/new', { name: 'كريم فتحي', title: 'سواق توصيل', dept: 'deliv',
    username: 'karim', password: 'karim-pass-2026', resp: 'توصيل الأوردرات', color: '#D9A94A' }, ownerCk);
  ok('owner creates member+account -> 303', r.status === 303);
  const kmid = db.prepare('SELECT id FROM members WHERE name=?').get('كريم فتحي').id;
  ok('account linked to member', !!db.prepare('SELECT id FROM accounts WHERE username=? AND member_id=?').get('karim', kmid));
  ok('password not stored in clear', !JSON.stringify(db.prepare('SELECT * FROM accounts WHERE username=?').get('karim')).includes('karim-pass-2026'));
  r = await P('/login', { u: 'karim', p: 'karim-pass-2026' });
  const memCk = ck(r); ok('member login -> 303', r.status === 303);
  const memHome = await txt(await G('/', memCk));
  ok('member sees own name', memHome.includes('كريم فتحي'));
  ok('member does NOT see other members', !memHome.includes('سارة') && !memHome.includes('أحمد'));
  ok('member sees no owner-only nav', !memHome.includes('/settings'));
  r = await G('/settings', memCk); ok('member /settings -> 303', r.status === 303);
  r = await G('/task/new', memCk); ok('member /task/new -> 303', r.status === 303);
  // member cannot advance someone else's task
  const other = db.prepare(`SELECT id,status FROM tasks WHERE owner_id<>? AND status<>'done' LIMIT 1`).get(kmid);
  await P('/task/' + other.id + '/advance', {}, memCk);
  ok('member cannot move another person\'s task',
    db.prepare('SELECT status FROM tasks WHERE id=?').get(other.id).status === other.status);
  // member can advance own
  const own = db.prepare('SELECT id FROM tasks WHERE owner_id=? AND status=? LIMIT 1').get(kmid, 'new');
  if (own) { await P('/task/' + own.id + '/advance', {}, memCk);
    ok('member can move own task', db.prepare('SELECT status FROM tasks WHERE id=?').get(own.id).status === 'doing'); }
  else console.log('(no own task to move)');
  // 5. client account
  await P('/account/client', { project_id: '2', username: 'nour', password: 'nour-pass-2026' }, ownerCk);
  r = await P('/login', { u: 'nour', p: 'nour-pass-2026' });
  const clCk = ck(r); ok('client login -> 303', r.status === 303);
  const clHome = await txt(await G('/', clCk));
  ok('client sees portal', clHome.includes('بوابة العميل'));
  ok('client sees no people', !clHome.includes('سارة') && !clHome.includes('كريم'));
  const clTasks = db.prepare('SELECT count(*) c FROM tasks WHERE project_id=2').get().c;
  ok('client board only own project', (clHome.match(/class="tc"/g) || []).length === clTasks);
  // 6. logout + tampering
  r = await P('/logout', {}, memCk); ok('logout -> 303', r.status === 303);
  r = await G('/', memCk); ok('old cookie dead after logout', r.status === 303);
  r = await G('/', 'sid=deadbeef'); ok('forged session rejected', r.status === 303);
  db.prepare("INSERT INTO sessions (id,account_id,created_at,expires_at,ua) VALUES ('x',1,'2020-01-01','2020-01-02','t')").run();
  r = await G('/', 'sid=x'); ok('expired/garbage session rejected', r.status === 303);
  // 7. lockout
  for (let i = 0; i < 5; i++) await P('/login', { u: 'nour', p: 'nope' + i });
  const acc = db.prepare('SELECT failed,locked_until FROM accounts WHERE username=?').get('nour');
  ok('5 bad tries locks the account', !!acc.locked_until);
  r = await P('/login', { u: 'nour', p: 'nour-pass-2026' });
  ok('locked account cannot log in even with right password', r.status === 401);
  console.log('--- done');
  process.exit(0);
})();
