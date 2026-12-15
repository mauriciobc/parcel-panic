import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await p.goto('data:text/html,<body style="background:%23222;color:white;font:32px sans-serif">hello</body>');
await p.screenshot({ path: 'shots/check.png' });
console.log(await p.title(), await b.version());
await b.close();
