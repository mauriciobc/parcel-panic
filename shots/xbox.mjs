import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
await p.goto('https://www.xbox.com/pt-PT/games/store/tower-bloxx-deluxe/bzm8cbg9h4xs', { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForTimeout(6000);
const imgs = await p.$$eval('img', els => els.map(e => ({src: e.currentSrc || e.src, alt: e.alt, w: e.naturalWidth, h: e.naturalHeight})).filter(x => x.src && x.w > 200));
console.log(JSON.stringify(imgs, null, 1).slice(0, 6000));
await p.screenshot({ path: 'ref/deluxe/store-page.png', fullPage: false });
await p.waitForTimeout(1000);
// try screenshot gallery thumbnails
const shots = await p.$$eval('button, [role=button], img', els => els.map(e => e.outerHTML.slice(0,300)).filter(s=>/screen|shot|gallery/i.test(s)).slice(0,20));
console.log('---gallery---'); console.log(shots.join('\n'));
await b.close();
