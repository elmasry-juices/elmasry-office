process.env.PORT = '3102';
require('../server');
const { db } = require('../db');
const B = 'http://localhost:3102';
(async () => {
  await new Promise(r => setTimeout(r, 400));
  const r = await fetch(B + '/board');
  const t = await r.text();
  console.log('AFTER RESTART board status', r.status, '| has task:', t.includes('مراجعة مخزون المانجو'), '| has member:', t.includes('سارة عبد الله'));
  console.log('counts:', JSON.stringify(db.prepare('SELECT (SELECT count(*) FROM members) m,(SELECT count(*) FROM tasks) t,(SELECT count(*) FROM handoffs) h,(SELECT count(*) FROM events) e').get()));
  process.exit(0);
})();
