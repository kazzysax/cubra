const { chromium } = require('/opt/node22/lib/node_modules/playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 400, height: 800 } });
  await p.goto('http://127.0.0.1:4179/', { waitUntil: 'networkidle' });
  const btn = p.locator('button[aria-expanded]').first(); console.log('menu btn:', await btn.getAttribute('aria-label'), await btn.getAttribute('aria-expanded'), await btn.evaluate(e=>{const r=e.getBoundingClientRect();return r.width+'x'+r.height}));
  await btn.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(300); console.log('after enter:', await btn.getAttribute('aria-expanded'));
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); console.log('after esc:', await btn.getAttribute('aria-expanded'), 'focus:', await p.evaluate(()=>document.activeElement.getAttribute('aria-label')||document.activeElement.innerText));
  const small = await p.evaluate(() => [...document.querySelectorAll('a,button,summary,input')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.height<24}).map(e=>(e.innerText||e.getAttribute('aria-label')||'').trim().slice(0,20)+' h='+Math.round(e.getBoundingClientRect().height)).slice(0,10)); console.log('targets <24px:', small);
  await b.close(); })();
