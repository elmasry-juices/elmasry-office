process.env.PORT = '3107';
require('../server');
const fs = require('fs');
const { db } = require('../db');
const B = 'http://localhost:3107';
const pw = fs.readFileSync('../data/FIRST-LOGIN.txt', 'utf8').match(/password: (\S+)/)[1];
const P = (p, form, cookie) => fetch(B + p, { method: 'POST', redirect: 'manual',
  headers: Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, cookie ? { Cookie: cookie } : {}),
  body: new URLSearchParams(form) });
const G = (p, cookie) => fetch(B + p, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
const ck = r => (r.headers.get('set-cookie') || '').split(';')[0];
const ok = (n, v) => console.log((v ? 'PASS ' : '**FAIL** ') + n);
(async () => {
  await new Promise(r => setTimeout(r, 400));
  db.exec("UPDATE accounts SET locked_until=NULL, failed=0 WHERE username='nour'");
  const owner = ck(await P('/login', { u: 'mahmoud', p: pw }));
  const karim = db.prepare("SELECT id FROM members WHERE name='كريم فتحي'").get();
  if (karim) {
    await P('/task/new', { title: 'تسليم أوردر سموحة', project_id: '1', owner_id: String(karim.id),
      dept: 'deliv', due: new Date(Date.now() + 864e5).toISOString().slice(0, 10), status: 'new', output: 'أوردر مسلّم' }, owner);
    const t = db.prepare("SELECT id,status FROM tasks WHERE title='تسليم أوردر سموحة'").get();
    const mck = ck(await P('/login', { u: 'karim', p: 'karim-pass-2026' }));
    const mb = await (await G('/board', mck)).text();
    ok('member board shows own new task', mb.includes('تسليم أوردر سموحة'));
    ok('member board shows only own tasks', (mb.match(/class="tc"/g) || []).length === db.prepare('SELECT count(*) c FROM tasks WHERE owner_id=?').get(karim.id).c);
    await P('/task/' + t.id + '/advance', {}, mck);
    ok('member advances own task new->doing', db.prepare('SELECT status FROM tasks WHERE id=?').get(t.id).status === 'doing');
    await P('/task/' + t.id + '/advance', {}, mck);
    ok('member advances own task doing->review', db.prepare('SELECT status FROM tasks WHERE id=?').get(t.id).status === 'review');
    ok('member cannot hand off to another dept',
      (await P('/task/' + t.id + '/handoff', { dept: 'mkt', note: 'x' }, mck)).status === 303 &&
      db.prepare('SELECT dept FROM tasks WHERE id=?').get(t.id).dept === 'deliv');
  }
  const cck = ck(await P('/login', { u: 'nour', p: 'nour-pass-2026' }));
  const ch = await (await G('/', cck)).text();
  const rows = (ch.match(/class="trow"/g) || []).length;
  const p2 = db.prepare('SELECT count(*) c FROM tasks WHERE project_id=2').get().c;
  ok('client portal lists exactly its project tasks (' + rows + '/' + p2 + ')', rows === p2);
  const foreign = db.prepare('SELECT title FROM tasks WHERE project_id<>2').all().map(r => r.title);
  ok('client sees no other project titles', !foreign.some(t => ch.includes(t)));
  console.log('--- done');
  process.exit(0);
})();
