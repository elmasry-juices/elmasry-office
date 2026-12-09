process.env.PORT = '3101';
require('../server');
const { db, cairoDate } = require('../db');
const B = 'http://localhost:3101';
const post = async (p, form, cookie) => {
  const h = { 'Content-Type': 'application/x-www-form-urlencoded' };
  if (cookie) h.Cookie = cookie;
  const r = await fetch(B + p, { method: 'POST', headers: h, body: new URLSearchParams(form), redirect: 'manual' });
  return r.status;
};
const get = async (p, cookie) => {
  const r = await fetch(B + p, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: r.status, text: await r.text() };
};
(async () => {
  await new Promise(r => setTimeout(r, 400));
  console.log('POST member/new ->', await post('/member/new', { name: 'سارة عبد الله', title: 'مسؤول جودة', dept: 'prod', color: '#5C9A3E', resp: 'متابعة جودة العصير والتغليف' }));
  const mid = db.prepare('SELECT id FROM members WHERE name=?').get('سارة عبد الله').id;
  console.log('new member id', mid);
  console.log('POST task/new ->', await post('/task/new', { title: 'مراجعة مخزون المانجو', project_id: '1', owner_id: String(mid), dept: 'prod', due: cairoDate(1), status: 'new', output: 'تقرير مخزون محدث', needs_decision: '1' }));
  const tid = db.prepare('SELECT id FROM tasks WHERE title=?').get('مراجعة مخزون المانجو').id;
  console.log('new task id', tid);
  console.log('advance ->', await post('/task/' + tid + '/advance', {}), await post('/task/' + tid + '/advance', {}));
  console.log('db row:', JSON.stringify(db.prepare('SELECT status,needs_decision,due FROM tasks WHERE id=?').get(tid)));
  const b = await get('/board');
  console.log('board has new task:', b.text.includes('مراجعة مخزون المانجو'), '| status=review shown:', b.text.includes('بانتظار المراجعة'));
  const h = await get('/');
  console.log('office has new avatar:', h.text.includes('سارة'), '| size', h.text.length);
  const m = await get('/', 'role=m:' + mid);
  console.log('member view: own name', m.text.includes('سارة عبد الله'), '| sees other member?', m.text.includes('أحمد سمير'));
  const c = await get('/', 'role=client:2');
  console.log('client view: portal', c.text.includes('بوابة العميل'), '| leaks member?', c.text.includes('سارة عبد الله'));
  console.log('member hitting /settings ->', (await get('/settings', 'role=m:' + mid)).status);
  console.log('handoff ->', await post('/task/' + tid + '/handoff', { dept: 'deliv', note: 'الطلب الكبير اتسلم للتوصيل' }));
  console.log('handoff row:', JSON.stringify(db.prepare('SELECT from_dept,to_dept,note FROM handoffs ORDER BY id DESC LIMIT 1').get()));
  console.log('MEMBER_ID=' + mid, 'TASK_ID=' + tid);
  process.exit(0);
})();
