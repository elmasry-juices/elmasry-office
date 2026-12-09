'use strict';
const { esc, ar, dayLabel, chip, STATUS, NEXT, MEMBER_STATUS, initials } = require('./util');

function shell(o) {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(o.title)}</title>
<link rel="stylesheet" href="/fonts.css"><link rel="stylesheet" href="/app.css"></head>
<body>${topbar(o)}${o.body}</body></html>`;
}

function topbar(o) {
  const ctx = o.ctx, a = ctx.account;
  let label = 'المالك', av = 'م';
  let nav = [['/', 'المكتب'], ['/board', 'اللوحة'], ['/team', 'الفريق'], ['/settings', 'الإعدادات']];
  if (a.role === 'member') {
    const nm = ctx.me ? ctx.me.name : a.username;
    label = nm; av = initials(nm);
    nav = [['/', 'مكتبي'], ['/board', 'مهامي'], ['/team', 'بطاقتي']];
  } else if (a.role === 'client') {
    label = 'عميل · ' + (ctx.project ? (ctx.project.client || ctx.project.name) : a.username); av = 'ع';
    nav = [['/', 'مشروعي']];
  }
  const navHtml = nav.map(([h, t]) => `<a href="${h}" class="${o.active === t ? 'on' : ''}">${t}</a>`).join('');
  return `<header class="top">
  <div class="brand"><div class="logo"></div><div><b>المكتب الافتراضي</b><span>المصري فريش جوس · كفر الدوار</span></div></div>
  <nav class="nav">${navHtml}</nav>
  <div class="spacer"></div>
  <span class="who-chip"><span class="cav">${esc(av)}</span>${esc(label)}</span>
  <form method="post" action="/logout"><button class="btn sm ghost" type="submit">خروج</button></form>
</header>`;
}

function loginPage(msg) {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>دخول</title>
<link rel="stylesheet" href="/fonts.css"><link rel="stylesheet" href="/app.css"></head>
<body><div class="login"><form method="post" action="/login" class="card">
  <div class="brand" style="margin-bottom:6px"><div class="logo"></div><div><b>المكتب الافتراضي</b><span>المصري فريش جوس · كفر الدوار</span></div></div>
  <label class="f">اسم المستخدم<input name="u" required autocomplete="username" autocapitalize="none" dir="ltr"></label>
  <label class="f">كلمة السر<input name="p" type="password" required autocomplete="current-password" dir="ltr"></label>
  ${msg ? `<div class="err">${esc(msg)}</div>` : ''}
  <button class="btn" style="margin-top:6px;width:100%" type="submit">دخول</button>
  <div class="note">كل حد بيدخل بحسابه. من غير تسجيل دخول مفيش أي بيانات بتظهر — حتى لو معاك اللينك.</div>
</form></div></body></html>`;
}

function taskCard(t, ctx, compact) {
  const can = ctx.canEdit || (ctx.role.kind === 'member' && t.owner_id === ctx.role.memberId);
  const nxt = NEXT[t.status];
  const acts = [];
  if (can && nxt) acts.push(`<form method="post" action="/task/${t.id}/advance"><button class="btn sm green" type="submit">إلى ${STATUS[nxt].label} ←</button></form>`);
  if (ctx.canEdit) acts.push(`<details class="hand"><summary>نقل إلى قسم</summary>
    <form method="post" action="/task/${t.id}/handoff">
      <select name="dept">${ctx.depts.map(d => `<option value="${d.key}" ${d.key === t.dept ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>
      <input name="note" placeholder="اللي اتسلّم / ملاحظة" required maxlength="140">
      <button class="btn sm" type="submit">تسجيل التسليم</button>
    </form></details>`);
  const demo = t.is_demo ? `<span class="tag demo">تجريبي</span>` : '';
  return `<article class="tc">
  <div class="t">${esc(t.title)}</div>
  <div class="meta">${chip(t.status)}<span>${esc(t.owner_name || 'بدون مسؤول')}</span>
    <span>${esc(dayLabel(t.due, ctx.today))}</span>${t.needs_decision ? '<span class="tag demo">بانتظار قرارك</span>' : ''}${demo}</div>
  ${compact ? '' : `<div class="meta" style="margin-top:4px"><span class="dotc" style="background:${esc(t.dept_color || '#ccc')}"></span>${esc(t.dept_name || '')} · ${esc(t.project_name || '')}</div>`}
  ${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}
</article>`;
}

function boardHtml(ctx) {
  const order = ['new', 'doing', 'review', 'done'];
  const cols = order.map(st => {
    const list = ctx.tasks.filter(t => t.status === st);
    return `<section class="col"><h3>${STATUS[st].label}<u>${ar(list.length)}</u></h3>
      ${list.length ? list.map(t => taskCard(t, ctx)).join('') : `<div class="empty">${st === 'done' ? 'لا شيء بعد' : 'فاضي'}</div>`}
    </section>`;
  }).join('');
  return `<div class="cols">${cols}</div>`;
}

function todayStrip(ctx) {
  const c = ctx.counts;
  return `<div class="today">
  <div><b>${ar(c.late)}</b><span>متأخرة</span></div>
  <div><b>${ar(c.today)}</b><span>مستحقة اليوم</span></div>
  <div><b>${ar(c.decision)}</b><span>بانتظار قرارك</span></div>
  <div><b>${ar(c.review)}</b><span>بانتظار المراجعة</span></div></div>`;
}

function personPanel(m, ctx) {
  const tasks = ctx.tasks.filter(t => t.owner_id === m.id && t.status !== 'done');
  const ev = (ctx.events || []).filter(e => e.member_id === m.id)[0];
  const ho = (ctx.handoffs || []).filter(h => h.owner_id === m.id)[0];
  const dept = ctx.depts.find(d => d.key === m.dept);
  const can = ctx.canEdit || (ctx.role.kind === 'member' && m.id === ctx.role.memberId);
  return `<section class="card">
  <span class="kick">بطاقة الشخص</span>
  <div class="person-head">
    <div class="pav" style="background:${esc(m.color)}">${esc(initials(m.name))}</div>
    <div><div class="pname">${esc(m.name)}</div>
      <div class="prole">${esc(m.title)} · ${esc(dept ? dept.name : '')}</div>
      <div class="tags">${m.is_demo ? '<span class="tag demo">أفاتار تجريبي</span>' : ''}
        <span class="tag st">${MEMBER_STATUS[m.status] || m.status} (يدوي)</span></div></div>
  </div>
  <div class="sec"><h3>المسؤوليات</h3><p>${esc(m.resp || '—')}</p></div>
  <div class="sec"><h3>المهام الحالية (${ar(tasks.length)})</h3>
    ${tasks.length ? tasks.map(t => `<div class="trow"><span class="dotc" style="background:${STATUS[t.status].color}"></span>
      <span class="tt">${esc(t.title)}</span><span class="due">${esc(dayLabel(t.due, ctx.today))}</span>${chip(t.status)}</div>`).join('')
      : '<div class="empty">مفيش مهام مفتوحة</div>'}
  </div>
  <div class="sec"><h3>آخر تحديث</h3>
    <div class="upd">${ev ? esc(ev.text) + ' · ' + esc(dayLabel(ev.at.slice(0, 10), ctx.today)) : 'مفيش تحديث مسجل'}</div>
    ${ho ? `<div class="upd" style="margin-top:4px">آخر تسليم: من ${esc(ho.from_dept_name || ho.from_dept)} إلى ${esc(ho.to_dept_name || ho.to_dept)} · ${esc(ho.note)}</div>` : ''}
  </div>
  ${ctx.canEdit ? `<div class="acts" style="margin-top:10px"><a class="btn sm" href="/task/new?owner=${m.id}">مهمة جديدة له</a></div>` : ''}
  <div class="note">${m.is_demo ? 'أفاتار تجريبي — بيانات وهمية قابلة للحذف من الإعدادات.' : 'موظف حقيقي (له حساب).'}</div>
</section>`;
}

function deptPanel(d, ctx) {
  const ms = ctx.members.filter(m => m.dept === d.key);
  const tasks = ctx.tasks.filter(t => t.dept === d.key && t.status !== 'done');
  return `<section class="card">
  <span class="kick">قسم</span>
  <h2><span class="dotc" style="background:${esc(d.color)};width:10px;height:10px;margin-inline-end:6px"></span>${esc(d.name)}</h2>
  <div class="sec"><h3>الأشخاص (${ar(ms.length)})</h3>
    ${ms.length ? `<div class="tags">${ms.map(m => `<a class="tag st" href="/?m=${m.id}">${esc(m.name)}</a>`).join('')}</div>` : '<div class="empty">مفيش حد في القسم ده</div>'}
  </div>
  <div class="sec"><h3>مهام مفتوحة (${ar(tasks.length)})</h3>
    ${tasks.length ? tasks.map(t => `<div class="trow"><span class="tt">${esc(t.title)}</span>
      <span class="due">${esc(t.owner_name || '')}</span>${chip(t.status)}</div>`).join('') : '<div class="empty">فاضي</div>'}
  </div>
  ${ctx.canEdit ? `<div class="acts" style="margin-top:10px"><a class="btn sm" href="/task/new?dept=${d.key}">مهمة جديدة في القسم</a></div>` : ''}
</section>`;
}

function officeCanvas(ctx) {
  const z = ctx.zones;
  const pos = (p) => `left:${(p[0] / z.w * 100).toFixed(2)}%;top:${(p[1] / z.h * 100).toFixed(2)}%`;
  const avatars = [];
  for (const zone of z.zones) {
    const ms = ctx.members.filter(m => m.dept === zone.key);
    ms.forEach((m, i) => {
      const p = zone.slots[i % zone.slots.length];
      const sel = ctx.sel && ctx.sel.type === 'm' && ctx.sel.id === m.id;
      avatars.push(`<a class="av ${sel ? 'sel' : ''}" href="/?m=${m.id}" style="${pos(p)}" title="${esc(m.name)} — ${esc(m.title)}">
        <div class="fig"><div class="hd"></div><div class="bd" style="--c:${esc(m.color)};background:${esc(m.color)}"></div></div>
        <div class="nm">${esc(m.name.split(' ')[0])}</div></a>`);
    });
  }
  const labels = z.zones.map(zone => {
    const on = ctx.sel && ctx.sel.type === 'dept' && ctx.sel.id === zone.key;
    const isDept = ctx.depts.some(d => d.key === zone.key);
    const href = isDept ? `/?dept=${zone.key}` : `/?dept=${zone.key}`;
    return `<a class="zone ${on ? 'on' : ''}" href="${href}" style="${pos(zone.label)}">${esc(zone.name)}</a>`;
  });
  return `<div class="canvas"><img src="/office.svg" alt="مكتب الكافيه من فوق" width="1000" height="700">
    ${labels.join('')}${avatars.join('')}</div>`;
}

function lowerSection(ctx) {
  return `<section class="lower">
    ${todayStrip(ctx)}
    <div class="card" style="margin-top:14px">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
        <h2 style="flex:1">لوحة المهام</h2>
        ${ctx.canEdit ? '<a class="btn sm" href="/task/new">مهمة جديدة +</a>' : ''}
      </div>
      ${boardHtml(ctx)}
    </div>
  </section>`;
}

function mobmapList(ctx) {
  return `<div class="mobmap">${ctx.depts.map(d => {
    const n = ctx.members.filter(m => m.dept === d.key).length;
    const open = ctx.tasks.filter(t => t.dept === d.key && t.status !== 'done').length;
    return `<a href="/?dept=${d.key}"><span class="dotc" style="background:${esc(d.color)}"></span>${esc(d.name)}
      <em>${ar(open)} مهمة · ${ar(n)} أشخاص</em></a>`;
  }).join('')}</div>`;
}

function officeStage(ctx) {
  return `<div class="segbar" role="tablist" aria-label="طريقة عرض المكتب">
    <button type="button" class="on" data-view="office">المكتب</button>
    <button type="button" data-view="list">قائمة الأقسام</button>
  </div>
  <div class="officeview" id="officeView">
    <div class="pan" id="pan"><div class="pan-inner" id="panInner">${officeCanvas(ctx)}</div></div>
    <div class="zoombar">
      <button type="button" data-zoom="out" aria-label="تصغير">−</button>
      <button type="button" data-zoom="in" aria-label="تكبير">+</button>
      <button type="button" data-fit>الكل</button>
      <span class="znote">اسحب بإصبعك تتحرك في المكتب · دلوقتي تقدر تكبّر</span>
    </div>
  </div>
  <div class="listview hide" id="listView">${mobmapList(ctx)}</div>`;
}

function sheetMarkup() {
  return `<div class="scrim" id="scrim"></div>
  <div class="sheet" id="sheet" aria-hidden="true" role="dialog" aria-modal="true" aria-label="بطاقة">
    <div class="grab"></div>
    <button type="button" class="sheet-close" data-sheet-close aria-label="إغلاق">✕</button>
    <div class="sheet-body" id="sheetBody"></div>
  </div>`;
}

function officeScript() {
  return `<script>(function(){
  var pan=document.getElementById('pan'),inner=document.getElementById('panInner');
  if(!pan||!inner)return;
  var z=1,cv=inner.querySelector('.canvas'),mq=window.matchMedia('(max-width:900px)');
  function apply(v){
    if(!mq.matches){inner.style.width='';inner.style.height='';if(cv)cv.style.transform='';return;}
    z=Math.max(0.6,Math.min(1.8,v));
    inner.style.width=(1000*z)+'px';inner.style.height=(700*z)+'px';
    if(cv)cv.style.transform='scale('+z+')';}
  function center(){pan.scrollLeft=Math.max(0,(inner.offsetWidth-pan.clientWidth)/2);pan.scrollTop=Math.max(0,(inner.offsetHeight-pan.clientHeight)/2);}
  apply(1);center();
  document.querySelectorAll('[data-zoom]').forEach(function(b){b.addEventListener('click',function(){apply(z+(b.dataset.zoom==='in'?0.25:-0.25));});});
  var fit=document.querySelector('[data-fit]');
  if(fit)fit.addEventListener('click',function(){apply(0.62);center();});
  document.querySelectorAll('[data-view]').forEach(function(b){b.addEventListener('click',function(){
    document.querySelectorAll('[data-view]').forEach(function(x){x.classList.toggle('on',x===b);});
    var office=b.dataset.view==='office';
    document.getElementById('officeView').classList.toggle('hide',!office);
    document.getElementById('listView').classList.toggle('hide',office);
  });});
  var sheet=document.getElementById('sheet'),body=document.getElementById('sheetBody'),scrim=document.getElementById('scrim');
  function open(url){fetch(url,{headers:{'X-Part':'sheet'}}).then(function(r){return r.ok?r.text():'';}).then(function(h){
    if(!h)return;body.innerHTML=h;sheet.classList.add('open');scrim.classList.add('open');sheet.setAttribute('aria-hidden','false');});}
  function close(){sheet.classList.remove('open');scrim.classList.remove('open');sheet.setAttribute('aria-hidden','true');}
  if(window.matchMedia('(max-width:900px)').matches){
    document.addEventListener('click',function(e){
      var a=e.target.closest?e.target.closest('.pan .av,.pan .zone,.listview a'):null;
      if(!a)return;
      var href=a.getAttribute('href')||'',m=href.match(/[?&]m=(\\d+)/),d=href.match(/[?&]dept=([\\w-]+)/);
      if(!m&&!d)return;
      e.preventDefault();
      open(m?'/panel/m/'+m[1]:'/panel/dept/'+d[1]);
    });
  }
  if(scrim)scrim.addEventListener('click',close);
  // a link like /?m=3 opens the same card as a sheet on a phone
  if(window.matchMedia('(max-width:900px)').matches){
    var qs=location.search,m0=qs.match(/[?&]m=(\\d+)/),d0=qs.match(/[?&]dept=([\\w-]+)/);
    if(m0)open('/panel/m/'+m0[1]);else if(d0)open('/panel/dept/'+d0[1]);
  }
  document.addEventListener('click',function(e){if(e.target.closest&&e.target.closest('[data-sheet-close]'))close();});
  var sy=null,dy=0;
  sheet.addEventListener('touchstart',function(e){if(body.scrollTop>0)return;sy=e.touches[0].clientY;dy=0;},{passive:true});
  sheet.addEventListener('touchmove',function(e){if(sy===null)return;dy=e.touches[0].clientY-sy;if(dy>0){sheet.style.transition='none';sheet.style.transform='translateY('+dy+'px)';}},{passive:true});
  sheet.addEventListener('touchend',function(){sheet.style.transition='';sheet.style.transform='';if(dy>70)close();sy=null;dy=0;},{passive:true});
})();</script>`;
}

function officePage(ctx) {
  let side;
  if (ctx.role.kind === 'client') return clientPage(ctx);
  if (ctx.role.kind === 'member') side = personPanel(ctx.me, ctx);
  else if (ctx.sel && ctx.sel.type === 'm') side = personPanel(ctx.me2, ctx);
  else if (ctx.sel && ctx.sel.type === 'dept') {
    const d = ctx.depts.find(x => x.key === ctx.sel.id);
    side = d ? deptPanel(d, ctx) : teamCard(ctx);
  } else side = teamCard(ctx);
  const body = `<main class="wrap${ctx.role.kind === 'member' ? ' member' : ''}">
    <div class="mobcounters">${todayStrip(ctx)}</div>
    <section class="stage">${officeStage(ctx)}
    <div class="hint">${ctx.role.kind === 'member' ? 'دي بطاقتك ومهامك. باقي المكتب مش ظاهر لك.' : '<b>اضغط على أي شخص</b> في المكتب يفتح بطاقته، أو على اسم قسم تشوف شغله'}</div></section>
    <aside class="${ctx.sel ? '' : 'side-default'}">${side}</aside>${sheetMarkup()}</main>${lowerSection(ctx)}${officeScript()}`;
  return shell({ title: 'المكتب الافتراضي', active: 'المكتب', ctx, body });
}

function teamCard(ctx) {
  return `<section class="card"><span class="kick">الفريق النهارده</span>
  <h2>مين شغال على إيه</h2>
  <div class="sec">${ctx.members.map(m => {
    const n = ctx.tasks.filter(t => t.owner_id === m.id && t.status !== 'done').length;
    return `<div class="trow"><span class="dotc" style="background:${esc(m.color)}"></span>
      <span class="tt"><a href="/?m=${m.id}">${esc(m.name)}</a></span>
      <span class="due">${ar(n)} مفتوحة</span><span class="chip" style="background:var(--tint);color:var(--ink)">${MEMBER_STATUS[m.status]}</span></div>`;
  }).join('')}</div>
  <div class="note">البيانات الحالية تجريبية. أضف فريقك من صفحة «الفريق»، واحذف التجريبي من الإعدادات.</div>
</section>`;
}

function clientPage(ctx) {
  const p = ctx.project;
  const tasks = ctx.tasks;
  const body = `<main class="wrap" style="grid-template-columns:1fr"><div>
    <section class="card"><span class="kick">بوابة العميل</span><h2>${esc(p ? p.name : '')}</h2>
      <p style="font-size:12px;color:var(--muted);font-weight:600">${esc(p && p.client ? p.client : '')}</p>
      <div class="sec"><h3>المهام والمخرجات</h3>
      ${tasks.length ? tasks.map(t => `<div class="trow"><span class="tt">${esc(t.title)}</span>
        <span class="due">${esc(dayLabel(t.due, ctx.today))}</span>${chip(t.status)}</div>`).join('') : '<div class="empty">لا شيء بعد</div>'}
      </div>
      <div class="note">العميل بيشوف مشروعه ومخرجاته بس، ومش بيشوف الناس ولا باقي المشاريع.</div>
    </section></div></main>`;
  return shell({ title: 'بوابة العميل', active: '', ctx, body });
}

function boardPage(ctx) {
  const body = `<main class="wrap" style="grid-template-columns:1fr"><div>
    ${todayStrip(ctx)}
    <div class="card"><div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
      <h2 style="flex:1">لوحة المهام</h2>${ctx.canEdit ? '<a class="btn sm" href="/task/new">مهمة جديدة +</a>' : ''}</div>
      ${boardHtml(ctx)}</div></div></main>`;
  return shell({ title: 'اللوحة', active: 'اللوحة', ctx, body });
}

module.exports = { shell, loginPage, officePage, boardPage, personPanel, deptPanel, boardHtml, todayStrip, taskCard, mobmapList };
