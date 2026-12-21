const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const jobs = process.env.LOGO_ONLY ? [] : [['header',1500,500],['post',1600,900],['cover',1200,630],['avatar',800,800]];
  for (const [k,w,h] of jobs) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: k==='avatar'?1:2 });
    await p.goto('file://' + __dirname + '/social.html?k=' + k); await p.waitForTimeout(800);
    const name = {header:'x-header-1500x500',post:'x-post-1600x900',cover:'og-cover-1200x630',avatar:'avatar-800'}[k];
    await p.screenshot({ path: `${__dirname}/../socials/cubra-${name}${k==='avatar'?'':'@2x'}.png` });
    await p.close();
  }
  // logo PNG exports: open each SVG as its own document so it fills the viewport
  const L = __dirname + '/../logo/';
  for (const [f, w, h] of [['cubra-mark',1024,1024],['cubra-mark-midnight',1024,1024],['cubra-mark-on-black',1024,1024],['cubra-mark-glow',1024,1024],['cubra-mark-glow-transparent',1024,1024],['cubra-app-icon',1024,1024],['cubra-favicon',64,64],['cubra-lockup-midnight',1638,640],['cubra-lockup-midnight-transparent',1638,640],['cubra-lockup-light',1638,640]]) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.goto(`file://${L}${f}.svg`); await p.waitForTimeout(200);
    await p.screenshot({ path: `${L}${f}-${w}.png`, omitBackground: true }); await p.close();
  }
  await b.close();
})();
