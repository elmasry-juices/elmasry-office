process.env.PORT = '3108';
require('../server');
const { spawn } = require('child_process');
const fs = require('fs');
const A = require('../auth');
const { db } = require('../db');
const B = 'http://localhost:3108';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function cdpClient(url) {
  const ws = new WebSocket(url);
  let id = 0; const pending = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const ready = new Promise(r => { ws.onopen = r; });
  return { ready, send: (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); }), close: () => ws.close() };
}

(async () => {
  const owner = db.prepare("SELECT id FROM accounts WHERE role='owner'").get().id;
  const karim = db.prepare("SELECT id FROM accounts WHERE username='karim'").get();
  const ownerTok = A.startSession(owner, { headers: {} }).token;
  const karimTok = karim ? A.startSession(karim.id, { headers: {} }).token : null;
  const demoMember = db.prepare('SELECT id,name FROM members WHERE is_demo=1 ORDER BY id LIMIT 1').get();

  const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu',
    '--disable-dev-shm-usage', '--hide-scrollbars', '--remote-debugging-port=9222',
    '--user-data-dir=/tmp/cprof-' + Date.now(), 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { const r = await fetch('http://127.0.0.1:9222/json/version'); if (r.ok) break; } catch (e) {} await sleep(250); }
  const target = await (await fetch('http://127.0.0.1:9222/json/new?about:blank', { method: 'PUT' })).json();
  const c = cdpClient(target.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Page.enable'); await c.send('Network.enable'); await c.send('Runtime.enable'); await c.send('Network.setCacheDisabled', { cacheDisabled: true });

  async function shot(name, o) {
    await c.send('Network.clearBrowserCookies');
    if (o.cookie) await c.send('Network.setCookie', { name: 'sid', value: o.cookie, url: B + '/', httpOnly: true });
    await c.send('Emulation.setDeviceMetricsOverride', { width: o.w, height: o.h, deviceScaleFactor: o.dpr || 1, mobile: !!o.mobile });
    await c.send('Page.navigate', { url: B + o.path });
    await sleep(300);
    for (let i = 0; i < 30; i++) {
      const r = await c.send('Runtime.evaluate', { expression: 'document.readyState + "|" + location.pathname', returnByValue: true });
      if (r.result && r.result.result && r.result.result.value && r.result.result.value.startsWith('complete')) break;
      await sleep(150);
    }
    await sleep(900);
    const loc = await c.send('Runtime.evaluate', { expression: 'location.pathname + location.search', returnByValue: true });
    const params = { format: 'png' };
    if (o.full) {
      const lm = await c.send('Page.getLayoutMetrics');
      const cs = lm.result.cssContentSize || lm.result.contentSize;
      params.captureBeyondViewport = true;
      params.clip = { x: 0, y: 0, width: o.w, height: Math.min(cs.height, 6000), scale: 1 };
    }
    const r = await c.send('Page.captureScreenshot', params);
    if (!r.result || !r.result.data) { console.log('FAIL', name, JSON.stringify(r).slice(0, 200)); return; }
    fs.writeFileSync('/downloads/' + name, Buffer.from(r.result.data, 'base64'));
    console.log('ok', name, 'landed on', loc.result.result.value);
  }

  await shot('shot-1-login.png', { w: 1440, h: 900, path: '/' });                       // no cookie -> login
  await shot('shot-2-office-desktop.png', { w: 1440, h: 950, path: '/', cookie: ownerTok });
  await shot('shot-3-person.png', { w: 1440, h: 950, path: '/?m=' + demoMember.id, cookie: ownerTok });
  await shot('shot-4-board-desktop.png', { w: 1440, h: 950, path: '/board', cookie: ownerTok });
  await shot('shot-5-team.png', { w: 1440, h: 950, path: '/team', cookie: ownerTok });
  await shot('shot-6-phone.png', { w: 390, h: 844, dpr: 2, mobile: true, path: '/', cookie: ownerTok });
  await shot('shot-7-phone-full.png', { w: 390, h: 844, dpr: 2, mobile: true, path: '/', cookie: ownerTok, full: true });
  if (karimTok) await shot('shot-8-member.png', { w: 1440, h: 900, path: '/', cookie: karimTok });
  await shot('shot-9-phone-member.png', { w: 390, h: 844, dpr: 2, mobile: true, path: '/', cookie: karimTok || ownerTok });

  chrome.kill('SIGKILL');
  process.exit(0);
})();
