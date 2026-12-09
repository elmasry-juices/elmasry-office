'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { db, ready, cairoDate, nowIso } = require('./db');
const A = require('./auth');
const { esc, ar, dayLabel, chip, STATUS, NEXT, MEMBER_STATUS } = require('./util');
const V = require('./views');

// One account is exposed (the owner). Member and client roles stay in the code
// and switch back on with MULTI_ACCOUNT=1, without a rebuild.
const MULTI_ACCOUNT = process.env.MULTI_ACCOUNT === '1';

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
// Bundled (Netlify) builds inline the JSON; a plain checkout reads it from disk.
let ZONES;
try { ZONES = require('./public/zones.json'); }
catch (e) { ZONES = JSON.parse(fs.readFileSync(path.join(PUB, 'zones.json'), 'utf8')); }
const TYPES = { '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.woff2': 'font/woff2', '.png': 'image/png', '.js': 'text/javascript; charset=utf-8', '.ico': 'image/x-icon' };

function today() { return cairoDate(0); }

async function loadCtx(acct, sel) {
  const role = { kind: acct.role, memberId: acct.member_id, projectId: acct.project_id };
  const depts = await db.prepare('SELECT * FROM departments ORDER BY sort').all();
  const projects = await db.prepare('SELECT * FROM projects ORDER BY id').all();
  let members = await db.prepare('SELECT * FROM members ORDER BY sort, id').all();
  let tasks = await db.prepare(`SELECT t.*, m.name AS owner_name, p.name AS project_name,
      d.name AS dept_name, d.color AS dept_color
    FROM tasks t LEFT JOIN members m ON m.id = t.owner_id
    LEFT JOIN projects p ON p.id = t.project_id
    LEFT JOIN departments d ON d.key = t.dept ORDER BY t.due, t.id`).all();
  let project = null;
  if (role.kind === 'member') {
    members = members.filter(m => m.id === role.memberId);
    const mine = new Set(members.map(m => m.id));
    tasks = tasks.filter(t => mine.has(t.owner_id));
  } else if (role.kind === 'client') {
    tasks = tasks.filter(t => t.project_id === role.projectId);
    members = [];
    project = projects.find(p => p.id === role.projectId) || null;
  }
  const t = today();
  const open = tasks.filter(x => x.status !== 'done');
  const counts = {
    late: open.filter(x => x.due && x.due < t).length,
    today: open.filter(x => x.due === t).length,
    decision: open.filter(x => x.needs_decision).length,
    review: tasks.filter(x => x.status === 'review').length,
  };
  const events = await db.prepare('SELECT e.*, m.name AS mname FROM events e LEFT JOIN members m ON m.id = e.member_id ORDER BY e.at DESC, e.id DESC LIMIT 60').all();
  const handoffs = await db.prepare(`SELECT h.*, df.name AS from_dept_name, dt.name AS to_dept_name
    FROM handoffs h LEFT JOIN departments df ON df.key = h.from_dept
    LEFT JOIN departments dt ON dt.key = h.to_dept ORDER BY h.at DESC, h.id DESC`).all();
  return { account: acct, role, canEdit: role.kind === 'owner',
    me: role.kind === 'member' ? members[0] : null,
    depts, members, tasks, projects, project, counts, events, handoffs, today: t, sel, zones: ZONES };
}

function send(res, code, body, headers) {
  res.writeHead(code, Object.assign({ 'Content-Type': 'text/html; charset=utf-8',
    'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff' }, headers || {}));
  res.end(body);
}
function redirect(res, to, extra) {
  res.writeHead(303, Object.assign({ Location: to }, extra || {}));
  res.end();
}

/* ---------------- pages ---------------- */

async function teamPage(ctx) {
  const accs = {};
  if (MULTI_ACCOUNT) {
    for (const a of await db.prepare('SELECT username,last_login_at,member_id FROM accounts WHERE member_id IS NOT NULL').all()) accs[a.member_id] = a;
  }
  const rows = ctx.members.map(m => {
    const n = ctx.tasks.filter(t => t.owner_id === m.id && t.status !== 'done').length;
    const d = ctx.depts.find(x => x.key === m.dept);
    const acc = accs[m.id];
    return `<tr><td><b>${esc(m.name)}</b><br><span style="font-size:10.5px;color:var(--muted)">${esc(m.title)}</span></td>
      <td>${esc(d ? d.name : m.dept)}</td>
      ${MULTI_ACCOUNT ? `<td>${acc ? '<span dir="ltr">' + esc(acc.username) + '</span>' + (acc.last_login_at ? '<br><span style="font-size:10px;color:var(--muted)">دخل ' + esc(acc.last_login_at.slice(0, 10)) + '</span>' : '') : '<span style="color:var(--muted)">بدون حساب</span>'}</td>` : ''}
      <td>${ctx.canEdit ? `<form method="post" action="/member/${m.id}/status" class="inline">
          <select name="status" onchange="this.form.submit()">${Object.entries(MEMBER_STATUS).map(([k, v]) => `<option value="${k}" ${m.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></form>`
        : MEMBER_STATUS[m.status]}</td>
      <td>${ar(n)}</td>
      <td>${m.is_demo ? '<span class="tag demo">تجريبي</span>' : ''}</td></tr>`;
  }).join('');
  const acctFields = MULTI_ACCOUNT ? `
      <label class="f">اسم المستخدم<input name="username" required dir="ltr" placeholder="sara" pattern="[A-Za-z0-9._-]{3,32}"></label>
      <label class="f">كلمة السر<input name="password" type="password" required minlength="8" dir="ltr" placeholder="8 حروف على الأقل"></label>` : '';
  const memberNote = MULTI_ACCOUNT
    ? 'العضو بياخد حساب دخول خاص بيه، وبعد كده بيشوف مهامه وبطاقته بس — مش باقي المكتب. إنت اللي بتسلّمه كلمة السر (وبتقدر تغيّرها له من هنا في أي وقت).'
    : 'العضو بيظهر في المكتب كأفاتار ببطاقة ومهام. النسخة دي بحساب واحد بس (إنت)، فمفيش حساب دخول للفريق.';
  const form = ctx.canEdit ? `<section class="card"><span class="kick">${MULTI_ACCOUNT ? 'إضافة عضو + حساب دخول' : 'إضافة عضو'}</span>
    <form method="post" action="/member/new" class="inline" style="margin-top:6px">
      <label class="f">الاسم<input name="name" required maxlength="40" placeholder="اسم الموظف"></label>
      <label class="f">المسمى<input name="title" required maxlength="40" placeholder="مثال: مسؤول إنتاج"></label>
      <label class="f">القسم<select name="dept">${ctx.depts.map(d => `<option value="${d.key}">${esc(d.name)}</option>`).join('')}</select></label>
${acctFields}
      <label class="f">اللون<input name="color" type="color" value="#5C9A3E"></label>
      <label class="f" style="flex:1;min-width:180px">المسؤوليات<input name="resp" maxlength="140" placeholder="سطر واحد"></label>
      <button class="btn" type="submit">إضافة</button>
    </form>
    <div class="note">${memberNote}</div></section>` : '';
  const body = `<main class="wrap" style="grid-template-columns:1fr"><div>
    <section class="card"><h2>${ctx.canEdit ? 'الفريق' : 'بطاقتي'}</h2>
      <table class="tbl"><thead><tr><th>الاسم</th><th>القسم</th>${MULTI_ACCOUNT ? '<th>الحساب</th>' : ''}<th>الحالة (يدوي)</th><th>مهام مفتوحة</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="' + (MULTI_ACCOUNT ? 6 : 5) + '">مفيش أعضاء</td></tr>'}</tbody></table>
    </section>${form}</div></main>`;
  return V.shell({ title: 'الفريق', active: ctx.canEdit ? 'الفريق' : 'بطاقتي', ctx, body });
}

async function settingsPage(ctx) {
  const demo = {
    members: await db.prepare('SELECT count(*) c FROM members WHERE is_demo=1').get().c,
    tasks: await db.prepare('SELECT count(*) c FROM tasks WHERE is_demo=1').get().c,
    projects: await db.prepare('SELECT count(*) c FROM projects WHERE is_demo=1').get().c,
  };
  const clients = MULTI_ACCOUNT ? await db.prepare("SELECT a.*, p.name AS pname FROM accounts a LEFT JOIN projects p ON p.id=a.project_id WHERE a.role='client'").all() : [];
  const accounts = await db.prepare('SELECT count(*) c FROM accounts').get().c;
  const clientCard = MULTI_ACCOUNT ? `<section class="card"><h2>حساب عميل</h2>
      <form method="post" action="/account/client" class="inline">
        <label class="f">المشروع<select name="project_id">${ctx.projects.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
        <label class="f">اسم المستخدم<input name="username" required dir="ltr" pattern="[A-Za-z0-9._-]{3,32}"></label>
        <label class="f">كلمة السر<input name="password" type="password" required minlength="8" dir="ltr"></label>
        <button class="btn" type="submit">إنشاء حساب عميل</button>
      </form>
      <div class="note">العميل بيشوف مشروعه ومخرجاته بس، ومش بيشوف الناس ولا باقي المشاريع. ${clients.length ? 'حسابات العملاء: ' + clients.map(c => `<b dir="ltr">${esc(c.username)}</b> (${esc(c.pname || '')})`).join('، ') : 'مفيش حسابات عملاء لسه.'}</div>
    </section>` : '';
  const sessions = await db.prepare('SELECT count(*) c FROM sessions WHERE expires_at > ?').get(nowIso()).c;
  const body = `<main class="wrap" style="grid-template-columns:1fr"><div>
    <section class="card"><span class="kick">الإعدادات</span><h2>الصلاحيات</h2>
      <table class="tbl"><thead><tr><th>الدور</th><th>يشوف إيه</th><th>يعمل إيه</th></tr></thead><tbody>
      <tr><td><b>المالك (إنت)</b></td><td>كل المكتب، كل الفريق، كل المهام</td><td>إضافة أعضاء ومهام، تغيير الحالات، تسجيل التسليم، حذف التجريبي</td></tr>${MULTI_ACCOUNT ? `
      <tr><td><b>موظف</b></td><td>بطاقته ومهامه بس</td><td>يحرّك حالة مهامه</td></tr>
      <tr><td><b>عميل</b></td><td>مشروعه ومخرجاته بس</td><td>قراءة فقط</td></tr>` : ''}
      </tbody></table>
      <div class="note">${MULTI_ACCOUNT ? 'الدخول بكلمة سر لكل حساب.' : 'النسخة دي بحساب واحد: إنت. الفريق بيظهر في المكتب كأفاتار ومهام من غير حسابات دخول، ومفيش بوابة عملاء في النسخة دي.'} اللينك لوحده مش بيفتح أي حاجة: من غير جلسة دخول بترجع لصفحة الدخول. عندك ${ar(accounts)} حساب و${ar(sessions)} جلسة مفتوحة.</div>
    </section>
    ${clientCard}
    <section class="card"><h2>كلمة السر بتاعتك</h2>
      <form method="post" action="/account/password" class="inline">
        <label class="f">كلمة السر الحالية<input name="old" type="password" required dir="ltr"></label>
        <label class="f">الجديدة<input name="new" type="password" required minlength="8" dir="ltr"></label>
        <button class="btn" type="submit">تغيير</button>
      </form>
      <div class="note">تغيير كلمة السر بيقفل كل الجلسات المفتوحة التانية على حسابك.</div>
    </section>
    <section class="card"><h2>البيانات التجريبية</h2>
      <p style="font-size:12.5px">عندك ${ar(demo.members)} أفاتار تجريبي، ${ar(demo.tasks)} مهمة تجريبية، ${ar(demo.projects)} مشاريع تجريبية.
      كلها معلّمة «تجريبي» في الشاشات.</p>
      <form method="post" action="/demo/clear" style="margin-top:10px" onsubmit="return confirm('هيتحذف كل التجريبي (الأشخاص والمهام والمشاريع). متأكد؟')">
        <button class="btn danger" type="submit">احذف كل البيانات التجريبية</button></form>
      <div class="note">الحذف نهائي ومش بيرجع. الأعضاء الحقيقيين اللي ضفتهم إنت مش هيتأثروا.</div>
    </section>
    <section class="card"><h2>الأقسام</h2>
      <div class="tags">${ctx.depts.map(d => `<span class="tag st" style="background:${esc(d.color)}22">${esc(d.name)}</span>`).join('')}</div>
      <div class="note">الأقسام الخمسة ثابتة في النسخة الأولى. تعديل الأقسام من الشاشة لسه مش معمول.</div>
    </section>
    <section class="card"><h2>الربطات</h2>
      <div class="tags"><span class="tag st" style="opacity:.6">واتساب · غير مربوط</span>
        <span class="tag st" style="opacity:.6">إنستجرام · غير مربوط</span>
        <span class="tag st" style="opacity:.6">الكاشير · غير مربوط</span>
        <span class="tag st" style="opacity:.6">مساعد ذكي · غير مربوط</span></div>
      <div class="note">مفيش أي ربط حقيقي بأي نظام تاني في النسخة دي، ومفيش مساعد ذكي بيشتغل لوحده.</div>
    </section></div></main>`;
  return V.shell({ title: 'الإعدادات', active: 'الإعدادات', ctx, body });
}

async function taskForm(ctx, q) {
  const dept = q.get('dept') || (ctx.depts[0] && ctx.depts[0].key);
  const owner = q.get('owner') || '';
  const body = `<main class="wrap" style="grid-template-columns:1fr"><div>
    <section class="card"><span class="kick">مهمة جديدة</span>
    <form method="post" action="/task/new" style="display:grid;gap:10px;margin-top:8px">
      <label class="f">عنوان المهمة<input name="title" required maxlength="90" placeholder="مثال: تجهيز طلب كبير"></label>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <label class="f" style="flex:1;min-width:150px">القسم<select name="dept">${ctx.depts.map(d => `<option value="${d.key}" ${d.key === dept ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>
        <label class="f" style="flex:1;min-width:150px">المسؤول<select name="owner_id">${ctx.members.map(m => `<option value="${m.id}" ${String(m.id) === owner ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
        <label class="f" style="flex:1;min-width:150px">المشروع<select name="project_id">${ctx.projects.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <label class="f" style="flex:1;min-width:150px">تاريخ التسليم<input name="due" type="date" value="${ctx.today}" required></label>
        <label class="f" style="flex:1;min-width:150px">الحالة<select name="status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label>
        <label class="f" style="flex:1;min-width:150px">المخرج المطلوب<input name="output" maxlength="90" placeholder="مثال: ٤٠ مشروب جاهز"></label>
      </div>
      <label class="f" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="needs_decision" value="1" style="width:16px;height:16px"> بانتظار قرار المالك</label>
      <div><button class="btn" type="submit">حفظ المهمة</button> <a class="btn ghost" href="/board">إلغاء</a></div>
    </form></section></div></main>`;
  return V.shell({ title: 'مهمة جديدة', active: 'اللوحة', ctx, body });
}

/* ---------------- server ---------------- */

const requestListener = async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const q = url.searchParams;

  // public static assets only (no data)
  if (p.startsWith('/fonts/') || p === '/app.css' || p === '/fonts.css' || p === '/office.svg' ||
      p === '/zones.json' || p === '/favicon.ico') {
    const file = path.join(PUB, p);
    if (file.startsWith(PUB) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'public, max-age=3600' });
      return fs.createReadStream(file).pipe(res);
    }
    res.writeHead(404); return res.end('not found');
  }

  let body = '';
  if (req.method === 'POST') {
    body = await new Promise(r => { let d = ''; req.on('data', c => { d += c; if (d.length > 1e6) req.destroy(); }); req.on('end', () => r(d)); });
  }
  const form = new URLSearchParams(body);

  if (p === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('ok');
  }

  if (p === '/login') {
    if (req.method === 'POST') {
      const r = await A.verifyLogin((form.get('u') || '').trim(), form.get('p') || '');
      if (!r.ok) {
        const msg = r.reason === 'locked' ? 'الحساب مقفول مؤقتاً بعد محاولات كتير. جرّب بعد دقيقة.' : 'اسم المستخدم أو كلمة السر غلط.';
        return send(res, 401, V.loginPage(msg));
      }
      const s = await A.startSession(r.account.id, req);
      return redirect(res, '/', { 'Set-Cookie': A.cookieFor(req, s.token, s.exp) });
    }
    if (await A.sessionAccount(req)) return redirect(res, '/');
    return send(res, 200, V.loginPage(''));
  }

  const acct = await A.sessionAccount(req);
  if (!acct) return redirect(res, '/login');

  if (p === '/logout' && req.method === 'POST') {
    await A.endSession(req);
    return redirect(res, '/login', { 'Set-Cookie': 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
  }

  if (p === '/') {
    const sel = q.get('m') ? { type: 'm', id: +q.get('m') } : q.get('dept') ? { type: 'dept', id: q.get('dept') } : null;
    const ctx = await loadCtx(acct, sel);
    if (sel && sel.type === 'm') ctx.me2 = ctx.members.find(m => m.id === sel.id) || null;
    if (sel && sel.type === 'm' && !ctx.me2) return redirect(res, '/');
    return send(res, 200, V.officePage(ctx));
  }
  if (p === '/board') return send(res, 200, V.boardPage(await loadCtx(acct, null)));
  if (p === '/team') return send(res, 200, await teamPage(await loadCtx(acct, null)));
  const pm = req.method === 'GET' && p.match(/^\/panel\/(m|dept)\/([A-Za-z0-9_-]+)$/);
  if (pm) {
    const ctx = await loadCtx(acct, null);
    if (pm[1] === 'm') {
      const who = ctx.members.find(m => m.id === +pm[2]);
      if (!who) return send(res, 404, '');
      ctx.me2 = who; ctx.sel = { type: 'm', id: who.id };
      return send(res, 200, V.personPanel(who, ctx));
    }
    const d = ctx.depts.find(x => x.key === pm[2]);
    if (!d) return send(res, 404, '');
    ctx.sel = { type: 'dept', id: d.key };
    return send(res, 200, V.deptPanel(d, ctx));
  }
  if (p === '/settings') {
    const ctx = await loadCtx(acct, null);
    if (!ctx.canEdit) return redirect(res, '/');
    return send(res, 200, await settingsPage(ctx));
  }
  if (req.method === 'GET' && p === '/task/new') {
    const ctx = await loadCtx(acct, null);
    if (!ctx.canEdit) return redirect(res, '/');
    return send(res, 200, await taskForm(ctx, q));
  }

  if (req.method === 'POST' && p === '/task/new') {
    const ctx = await loadCtx(acct, null);
    if (!ctx.canEdit) return redirect(res, '/');
    const t = nowIso();
    const id = await db.insertId(`INSERT INTO tasks (title,project_id,owner_id,dept,due,status,output,needs_decision,is_demo,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,0,?,?)`, [
      (form.get('title') || '').slice(0, 90), +form.get('project_id') || null, +form.get('owner_id') || null,
      form.get('dept'), form.get('due') || today(), form.get('status') || 'new',
      (form.get('output') || '').slice(0, 90), form.get('needs_decision') ? 1 : 0, t, t]);
    await db.prepare('INSERT INTO events (member_id,task_id,text,at) VALUES (?,?,?,?)')
      .run(+form.get('owner_id') || null, id, 'تم إسناد مهمة جديدة', t);
    return redirect(res, '/board');
  }

  let m;
  if (req.method === 'POST' && (m = p.match(/^\/task\/(\d+)\/advance$/))) {
    const id = +m[1];
    const t = await db.prepare('SELECT * FROM tasks WHERE id=?').get(id);
    const ctx = await loadCtx(acct, null);
    const allowed = ctx.canEdit || (acct.role === 'member' && t && t.owner_id === acct.member_id);
    if (!t || !allowed) return redirect(res, '/board');
    const nx = NEXT[t.status];
    if (nx) {
      await db.prepare('UPDATE tasks SET status=?, updated_at=? WHERE id=?').run(nx, nowIso(), id);
      await db.prepare('INSERT INTO events (member_id,task_id,text,at) VALUES (?,?,?,?)')
        .run(t.owner_id, id, 'تغيّرت الحالة إلى ' + STATUS[nx].label, nowIso());
    }
    return redirect(res, '/board');
  }

  if (req.method === 'POST' && (m = p.match(/^\/task\/(\d+)\/handoff$/))) {
    const ctx = await loadCtx(acct, null);
    if (!ctx.canEdit) return redirect(res, '/');
    const id = +m[1];
    const t = await db.prepare('SELECT * FROM tasks WHERE id=?').get(id);
    const to = form.get('dept');
    if (t && to && await db.prepare('SELECT key FROM departments WHERE key=?').get(to)) {
      const note = (form.get('note') || '').slice(0, 140);
      await db.prepare('INSERT INTO handoffs (task_id,from_dept,to_dept,note,owner_id,at) VALUES (?,?,?,?,?,?)')
        .run(id, t.dept, to, note, t.owner_id, nowIso());
      await db.prepare('UPDATE tasks SET dept=?, updated_at=? WHERE id=?').run(to, nowIso(), id);
      const dname = await db.prepare('SELECT name FROM departments WHERE key=?').get(to);
      await db.prepare('INSERT INTO events (member_id,task_id,text,at) VALUES (?,?,?,?)')
        .run(t.owner_id, id, 'تسليم إلى ' + (dname ? dname.name : to) + ' — ' + note, nowIso());
    }
    return redirect(res, '/board');
  }

  if (req.method === 'POST' && p === '/member/new') {
    const ctx = await loadCtx(acct, null);
    if (!ctx.canEdit) return redirect(res, '/');
    const name = (form.get('name') || '').trim().slice(0, 40);
    const username = (form.get('username') || '').trim();
    const password = form.get('password') || '';
    if (name) {
      const res1 = MULTI_ACCOUNT ? await A.createAccount({ username, password, role: 'member' }) : { id: null };
      if (res1.error) return redirect(res, '/team?e=' + res1.error);
      const sort = (await db.prepare('SELECT COALESCE(MAX(sort),0)+1 AS s FROM members').get()).s;
      const mid = await db.insertId(`INSERT INTO members (name,title,dept,status,color,resp,is_demo,created_at,sort)
        VALUES (?,?,?,?,?,?,0,?,?)`, [name, (form.get('title') || '').slice(0, 40), form.get('dept'),
        'available', form.get('color') || '#5C9A3E', (form.get('resp') || '').slice(0, 140), nowIso(), sort]);
      if (res1.id) await db.prepare('UPDATE accounts SET member_id=? WHERE id=?').run(mid, res1.id);
    }
    return redirect(res, '/team');
  }

  if (req.method === 'POST' && (m = p.match(/^\/member\/(\d+)\/status$/))) {
    const ctx = await loadCtx(acct, null);
    if (!ctx.canEdit) return redirect(res, '/team');
    const st = form.get('status');
    if (MEMBER_STATUS[st]) await db.prepare('UPDATE members SET status=? WHERE id=?').run(st, +m[1]);
    return redirect(res, '/team');
  }

  if (req.method === 'POST' && p === '/account/client') {
    const ctx = await loadCtx(acct, null);
    if (!ctx.canEdit) return redirect(res, '/');
    if (!MULTI_ACCOUNT) return redirect(res, '/settings');
    await A.createAccount({ username: (form.get('username') || '').trim(), password: form.get('password') || '',
      role: 'client', projectId: +form.get('project_id') || null });
    return redirect(res, '/settings');
  }

  if (req.method === 'POST' && p === '/account/password') {
    if (!A.checkPassword(form.get('old') || '', acct.pw_salt, acct.pw_hash)) return redirect(res, '/settings?e=old');
    await A.setPassword(acct.id, form.get('new') || '');
    return redirect(res, '/login', { 'Set-Cookie': 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
  }

  if (req.method === 'POST' && p === '/demo/clear') {
    const ctx = await loadCtx(acct, null);
    if (!ctx.canEdit) return redirect(res, '/');
    await db.exec(`DELETE FROM handoffs WHERE task_id IN (SELECT id FROM tasks WHERE is_demo=1);
      DELETE FROM events WHERE task_id IN (SELECT id FROM tasks WHERE is_demo=1);
      DELETE FROM tasks WHERE is_demo=1;
      DELETE FROM accounts WHERE member_id IN (SELECT id FROM members WHERE is_demo=1);
      DELETE FROM members WHERE is_demo=1;
      DELETE FROM projects WHERE is_demo=1;`);
    return redirect(res, '/settings');
  }

  send(res, 404, '<h1 style="font-family:sans-serif;padding:40px">مش موجود</h1>');
};

const server = http.createServer(requestListener);

let bootPromise = null;
function boot() {
  if (!bootPromise) bootPromise = (async () => {
    const mode = await ready;
    const info = await A.ensureOwner();
    if (info.created) console.log('[auth] owner account created: ' + info.username +
      (info.fromEnv ? ' (password from OWNER_PASSWORD)' : ' — initial password written to ' + info.file));
    return mode;
  })();
  return bootPromise;
}

module.exports = { requestListener, boot, server, MULTI_ACCOUNT };

// Serverless hosts (Netlify) import the handler and never listen.
if (process.env.OFFICE_SERVERLESS !== '1') {
  boot().then(mode => server.listen(PORT, '0.0.0.0',
    () => console.log('office app on http://localhost:' + PORT + ' · ' + mode)));
}
