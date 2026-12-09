// One suite, both engines. Runs the server in-process and exercises it over HTTP.
// SQLite: node tests/suite.js
// Postgres: DATABASE_URL=postgres://... OWNER_PASSWORD=... node tests/suite.js
process.env.PORT = process.env.PORT || '3121';
const fs = require('fs');
require('../server');
const { db, ready, cairoDate } = require('../db');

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
  console.log('engine: ' + mode);

  let pw = process.env.OWNER_PASSWORD;
  if (!pw) {
    try { pw = fs.readFileSync(__dirname + '/../data/FIRST-LOGIN.txt', 'utf8').match(/password: (\S+)/)[1]; }
    catch (e) { console.log('no owner password available'); process.exit(1); }
  }

  // no session
  for (const p of ['/', '/board', '/team', '/settings']) {
    const r = await G(p);
    ok('no session ' + p + ' -> 303 /login', r.status === 303 && (r.headers.get('location') || '') === '/login');
  }
  const loginHtml = await (await G('/login')).text();
  ok('login page carries no data', !loginHtml.includes('مريم') && !loginHtml.includes('خالد'));
  ok('static art is public', (await G('/office.svg')).status === 200);

  // bad + good login
  let r = await P('/login', { u: 'mahmoud', p: 'wrong-' + Date.now() });
  ok('wrong password -> 401, no cookie', r.status === 401 && !r.headers.get('set-cookie'));
  r = await P('/login', { u: 'mahmoud', p: pw });
  const owner = ck(r);
  const setc = r.headers.get('set-cookie') || '';
  ok('owner login -> 303', r.status === 303);
  ok('cookie HttpOnly + SameSite=Lax', /HttpOnly/.test(setc) && /SameSite=Lax/.test(setc));
  const home = await (await G('/', owner)).text();
  ok('owner sees the office', home.includes('التشغيل والكاشير'));
  ok('owner sees team names', home.includes('مريم') && home.includes('خالد'));

  // member with own account
  const uname = 'karim' + String(Date.now()).slice(-5);
  r = await P('/member/new', { name: 'كريم فتحي', title: 'سواق توصيل', dept: 'deliv',
    username: uname, password: 'karim-pass-2026', resp: 'توصيل الأوردرات', color: '#D9A94A' }, owner);
  ok('owner adds member + account -> 303', r.status === 303);
  const km = await db.prepare('SELECT id FROM members WHERE name=? ORDER BY id DESC LIMIT 1').get('كريم فتحي');
  ok('account linked to the new member',
    !!(await db.prepare('SELECT id FROM accounts WHERE username=? AND member_id=?').get(uname, km.id)));
  const row = await db.prepare('SELECT * FROM accounts WHERE username=?').get(uname);
  ok('password not stored in clear', !JSON.stringify(row).includes('karim-pass-2026'));
  ok('password is a scrypt hash + salt', row.pw_hash.length === 128 && row.pw_salt.length === 32);

  r = await P('/login', { u: uname, p: 'karim-pass-2026' });
  const mem = ck(r);
  ok('member login -> 303', r.status === 303);
  const mhome = await (await G('/', mem)).text();
  ok('member sees own name', mhome.includes('كريم فتحي'));
  ok('member does not see other members', !mhome.includes('مريم') && !mhome.includes('خالد'));
  ok('member has no settings link', !mhome.includes('href="/settings"'));
  ok('member blocked from /settings', (await G('/settings', mem)).status === 303);
  ok('member blocked from /task/new', (await G('/task/new', mem)).status === 303);

  // tasks
  const other = await db.prepare("SELECT id,status FROM tasks WHERE owner_id<>? AND status<>'done' LIMIT 1").get(km.id);
  await P('/task/' + other.id + '/advance', {}, mem);
  const otherAfter = await db.prepare('SELECT status FROM tasks WHERE id=?').get(other.id);
  ok('member cannot move someone else\'s task', otherAfter.status === other.status);
  ok('member cannot hand off a task',
    (await P('/task/' + other.id + '/handoff', { dept: 'mkt', note: 'x' }, mem)).status === 303);

  await P('/task/new', { title: 'تسليم أوردر سموحة', project_id: '1', owner_id: String(km.id),
    dept: 'deliv', due: cairoDate(1), status: 'new', output: 'أوردر مسلّم' }, owner);
  const mine = await db.prepare('SELECT id FROM tasks WHERE title=? ORDER BY id DESC LIMIT 1').get('تسليم أوردر سموحة');
  ok('owner assigned a task', !!mine);
  const mb = await (await G('/board', mem)).text();
  ok('member board shows own task', mb.includes('تسليم أوردر سموحة'));
  const mineCount = (await db.prepare('SELECT count(*) c FROM tasks WHERE owner_id=?').get(km.id)).c;
  ok('member board shows only own tasks (' + (mb.match(/class="tc"/g) || []).length + '/' + mineCount + ')',
    (mb.match(/class="tc"/g) || []).length === Number(mineCount));
  await P('/task/' + mine.id + '/advance', {}, mem);
  ok('member moves own task new->doing',
    (await db.prepare('SELECT status FROM tasks WHERE id=?').get(mine.id)).status === 'doing');
  await P('/task/' + mine.id + '/advance', {}, mem);
  ok('member moves own task doing->review',
    (await db.prepare('SELECT status FROM tasks WHERE id=?').get(mine.id)).status === 'review');

  // handoff as owner
  await P('/task/' + mine.id + '/handoff', { dept: 'ops', note: 'اتسلم للتشغيل' }, owner);
  const ho = await db.prepare('SELECT from_dept,to_dept FROM tasks t JOIN handoffs h ON h.task_id=t.id WHERE t.id=?').get(mine.id);
  ok('owner handoff moves the department and records it', ho && ho.to_dept === 'ops');

  // client
  const cuname = 'nour' + String(Date.now()).slice(-5);
  await P('/account/client', { project_id: '2', username: cuname, password: 'nour-pass-2026' }, owner);
  r = await P('/login', { u: cuname, p: 'nour-pass-2026' });
  const cl = ck(r);
  ok('client login -> 303', r.status === 303);
  const ch = await (await G('/', cl)).text();
  ok('client sees the portal', ch.includes('بوابة العميل'));
  ok('client sees no people', !ch.includes('كريم') && !ch.includes('مريم'));
  const p2 = (await db.prepare('SELECT count(*) c FROM tasks WHERE project_id=2').get()).c;
  ok('client lists exactly its project tasks (' + (ch.match(/class="trow"/g) || []).length + '/' + p2 + ')',
    (ch.match(/class="trow"/g) || []).length === Number(p2));
  const foreign = (await db.prepare('SELECT title FROM tasks WHERE project_id<>2').all()).map(x => x.title);
  ok('client sees no other project titles', !foreign.some(t => ch.includes(t)));

  // sessions
  await P('/logout', {}, mem);
  ok('logout kills the session', (await G('/', mem)).status === 303);
  ok('forged cookie rejected', (await G('/', 'sid=deadbeef')).status === 303);
  await db.prepare("INSERT INTO sessions (id,account_id,created_at,expires_at,ua) VALUES ('expired-test',1,'2020-01-01','2020-01-02','t')").run();
  ok('expired session rejected', (await G('/', 'sid=expired-test')).status === 303);
  await db.prepare("DELETE FROM sessions WHERE id='expired-test'").run();

  // lockout
  for (let i = 0; i < 5; i++) await P('/login', { u: cuname, p: 'nope' + i });
  const acc = await db.prepare('SELECT locked_until FROM accounts WHERE username=?').get(cuname);
  ok('5 bad tries lock the account', !!acc.locked_until);
  ok('locked account refuses the right password',
    (await P('/login', { u: cuname, p: 'nour-pass-2026' })).status === 401);

  // persistence
  ok('data is in the database, not in memory', !!mine && (await db.prepare('SELECT status FROM tasks WHERE id=?').get(mine.id)).status === 'review');

  // phone: office stage, view switch, person card as a bottom sheet
  const officeHtml = await (await G('/', owner)).text();
  ok('office page ships the phone view switch', officeHtml.includes('data-view="office"') && officeHtml.includes('data-view="list"'));
  ok('office page ships a pan container', officeHtml.includes('id="pan"') && officeHtml.includes('class="pan-inner"'));
  ok('office page ships the bottom sheet', officeHtml.includes('id="sheet"') && officeHtml.includes('id="scrim"'));
  ok('sheet markup has a close button', officeHtml.includes('data-sheet-close'));
  const someOne = await db.prepare('SELECT id, name FROM members ORDER BY id LIMIT 1').get();
  const frag = await G('/panel/m/' + someOne.id, owner);
  const fragHtml = await frag.text();
  ok('person card fragment -> 200', frag.status === 200);
  ok('person card fragment is the card, not a page', fragHtml.includes('بطاقة الشخص') && !fragHtml.includes('<html'));
  ok('person card fragment names the person', fragHtml.includes(someOne.name));
  ok('unknown person fragment -> 404', (await G('/panel/m/999999', owner)).status === 404);
  const deptFrag = await G('/panel/dept/prod', owner);
  ok('dept card fragment -> 200', deptFrag.status === 200 && (await deptFrag.text()).includes('الإنتاج'));
  ok('card fragment needs a session', (await G('/panel/m/' + someOne.id)).status === 303);

  // demo reset, last because it deletes the demo rows
  const before = (await db.prepare('SELECT count(*) c FROM tasks WHERE is_demo=1').get()).c;
  ok('demo rows exist before the reset', Number(before) > 0);
  ok('demo reset -> 303', (await P('/demo/clear', {}, owner)).status === 303);
  const after = (await db.prepare('SELECT count(*) c FROM tasks WHERE is_demo=1').get()).c;
  const real = (await db.prepare('SELECT count(*) c FROM tasks WHERE is_demo=0').get()).c;
  ok('demo reset removes every demo task', Number(after) === 0);
  ok('demo reset keeps the tasks he added', Number(real) > 0);
  ok('demo reset keeps the owner account', !!(await db.prepare("SELECT id FROM accounts WHERE role='owner'").get()));
  ok('healthz answers 200 without a session', (await G('/healthz')).status === 200);

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERROR ' + e.stack); process.exit(1); });
