process.env.PORT = process.env.PORT || '3109';
require('../server');
const fs = require('fs');
(async () => {
  await new Promise(r => setTimeout(r, 400));
  const B = 'http://localhost:' + process.env.PORT;
  const pw = fs.readFileSync(__dirname + '/../data/FIRST-LOGIN.txt', 'utf8').match(/password: (\S+)/)[1];
  let r = await fetch(B + '/', { redirect: 'manual' });
  console.log('no session GET / ->', r.status, r.headers.get('location'));
  r = await fetch(B + '/login', { method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ u: 'mahmoud', p: pw }) });
  console.log('login ->', r.status, '| cookie:', !!r.headers.get('set-cookie'));
  const ck = (r.headers.get('set-cookie') || '').split(';')[0];
  r = await fetch(B + '/', { headers: { Cookie: ck } });
  const h = await r.text();
  console.log('owner home ->', r.status, '| has office:', h.includes('التشغيل والكاشير'));
  const { db } = require('../db');
  console.log('counts', JSON.stringify(db.prepare('select (select count(*) from members) m,(select count(*) from tasks) t,(select count(*) from projects) p,(select count(*) from accounts) a').get()));
  process.exit(0);
})();
