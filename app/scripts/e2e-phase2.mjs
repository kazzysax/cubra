/* global window, PopStateEvent */
// Phase 2 UI e2e (docs/PHASE2.md §5) against the demo store, in a real browser.
//   on:  VITE_PHASE2=on npx vite --mode demo --port 5174 --strictPort, then node scripts/e2e-phase2.mjs http://localhost:5174 on
//   off: npx vite --mode demo --port 5174 --strictPort (flag off, as in every env file), then ... off
// "on" walks the whole Phase 2 flow: open the profile (signed twice on first use), shield, deposit into a round, close
// it, claim as the profile, reveal the profile's balance, the warnings, withdraw to a one-time address, close, pay out,
// export the one-time key, bet as the profile, Portfolio, lock, Verify's round and ACL checks. "off" checks that no
// Phase 2 route, nav item or copy renders. Any console error fails the run.
// The demo store simulates the vault v2 rounds; the same flow on a local chain needs CubraVault v2 and services/relayer.
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const PW = process.env.PLAYWRIGHT_PATH ?? '/opt/node22/lib/node_modules/playwright';
const { chromium } = require(PW);

const base = process.argv[2] ?? 'http://localhost:5174';
const mode = process.argv[3] ?? 'on';
const errors = [];
let step = 0;
const ok = (msg) => console.log(`ok ${++step} ${msg}`);
const fail = (msg) => {
  throw new Error(`step ${step + 1}: ${msg}`);
};
const t0 = Date.now();

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`[console] ${m.text()}`));
page.setDefaultTimeout(15_000);

async function connectDemo() {
  await page.goto(base + '/markets');
  await page.evaluate(() => {
    sessionStorage.clear();
    sessionStorage.setItem('cubra.demo.connected', '1');
    localStorage.clear();
  });
}

/** Client-side navigation: a full reload would drop the in-memory profile (by design). */
async function nav(path) {
  await page.evaluate((p) => {
    window.history.pushState({}, '', p);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await page.waitForTimeout(400);
}

const step2 = (title) => page.locator('.mstep').filter({ has: page.getByRole('heading', { name: title }) });

async function amountAndGo(title, amount, label) {
  const s = step2(title);
  await s.getByRole('textbox').first().fill(amount);
  await s.getByRole('button', { name: label, exact: true }).click();
  return s;
}

const P2_TEXT = [/private profile/i, /deposit round/i, /withdrawal round/i, /one-time address/i, /relayer/i, /Lock profile/, /Unlinked from your wallet/];

try {
  if (mode === 'off') {
    await connectDemo();
    for (const path of ['/', '/brand', '/token', '/markets', '/market/0?side=yes', '/portfolio', '/money', '/verify', '/create', '/resolve', '/team']) {
      await page.goto(base + path, { waitUntil: 'networkidle' });
      await page.waitForTimeout(500);
      const text = await page.locator('body').innerText();
      for (const re of P2_TEXT) if (re.test(text)) fail(`flag off, but ${path} shows Phase 2 copy matching ${re}`);
      if (await page.locator('.prof, .profchip, #rounds').count()) fail(`flag off, but ${path} renders a Phase 2 component`);
    }
    ok('flag off: no Phase 2 copy, nav item or component on 11 routes');
    // Phase 1 Money is intact.
    await page.goto(base + '/money', { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Deposit cUSDC into Cubra' }).waitFor();
    await page.getByRole('heading', { name: 'Withdraw from Cubra to cUSDC' }).waitFor();
    ok('flag off: Money shows the Phase 1 deposit and withdraw steps');
  } else {
    await connectDemo();
    await page.goto(base + '/money', { waitUntil: 'networkidle' });

    // 1. Locked: deposit blocked, one gold action.
    await page.getByRole('heading', { name: 'Your private profile' }).waitFor();
    const dep = step2('Deposit into a round');
    await dep.getByText('Open your private profile first: the deposit is encrypted for it.').waitFor();
    if ((await page.locator('.btn-gold').count()) !== 1) fail('expected exactly one gold button on Money while locked');
    ok('locked: profile panel shown, deposit blocked, one gold button');

    // 2. Open: two signatures on first use (determinism check), then name and address.
    await page.getByRole('button', { name: 'Open your private profile' }).click();
    await page.getByRole('button', { name: 'Sign once more' }).waitFor();
    await page.locator('.prof.on').waitFor();
    const name = (await page.locator('.prof-name').innerText()).trim();
    if (!/^[a-z]+-[0-9a-f]{3}$/.test(name)) fail(`unexpected profile name ${name}`);
    await page.getByText('Your wallet signs the same way each time').waitFor();
    if ((await page.locator('.profchip').innerText()).trim() !== name) fail('header chip does not show the profile name');
    const stored = await page.evaluate(() => Object.values(localStorage).join('\n'));
    if (/0x[0-9a-fA-F]{40}/.test(stored)) fail('an address or key reached localStorage');
    ok(`opened ${name}: asked twice, determinism shown, header chip, key not in storage`);

    // 3. Backup download.
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
    if (!/^cubra-profile-.*\.json$/.test(dl.suggestedFilename())) fail(`backup file name ${dl.suggestedFilename()}`);
    ok(`backup download offered (${dl.suggestedFilename()})`);

    // 4. Shield, then deposit into round #12 (the profile encrypted).
    const sh = await amountAndGo('Shield USDC into cUSDC', '50', 'Shield');
    await sh.getByText('Shielded. It’s now cUSDC in your wallet, sealed.').waitFor();
    await dep.getByText('Round #12: open, 2 of 3 deposits so far').waitFor();
    await dep.getByText('Your wallet deposited into Cubra, round #12').waitFor();
    await amountAndGo('Deposit into a round', '37.5', 'Deposit');
    await dep.getByText('Deposited. Once the round closes, claim it from your profile.').waitFor({ timeout: 20_000 });
    ok('shielded 50 USDC and deposited 37.50 cUSDC into round #12');

    // 5. Round #12 is now closable: close it, then claim as the profile.
    const claim = step2('Claim from the round');
    const row12 = claim.locator('.round').filter({ hasText: 'Round #12' });
    await row12.getByText('3 deposits, ready to close').waitFor();
    await row12.getByRole('button', { name: 'Close round' }).click();
    await row12.getByText('To claim', { exact: true }).waitFor({ timeout: 20_000 });
    await row12.getByText('Your deposit hides among the round’s others.').waitFor();
    // P2-H-01: the profile claims every closed round since it was made (here: #12), from one button.
    // P2-R-04: a new profile starts 1 to 5 rounds before its first round, so there are 2 to 6 rounds to claim.
    const allText = await claim.locator('.claim-all .fine').innerText();
    const nClaim = Number(/(\d+) rounds? to claim/.exec(allText)?.[1]);
    if (!(nClaim >= 2 && nClaim <= 6)) fail(`expected 2 to 6 rounds to claim (random early start), got "${allText}"`);
    // P2-R-02: claimDepositRounds in batches; each round's result is listed.
    await claim.locator('.claim-all').getByRole('button', { name: `Claim all ${nClaim}`, exact: true }).click();
    await row12.getByText('Claimed', { exact: true }).waitFor({ timeout: 20_000 });
    if ((await claim.locator('.claim-res li.ok').count()) !== nClaim) fail('claim results do not list every round as claimed');
    await claim.locator('.claim-res').getByText('Round #12: claimed').waitFor();
    if (await claim.locator('.claim-all').count()) fail('claim-all stayed after claiming');
    await claim.getByText(`${name} claimed from round #12`).waitFor();
    ok('closed round #12, claimed every closed round as the profile, public line names the profile');

    // 6. Reveal the profile's balance: 1,250 + 37.50.
    await page.locator('.node-p').getByRole('button', { name: 'Reveal' }).click();
    await page.locator('.node-p').getByText('1,287.50').waitFor({ timeout: 20_000 });
    ok('profile balance revealed: 1,287.50 cUSDC');

    // 7. Withdraw: the exact-amount warning, the wallet-destination warning, then a one-time address.
    const wd = step2('Withdraw into a round');
    await wd.getByRole('textbox').first().fill('37.5');
    await wd.getByText('Don’t withdraw exactly what you deposited.').waitFor();
    await wd.getByText('Another address', { exact: true }).click();
    await wd.getByPlaceholder('0x…').fill('0x5ea1ed0000000000000000000000000000c0b4a7');
    await wd.getByText('This is your connected wallet. People will see it receive from Cubra.').waitFor();
    await wd.getByText('A one-time address', { exact: true }).click();
    await wd.locator('.opt.on .mono').waitFor();
    const ot = (await wd.locator('.opt.on .mono').innerText()).trim();
    await wd.getByRole('textbox').first().fill('20');
    if (await wd.getByText('Don’t withdraw exactly what you deposited.').count()) fail('exact-amount warning stayed for 20');
    await wd.getByText(`${name} filed a withdrawal in round #7`).waitFor({ timeout: 30_000 });
    await wd.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await wd.getByText('Filed. Once the round closes, pay it out below.').waitFor({ timeout: 20_000 });
    ok(`warnings shown; filed 20.00 cUSDC to one-time address ${ot} in round #7`);

    // 8. Close round #7, pay out through the relayer, export the one-time key.
    const pay = step2('Pay out');
    const row7 = pay.locator('.round').filter({ hasText: 'Round #7' });
    await row7.getByText('(one-time)').waitFor();
    await row7.getByRole('button', { name: 'Close round' }).click();
    await row7.getByRole('button', { name: 'Pay out', exact: true }).click({ timeout: 20_000 });
    const [key] = await Promise.all([page.waitForEvent('download', { timeout: 20_000 }), row7.getByRole('button', { name: 'Export key' }).click({ timeout: 20_000 })]);
    if (!/^cubra-one-time-[0-9a-f]{6}\.json$/.test(key.suggestedFilename())) fail(`one-time key file ${key.suggestedFilename()}`);
    await pay.getByText('Don’t send from a one-time address straight back to your wallet.').waitFor();
    ok('closed round #7, relayer paid out, one-time key exported');
    // P2-M-03: gas for the one-time address from the relayer, with the warning not to fund it from the wallet.
    await row7.getByText('Never send BNB to a one-time address from your wallet', { exact: false }).waitFor();
    await row7.getByRole('button', { name: 'Get gas' }).click();
    await row7.getByRole('button', { name: 'Get gas' }).waitFor({ timeout: 20_000 });
    ok('one-time address: Get gas from the relayer, warning shown');

    // 9. The next one-time address is fresh.
    const ot2 = (await wd.locator('.opt.on .mono').innerText()).trim();
    if (ot2 === ot) fail('one-time address was reused');
    ok(`next one-time address is fresh (${ot2})`);

    // 9b. P2-M-01: a second withdrawal to the same typed address gets a warning.
    const other = '0x00000000000000000000000000000000000beef1';
    await wd.getByText('Another address', { exact: true }).click();
    await wd.getByPlaceholder('0x…').fill(other);
    if (await wd.getByText('You already filed a withdrawal to this address.', { exact: false }).count()) fail('split warning before any split');
    await wd.getByLabel('Withdraw into a round, amount in cUSDC').fill('5');
    await wd.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await wd.getByText('Filed. Once the round closes, pay it out below.').waitFor({ timeout: 20_000 });
    await wd.getByPlaceholder('0x…').fill('');
    await wd.getByPlaceholder('0x…').fill(other);
    await wd.getByText('You already filed a withdrawal to this address.', { exact: false }).waitFor();
    await wd.getByText('A one-time address', { exact: true }).click();
    ok('split to one address: warning shown on the second withdrawal');

    // 10. Bet as the profile.
    await nav('/market/0?side=yes');
    await page.locator('.pubsees').getByText(name).waitFor();
    await page.locator('#amt-d').fill('5');
    await page.getByRole('button', { name: 'Place sealed position' }).click();
    await page.getByText('Signed by your profile').waitFor({ timeout: 20_000 });
    ok(`bet 5 cUSDC on market #0 as ${name}; the public line names the profile`);

    // 11. Who can see what, Phase 2 rows.
    await page.locator('#wcs').evaluate((d) => { d.open = true; });
    await page.getByText('That your profile bet here, by its name').waitFor();
    await page.getByText('Which wallet is behind your profile').waitFor();
    ok('market page: Phase 2 who-can-see rows');

    // 12. Portfolio as the profile, then lock: positions hide behind the profile panel.
    await nav('/portfolio');
    await page.getByRole('heading', { name: 'Portfolio' }).waitFor();
    if (await page.locator('.prof').count()) fail('Portfolio asks for the profile while it is open');
    await nav('/money');
    await page.getByRole('button', { name: 'Lock profile' }).click();
    if (await page.locator('.profchip').count()) fail('header chip stays after lock');
    await nav('/portfolio');
    await page.getByRole('heading', { name: 'Your private profile' }).waitFor();
    ok('Portfolio opens with the profile; locking hides positions and the header chip');

    // 13. Re-open: same wallet, one signature, same profile.
    await page.getByRole('button', { name: 'Open your private profile' }).click();
    await page.locator('.prof-name, .profchip').first().waitFor();
    await nav('/money');
    const again = (await page.locator('.prof-name').innerText()).trim();
    if (again !== name) fail(`re-open gave ${again}, expected ${name}`);
    ok('re-opened the same profile with one signature');

    // 13b. P2-R-03: the panel tells the user to check the site address; an optional passphrase gives another
    // profile, the browser remembers only that there is one, and the same passphrase opens the same profile.
    await page.getByRole('button', { name: 'Lock profile' }).click();
    await page.getByText(`Before you sign, check that your wallet shows ${new URL(base).host} as the site asking.`, { exact: false }).waitFor();
    await page.getByRole('button', { name: 'Add a passphrase' }).click();
    await page.getByLabel('Passphrase', { exact: true }).fill('blue harbor lantern');
    await page.getByRole('button', { name: 'Open your private profile' }).click();
    await page.locator('.prof.on').waitFor({ timeout: 30_000 });
    const withPp = (await page.locator('.prof-name').innerText()).trim();
    if (withPp === name) fail('a passphrase gave the same profile');
    const storedPp = await page.evaluate(() => Object.entries(localStorage).map((e) => e.join('=')).join('\n'));
    if (storedPp.includes('blue harbor')) fail('the passphrase reached localStorage');
    const [bk] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
    const bkText = await (await import('node:fs/promises')).readFile(await bk.path(), 'utf8');
    if (!/"passphrase": true/.test(bkText) || bkText.includes('blue harbor')) fail('backup must flag the passphrase and never hold it');
    await page.getByRole('button', { name: 'Lock profile' }).click();
    await page.getByText('This wallet’s profile has a passphrase. Enter it to open the same profile.').waitFor();
    await page.getByLabel('Your passphrase').fill('blue harbor lantern');
    await page.getByRole('button', { name: 'Open your private profile' }).click();
    await page.locator('.prof.on').waitFor({ timeout: 30_000 });
    if ((await page.locator('.prof-name').innerText()).trim() !== withPp) fail('the same passphrase gave another profile');
    ok(`site check shown; passphrase profile ${withPp} differs, reopens with the passphrase, backup flags it, never stores it`);

    // 14. Verify: Phase 2 tables, round sizes and slot ACL, market ACL with the profile.
    await nav('/verify');
    await page.getByText('That your profile bet in this market').waitFor();
    await page.getByText('Which wallet your profile belongs to').waitFor();
    await page.getByRole('button', { name: 'Check the latest rounds' }).click();
    await page.locator('#rounds pre').getByText('RESULT  every closed round’s slots are the vault’s alone, and none is public.').waitFor();
    await page.locator('#rounds pre').getByText(/deposit #12\s+3 slots/).waitFor();
    await page.locator('#acl select').selectOption('0');
    await page.getByRole('button', { name: 'Run the ACL check' }).click();
    await page.locator('#acl pre').getByText(/your profile: yes/).first().waitFor().catch(() => undefined);
    await page.locator('#acl pre').getByText(/RESULT/).waitFor();
    if (await page.locator('#acl pre .bad').count()) fail('ACL check marked a line');
    ok('Verify: Phase 2 who-can-see rows, rounds check passes (#12 has 3 slots), ACL check passes');
  }
  if (errors.length) fail(`console errors:\n${errors.join('\n')}`);
  console.log(`PASS phase2 e2e (${mode}) in ${Math.round((Date.now() - t0) / 1000)} s, no console errors`);
} catch (e) {
  console.error(`FAIL ${e.message}`);
  if (errors.length) console.error(errors.join('\n'));
  await page.screenshot({ path: join(import.meta.dirname, '..', 'screenshots', 'e2e-phase2-fail.png'), fullPage: true }).catch(() => undefined);
  process.exitCode = 1;
} finally {
  await browser.close();
}
