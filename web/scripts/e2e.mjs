// End-to-end check in a real browser at phone size. Drives every feature
// through the interface, then verifies numbers, persistence, offline use,
// the Back button, and that no request leaves the app's own address.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:4173/';
const SHOTS = process.env.SHOTS || '/tmp/shots';
const origin = new URL(BASE).origin;
let failures = 0;
const ok = (cond, label) => {
  if (cond) console.log('  ok  ' + label);
  else {
    failures++;
    console.log('  FAIL ' + label);
  }
};

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
const problems = [];
const foreign = [];
page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
context.on('request', (r) => { const u = r.url(); if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) foreign.push(u); });

const shot = (name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const text = (sel) => page.locator(sel).first().innerText();
const sheet = () => page.locator('dialog.sheet[open]').last();
const stat = async (label) => (await page.locator('.card', { has: page.locator('.stat-label', { hasText: new RegExp('^' + label + '$') }) }).locator('.stat-value').first().innerText()).trim();
const tab = (name) => page.locator('.tab', { hasText: new RegExp('^' + name + '$') }).click();
const fill = (label, value) => sheet().getByLabel(label, { exact: true }).fill(value);
const submit = (label) => sheet().getByRole('button', { name: label, exact: true }).click();
const closed = () => page.waitForFunction(() => !document.querySelector('dialog.sheet[open]') && !(history.state && history.state.overlay));
const hero = async () => (await text('.hero-value')).replace(/\s+/g, ' ').trim();

await page.goto(BASE);
await page.waitForSelector('.shell');

console.log('Income and safe-to-spend');
await page.getByRole('button', { name: 'Set income' }).click();
await submit('Save');
await closed();
await page.getByRole('button', { name: 'Set income' }).click();
await fill('Take-home pay per month', 'abc');
await submit('Save');
ok(await sheet().locator('.field-error').count() === 1, 'rejects a non-numeric income with a message');
await fill('Take-home pay per month', '8,500');
await submit('Save');
await closed();
ok((await hero()) === 'AED 8,500.00', 'safe to spend equals income before any spending: ' + (await hero()));

console.log('Envelopes');
await tab('Envelopes');
const fund = async (name, amount, mode) => {
  await page.getByRole('button', { name: `${name}, edit envelope` }).click();
  await fill('Monthly amount', amount);
  if (mode) await sheet().getByRole('button', { name: mode, exact: true }).click();
  await submit('Save');
  await closed();
};
await fund('Groceries', '1200');
await fund('Food & Dining', '800', 'Roll over');
await fund('Transport & Fuel', '500');
await page.getByRole('button', { name: 'New', exact: true }).click();
await submit('Save');
ok(await sheet().locator('.field-error').count() >= 1, 'new envelope requires a name');
await fill('Name', 'groceries');
await submit('Save');
ok((await sheet().locator('.field-error').last().innerText()).includes('already exists'), 'duplicate envelope name is refused');
await fill('Name', 'Car fund');
await fill('Monthly amount', '400');
await sheet().getByRole('button', { name: 'Sinking fund', exact: true }).click();
await submit('Save');
await closed();
ok((await stat('Allocated')) === 'AED 2,900.00', 'allocated total: ' + (await stat('Allocated')));
ok((await stat('Set aside')) === 'AED 400.00', 'sinking set-aside: ' + (await stat('Set aside')));
await page.getByRole('button', { name: 'Reorder' }).click();
await page.getByRole('button', { name: 'Move Car fund up' }).click();
await page.getByRole('button', { name: 'Done' }).click();
const order = await page.locator('button.card .envelope-name .truncate').allInnerTexts();
ok(order.indexOf('Car fund') === order.length - 2, 'reorder moved Car fund up one place');
await tab('Home');
ok((await hero()) === 'AED 8,100.00', 'sinking fund is held back from safe to spend: ' + (await hero()));

console.log('Transactions');
const addTx = async (merchant, amount, category, type) => {
  await page.getByRole('button', { name: 'Add transaction' }).first().click();
  await fill('Amount', amount);
  await fill('Merchant or description', merchant);
  if (type) await sheet().getByLabel('Type', { exact: true }).selectOption({ label: type });
  if (category) await sheet().getByLabel('Category', { exact: true }).selectOption({ label: category });
  await submit('Add');
};
await page.getByRole('button', { name: 'Add transaction' }).first().click();
await submit('Add');
ok(await sheet().locator('.field-error').count() === 1, 'empty amount is rejected');
await fill('Amount', '-5');
await submit('Add');
ok(await sheet().locator('.field-error').count() === 1, 'negative amount is rejected');
await sheet().getByRole('button', { name: 'Cancel' }).click();
await closed();
await addTx('Carrefour', '142.50', 'Groceries');
await closed();
await addTx('Talabat', '65', 'Food & Dining');
await closed();
await addTx('ENOC', '120.25', 'Transport & Fuel');
await closed();
await addTx('Salary', '8500', null, 'Income');
await closed();
ok((await stat('Spent this cycle')) === 'AED 327.75', 'spent this cycle: ' + (await stat('Spent this cycle')));
ok((await hero()) === 'AED 7,772.25', 'safe to spend after spending: ' + (await hero()));
ok((await stat('Envelope balance')) === 'AED 2,572.25', 'envelope balance: ' + (await stat('Envelope balance')));
await addTx('Carrefour', '142.50', 'Groceries');
ok((await sheet().innerText()).includes('Already recorded?'), 'identical manual entry asks before adding twice');
await submit('Cancel');
await sheet().getByRole('button', { name: 'Cancel' }).click();
await closed();
ok((await stat('Spent this cycle')) === 'AED 327.75', 'declined duplicate was not added');

console.log('Paste a bank message, learn a merchant');
const SMS = 'Dear Customer, Debit Card Purchase of AED 39.95 from account ending with 1234 was done by Card ending with 5678 from TIM HORTONS on 05/12/2026, your available balance is AED 326.77';
await tab('Activity');
await page.getByRole('button', { name: 'Paste bank message' }).click();
await sheet().getByLabel('Bank message').fill('Your OTP for AED 100.00 transaction is 123456.');
await submit('Read message');
ok((await sheet().locator('.field-error').innerText()).includes('does not look like'), 'OTP message is refused');
await sheet().getByLabel('Bank message').fill(SMS);
await submit('Read message');
await page.waitForFunction(() => document.querySelector('dialog.sheet[open] .sheet-title')?.textContent === 'Review transaction');
ok((await sheet().getByLabel('Amount', { exact: true }).inputValue()) === '39.95', 'parsed the purchase amount, not the balance');
ok((await sheet().getByLabel('Merchant or description').inputValue()) === 'TIM HORTONS', 'parsed the merchant');
ok((await sheet().getByLabel('Category', { exact: true }).inputValue()) === 'Food & Dining', 'guessed the category');
ok((await sheet().getByLabel('Account', { exact: true }).inputValue()) === 'Ruya', 'detected the bank');
await submit('Add');
await closed();
await page.getByRole('button', { name: /^TIM HORTONS/ }).click();
await sheet().getByLabel('Category', { exact: true }).selectOption({ label: 'Entertainment' });
await submit('Save');
await closed();
await page.getByRole('button', { name: 'Paste bank message' }).click();
await sheet().getByLabel('Bank message').fill(SMS.replace('39.95', '18.00'));
await submit('Read message');
await page.waitForFunction(() => document.querySelector('dialog.sheet[open] .sheet-title')?.textContent === 'Review transaction');
ok((await sheet().getByLabel('Category', { exact: true }).inputValue()) === 'Entertainment', 'remembered merchant category is applied next time');
await submit('Add');
await closed();
await page.getByRole('button', { name: 'Spending', exact: false }).first().click();
ok((await page.locator('.row.tap').count()) === 5, 'spending filter shows 5 of 6 entries');
await page.getByLabel('Search activity').fill('tim');
ok((await page.locator('.row.tap').count()) === 2, 'search narrows to Tim Hortons');
await page.getByLabel('Search activity').fill('zzzz');
ok((await page.locator('.empty-title').innerText()) === 'No matches', 'empty search result is explained');
await page.getByLabel('Search activity').fill('');
await shot('activity');

console.log('Back button closes a sheet instead of leaving');
await page.getByRole('button', { name: 'Add', exact: true }).click();
await page.goBack();
await closed();
ok(page.url().endsWith('#/activity'), 'Back closed the sheet and stayed on Activity');
await page.getByRole('button', { name: /^Carrefour/ }).click();
await sheet().getByRole('button', { name: 'Delete' }).click();
ok(await page.locator('dialog.sheet[open]').count() === 2, 'delete asks for confirmation on top of the editor');
await page.goBack();
await page.waitForFunction(() => document.querySelectorAll('dialog.sheet[open]').length === 1);
ok(true, 'Back closed only the confirmation');
await sheet().getByRole('button', { name: 'Cancel' }).click();
await closed();

console.log('Savings goals');
await tab('Goals');
await page.getByRole('button', { name: 'New goal' }).click();
await fill('Goal name', 'Emergency fund');
await fill('Target', '10000');
await fill('Already saved (optional)', '2500');
await submit('Save');
await closed();
await page.getByRole('button', { name: 'Add savings' }).click();
await fill('Amount to add', '500');
await submit('Add savings');
await closed();
await page.getByRole('button', { name: 'Take out' }).click();
await fill('Amount to take out', '99999');
await submit('Take out');
ok(await sheet().locator('.field-error').count() === 1, 'cannot take out more than is saved');
await fill('Amount to take out', '1000');
await submit('Take out');
await closed();
ok((await hero()) === 'AED 2,000.00', 'goal total after add and take out: ' + (await hero()));
await shot('goals');
await tab('Home');
ok((await stat('Spent this cycle')) === 'AED 385.70', 'goals never change spending: ' + (await stat('Spent this cycle')));

console.log('Bills, planned payments, balance, salary');
await page.getByRole('button', { name: 'Settings' }).click();
await page.getByRole('button', { name: /^Recurring bills/ }).click();
await page.getByRole('button', { name: 'Add recurring bill' }).click();
await fill('Bill name', 'Rent');
await fill('Amount each month', '3000');
await sheet().getByLabel('Due on day').selectOption('28');
await submit('Save');
await closed();
ok((await stat('Still due this month')) === 'AED 3,000.00', 'bill counted as still due');
await shot('bills');
await page.goBack();
await page.getByRole('button', { name: /^Planned payments/ }).click();
await page.getByRole('button', { name: 'Add planned payment' }).click();
await fill('Payment name', 'Car insurance');
await fill('Amount', '1800');
await sheet().getByLabel('Remind me').selectOption({ label: '7 days before' });
await submit('Save');
await closed();
ok((await stat('Still to pay')) === 'AED 1,800.00', 'planned payment total');
await page.getByRole('button', { name: 'Mark paid' }).click();
ok((await stat('Still to pay')) === 'AED 0.00', 'marking paid removes it from the total');
await page.getByRole('button', { name: 'Reopen' }).click();
await shot('planned');
await page.goBack();
await page.getByRole('button', { name: /^Account balance and salary/ }).click();
await page.getByRole('button', { name: 'Set current balance' }).click();
await fill('Balance right now', '5000');
await submit('Save');
await closed();
ok((await hero()) === 'AED 5,000.00', 'tracked balance set, older spending not deducted');
await page.getByRole('button', { name: 'Plan a month' }).click();
await fill('Expected salary', '8500');
await submit('Save');
await closed();
await page.getByRole('button', { name: 'Plan a month' }).click();
await submit('Save');
ok((await sheet().locator('.field-error').innerText()).includes('already exists'), 'second salary plan for the same month is refused');
await sheet().getByRole('button', { name: 'Cancel' }).click();
await closed();
await page.getByRole('button', { name: 'Mark received' }).click();
await submit('Mark received');
await closed();
ok((await page.locator('.badge.pos', { hasText: 'Received' }).count()) === 1, 'salary marked received');
ok((await hero()) === 'AED 5,000.00', 'marking salary received adds no money');
await shot('balance');
await page.goBack();
await page.goBack();
await page.getByRole('button', { name: 'Add transaction' }).first().click();
ok((await sheet().getByLabel('Account', { exact: true }).inputValue()) === 'Ruya', 'new entries default to the tracked account');
await fill('Amount', '200');
await fill('Merchant or description', 'Lulu');
await submit('Add');
await closed();
const sub = await page.locator('.row', { hasText: 'Account balance' }).locator('.row-sub').innerText(); ok(sub.startsWith('AED 4,800.00'), 'a new Ruya purchase lowers the tracked balance to 4,800: ' + sub);
ok((await hero()) === 'AED 4,514.30', 'safe to spend = 8500 - 585.70 - 3000 - 400: ' + (await hero()));
await shot('home');

console.log('Insights and history');
await tab('Insights');
ok((await page.locator('.bar').count()) >= 3, 'category bars are drawn');
await shot('insights');
await page.getByRole('button', { name: 'Full history' }).click();
ok((await page.locator('.row').count()) === 2, 'history shows this month and today');
await shot('history');
await page.goBack();
await tab('Envelopes');
await shot('envelopes');

console.log('Settings: cycle, sample, exports, restore, clear');
await tab('Home');
await page.getByRole('button', { name: 'Settings' }).click();
await shot('settings');
await page.getByRole('button', { name: /^Test the Ruya reader/ }).click();
await page.getByRole('button', { name: /^Test the Ruya reader/ }).click();
ok((await page.locator('.toast').last().innerText()).includes('already added'), 'sample twice is ignored as a duplicate');
const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^Export to Excel/ }).click()]);
const xlsxPath = await xlsx.path();
ok(xlsx.suggestedFilename().endsWith('.xlsx') && readFileSync(xlsxPath).length > 3000 && readFileSync(xlsxPath).subarray(0, 2).toString() === 'PK', 'Excel export downloads a real workbook');
const [backup] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^Export full backup/ }).click()]);
const backupPath = await backup.path();
const backupJson = JSON.parse(readFileSync(backupPath, 'utf8'));
ok(backupJson.app === 'SpendWatch' && backupJson.tables.transactions.length === 8, 'backup contains all 8 transactions');
await page.getByRole('button', { name: /^Clear transaction history/ }).click();
await submit('Clear transactions');
await closed();
await page.goBack();
ok((await stat('Spent this cycle')) === 'AED 0.00', 'history cleared');
await page.getByRole('button', { name: 'Settings' }).click();
await page.getByRole('button', { name: /^Restore a backup/ }).click();
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), submit('Choose backup file')]);
await chooser.setFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
await page.waitForSelector('.toast.neg');
ok((await page.locator('.toast.neg').innerText()).includes('not a SpendWatch backup'), 'a wrong file is refused and nothing changes');
await page.getByRole('button', { name: /^Restore a backup/ }).click();
const [chooser2] = await Promise.all([page.waitForEvent('filechooser'), submit('Choose backup file')]);
await chooser2.setFiles(backupPath);
await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('Backup restored')));
await page.goBack();
ok((await stat('Spent this cycle')) === 'AED 728.20', 'restore brought back every transaction: ' + (await stat('Spent this cycle')));

console.log('Persistence, offline, privacy');
await page.waitForTimeout(400);
await page.reload();
await page.waitForSelector('.shell');
ok((await stat('Spent this cycle')) === 'AED 728.20', 'data survives a reload');
await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15000 });
await context.setOffline(true);
await page.reload();
await page.waitForSelector('.shell');
ok((await stat('Spent this cycle')) === 'AED 728.20', 'app opens and shows data with no connection');
await tab('Insights');
await tab('Home');
await context.setOffline(false);
const blocked = await page.evaluate(async () => {
  try { await fetch('https://example.com/?leak=1', { mode: 'no-cors' }); return false; } catch { return true; }
});
ok(blocked, 'the page is blocked from contacting an outside server');
const blockedSelf = await page.evaluate(async () => {
  try { await fetch('./manifest.webmanifest'); return false; } catch { return true; }
});
ok(blockedSelf, 'the page cannot open any data connection, even to its own address');
ok(foreign.length === 0, 'no request left the app address' + (foreign.length ? ': ' + foreign.join(', ') : ''));
const realProblems = problems.filter((p) => !p.includes('example.com') && !p.includes('manifest.webmanifest') && !p.includes('Content Security Policy') && !p.includes('ERR_INTERNET_DISCONNECTED'));
ok(realProblems.length === 0, 'no console errors' + (realProblems.length ? ':\n' + realProblems.join('\n') : ''));

console.log('Layout at every size and skin');
const routes = ['home', 'budgets', 'goals', 'activity', 'insights', 'settings', 'appearance', 'bills', 'planned', 'balance', 'history'];
for (const width of [320, 360, 390, 768, 1280]) {
  await page.setViewportSize({ width, height: width >= 768 ? 900 : 760 });
  for (const route of routes) {
    await page.goto(BASE + '#/' + route);
    await page.waitForTimeout(120);
    const overflow = await page.evaluate(() => {
      const doc = document.documentElement;
      const wide = [];
      if (doc.scrollWidth > window.innerWidth + 1) wide.push('page');
      for (const el of document.querySelectorAll('.main *')) {
        if (el.closest('.filters')) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1)) wide.push(el.className || el.tagName);
        if (el.children.length === 0 && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow !== 'ellipsis' && getComputedStyle(el).overflowX === 'visible' && el.clientWidth > 0) wide.push('clipped:' + (el.className || el.tagName) + ':' + el.textContent.slice(0, 30));
      }
      return [...new Set(wide)];
    });
    if (overflow.length) ok(false, `${route} at ${width}px overflows: ${overflow.join(' | ')}`);
  }
}
ok(true, 'checked 11 screens at 5 widths for overflow');
await page.setViewportSize({ width: 390, height: 844 });
for (const skin of ['light', 'dark', 'ocean', 'aurora', 'emerald']) {
  await page.evaluate((s) => localStorage.setItem('spendwatch-skin', s), skin);
  for (const route of ['home', 'budgets', 'settings', 'activity']) {
    await page.goto(BASE + '#/' + route);
    await page.reload();
    await page.waitForSelector('.shell');
    await page.waitForTimeout(1100);
    await page.screenshot({ path: `${SHOTS}/skin-${skin}-${route}.png` });
  }
  await page.goto(BASE + '#/home');
  await page.getByRole('button', { name: 'Add transaction' }).first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/skin-${skin}-sheet.png` });
  // Contrast: every visible text node against its effective background.
  const low = await page.evaluate(() => {
    const parse = (c) => { const m = c.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
    const base = parse(getComputedStyle(document.documentElement).getPropertyValue('--bg-1').trim().replace(/^#(..)(..)(..)$/, (_, a, b, c) => `rgb(${parseInt(a, 16)},${parseInt(b, 16)},${parseInt(c, 16)})`));
    const bgOf = (el) => { const chain = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0) chain.push(c); if (c.a === 1) break; } let bg = base; for (const c of chain.reverse()) bg = over(c, bg); return bg; };
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode; const el = node.parentElement;
      if (!node.textContent.trim() || !el || el.closest('[hidden], .sr-only, noscript')) continue;
      const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
      const style = getComputedStyle(el); if (style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      const fg = over(parse(style.color), bgOf(el)); const bg = bgOf(el);
      const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x); const ratio = (a + 0.05) / (b + 0.05);
      const size = parseFloat(style.fontSize); const big = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      if (ratio < (big ? 3 : 4.5)) out.push(`${ratio.toFixed(2)} "${node.textContent.trim().slice(0, 24)}" .${el.className}`);
    }
    return [...new Set(out)];
  });
  ok(low.length === 0, `${skin}: text contrast meets 4.5:1` + (low.length ? '\n      ' + low.slice(0, 12).join('\n      ') : ''));
  await page.goBack();
}
await browser.close();
console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
