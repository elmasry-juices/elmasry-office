process.env.PORT = '3104';
require('../server');
const { execFileSync } = require('child_process');
const CH = '/usr/bin/google-chrome';
const base = 'http://localhost:3104';
const shots = [
  ['/downloads/shot-office-desktop.png', 1440, 1000, 1, '/'],
  ['/downloads/shot-office-person.png', 1440, 1000, 1, '/?m=7'],
  ['/downloads/shot-office-phone.png', 390, 844, 2, '/'],
  ['/downloads/shot-office-phone-full.png', 390, 2300, 2, '/'],
  ['/downloads/shot-board-desktop.png', 1440, 1000, 1, '/board'],
];
setTimeout(() => {
  for (const [out, w, h, dpr, path] of shots) {
    const args = ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
      '--force-device-scale-factor=' + dpr, '--window-size=' + w + ',' + h,
      '--virtual-time-budget=2500','--no-first-run','--no-default-browser-check','--disable-dev-shm-usage', '--screenshot=' + out, base + path];
    try { execFileSync(CH, args, { stdio: 'pipe', timeout: 60000 }); console.log('ok', out); }
    catch (e) { console.log('FAIL', out, String(e.message).slice(0, 200)); }
  }
  process.exit(0);
}, 800);
