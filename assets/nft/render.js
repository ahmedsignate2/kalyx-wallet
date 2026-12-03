const { chromium } = require('playwright');
const fs = require('fs');
const F = (w) => fs.readFileSync(require('path').join(__dirname, '..', 'fonts', `GeneralSans-${w}.ttf`)).toString('base64');
const fonts = ['Regular','Medium','Semibold','Bold'].map((w,i)=>`@font-face{font-family:GS;font-weight:${[400,500,600,700][i]};src:url(data:font/ttf;base64,${F(w)})}`).join('');
// Logo Kalyx : 16 rayons (plus longs en haut), noyau rond — géométrie identique à ui/KalyxLogo.tsx.
const logo = (size, ink) => {
  let r = '';
  for (let i = 0; i < 16; i++) { const a = 22.5 * i, outer = 38 + 6 * Math.cos(a * Math.PI / 180);
    r += `<rect x="-2.75" y="${-outer}" width="5.5" height="${outer - 20}" rx="2.75" fill="${ink}" transform="rotate(${a})"/>`; }
  return `<svg width="${size}" height="${size}" viewBox="-50 -50 100 100">${r}<circle r="8" fill="${ink}"/></svg>`;
};
const card = ({ bg, ink, sub, label, title, kicker, foot, big }) => `
<div style="width:1080px;height:1080px;background:${bg};color:${ink};font-family:GS;position:relative;overflow:hidden;box-sizing:border-box;padding:84px">
  ${big ? `<div style="position:absolute;right:-260px;bottom:-260px;opacity:.07">${logo(1000, ink)}</div>` : ''}
  <div style="display:flex;align-items:center;gap:22px">${logo(76, ink)}<span style="font-size:44px;font-weight:600;letter-spacing:-1px">Kalyx</span></div>
  <div style="position:absolute;left:84px;top:300px;right:84px">
    <div style="font-size:30px;font-weight:500;color:${sub}">${kicker}</div>
    <div style="font-size:${title.length > 9 ? 132 : 168}px;line-height:1;font-weight:700;letter-spacing:-5px;margin-top:22px">${title}</div>
    <div style="font-size:34px;font-weight:500;color:${sub};margin-top:34px;max-width:720px;line-height:1.35;text-wrap:balance">${label}</div>
  </div>
  <div style="position:absolute;left:84px;right:84px;bottom:84px;display:flex;justify-content:space-between;align-items:flex-end;font-size:26px;font-weight:500;color:${sub}">
    <span>${foot[0]}</span><span style="font-variant-numeric:tabular-nums">${foot[1]}</span>
  </div>
</div>`;
const designs = {
  beta: { bg: '#0A0A0A', ink: '#FFFFFF', sub: '#8A8A8A', kicker: 'Pass', title: 'Beta', label: 'Early tester. Thank you for building Kalyx with us.', foot: ['kalyxwallet.com', 'Season 1 · 2026'], big: true },
  ambassador: { bg: '#F4F4F2', ink: '#0A0A0A', sub: '#6B6B6B', kicker: 'Referral', title: 'Ambassador', label: 'Three or more friends joined Kalyx thanks to you.', foot: ['kalyxwallet.com', 'Tier 3+'], big: true },
  founder: { bg: '#E9E4D8', ink: '#0A0A0A', sub: '#5E584C', kicker: 'No. 001', title: 'Founder', label: 'Built Kalyx from the first line of code.', foot: ['kalyxwallet.com', '1 of 1'], big: true },
  launch: { bg: '#0A0A0A', ink: '#FFFFFF', sub: '#8A8A8A', kicker: 'Launch', title: 'I was there.', label: 'The wallet that protects you and that you understand.', foot: ['kalyxwallet.com', 'Jul 16, 2027'], big: true },
};
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1080, height: 1080 } });
  for (const [k, d] of Object.entries(designs)) {
    await p.setContent(`<html><head><style>${fonts}body{margin:0}</style></head><body>${card(d)}</body></html>`);
    await p.waitForTimeout(300); await p.screenshot({ path: `${__dirname}/${k}.png` });
  }
  await b.close();
})();
