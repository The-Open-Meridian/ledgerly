import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
let playwright;
for (const candidate of ['playwright-core', 'playwright', '../../settl/node_modules/playwright-core', '../../localforge/node_modules/playwright-core']) {
  try {
    playwright = require(candidate);
    break;
  } catch {
    // try next
  }
}
if (!playwright) throw new Error('Playwright not found');

const PORT = 4189;
const URL = `http://127.0.0.1:${PORT}/`;

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  stdio: 'pipe',
  shell: true,
});

await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Preview server startup timeout')), 15_000);
  const onData = (d) => {
    if (String(d).includes(String(PORT))) {
      clearTimeout(timer);
      resolve();
    }
  };
  server.stdout.on('data', onData);
  server.stderr.on('data', onData);
});

let browser;
try {
  browser = await playwright.chromium
    .launch({ headless: true, channel: 'chrome' })
    .catch(() => playwright.chromium.launch({ headless: true }));
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  let requestCountAfterLoad = 0;
  let counting = false;

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', () => {
    if (counting) requestCountAfterLoad += 1;
  });

  const t0 = Date.now();
  await page.goto(URL, { waitUntil: 'networkidle' });
  const loadMs = Date.now() - t0;

  // 1. Enter Persistent Offline Workspace
  await page.getByRole('button', { name: 'Continue Offline' }).click();
  await page.getByRole('heading', { name: 'Financial Overview' }).waitFor({ timeout: 5000 });

  // 2. Verify ZERO infinite loops while idle
  counting = true;
  await page.waitForTimeout(2500);
  counting = false;
  if (requestCountAfterLoad > 3) {
    throw new Error(`Infinite loop detected: ${requestCountAfterLoad} idle requests`);
  }

  // 3. Create Project
  await page.getByRole('button', { name: 'Projects', exact: true }).first().click();
  await page.getByRole('button', { name: 'New Project' }).click();
  await page.getByPlaceholder(/Project Name/i).fill('Greenfield Villa');
  await page.getByPlaceholder(/Budget Amount/i).fill('500000');
  await page.getByRole('button', { name: 'Save Project' }).click();
  await page.getByText('Greenfield Villa').first().waitFor({ timeout: 5000 });

  // 4. Add Income (₹200,000), Expense (₹50,000), and Transfer (₹25,000)
  await page.getByRole('button', { name: 'Overview', exact: true }).first().click();

  const addEntry = async (typeLabel, amount, desc) => {
    await page.getByRole('button', { name: /Quick Entry|Add Entry/i }).first().click();
    await page.getByRole('button', { name: typeLabel, exact: true }).click();
    await page.getByPlaceholder('0.00').fill(String(amount));
    await page.getByPlaceholder(/50 bags cement/i).fill(desc);
    await page.getByRole('button', { name: 'Save Transaction' }).click();
    await page.getByText(desc).first().waitFor({ timeout: 5000 });
  };

  await addEntry('income', 200000, 'Client Advance');
  await addEntry('expense', 50000, 'Cement & Steel');
  await addEntry('transfer', 25000, 'Bank to Petty Cash');

  // Verify Net Cash Flow = ₹1,50,000 (transfer excluded!)
  const bodyText = await page.textContent('body');
  if (!bodyText.includes('1,50,000')) {
    throw new Error('Expected Net Cash Flow ₹1,50,000 on Overview dashboard');
  }

  // 5. Add Payment Obligation (Receivable ₹100,000)
  await page.getByRole('button', { name: 'Transactions', exact: true }).first().click();
  await page.getByRole('button', { name: /Pending & Dues/i }).click();
  await page.getByRole('button', { name: 'Add Obligation' }).click();
  await page.getByPlaceholder(/Slab Milestone/i).fill('Slab Milestone');
  await page.getByPlaceholder(/Expected Total/i).fill('100000');
  await page.getByRole('button', { name: 'Save Obligation' }).click();
  await page.getByText('Slab Milestone').first().waitFor({ timeout: 5000 });

  // 6. Add Contact
  await page.getByRole('button', { name: 'Contacts', exact: true }).first().click();
  await page.getByPlaceholder('Name', { exact: true }).fill('Rajesh Traders');
  await page.getByRole('button', { name: 'Add Contact' }).click();
  await page.getByText('Rajesh Traders').first().waitFor({ timeout: 5000 });

  // 7. Export formatted Excel (.xlsx) in Reports
  await page.getByRole('button', { name: 'Reports', exact: true }).first().click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15_000 }),
    page.getByRole('button', { name: /Export Excel/i }).click(),
  ]);
  const suggested = download.suggestedFilename();
  if (!suggested.endsWith('.xlsx')) {
    throw new Error(`Expected .xlsx download, got ${suggested}`);
  }

  // 8. Check Backup & Sync + Settings + Mobile 390px layout
  await page.getByRole('button', { name: 'Backup & Sync', exact: true }).first().click();
  await page.getByText(/Google Sheets & Drive/i).first().waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Settings', exact: true }).first().click();
  await page.getByText(/Custom Categories/i).waitFor({ timeout: 5000 });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  // Verify Account & Settings button + Sign Out are reachable on mobile!
  await page.getByRole('button', { name: 'Account & Settings' }).click();
  await page.getByRole('button', { name: /Sign Out/i }).waitFor({ timeout: 5000 });
  const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflowPx > 2) throw new Error(`Mobile horizontal overflow: ${overflowPx}px`);

  if (consoleErrors.length > 0 || pageErrors.length > 0) {
    throw new Error(`Console/Page errors: console=${JSON.stringify(consoleErrors)} page=${JSON.stringify(pageErrors)}`);
  }

  console.log(
    `FULL LEDGERLY E2E AUDIT PASSED (load=${loadMs}ms, idleRequests=${requestCountAfterLoad}, xlsx=${suggested}, mobileOverflow=${overflowPx}px, errors=0).`,
  );
  await browser.close();
  server.kill();
  process.exit(0);
} catch (err) {
  console.error('FULL LEDGERLY E2E FAILED:', err);
  await browser?.close();
  server.kill();
  process.exit(1);
}
