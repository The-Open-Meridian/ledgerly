import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
// Reuse installed Playwright from sibling workspace if not installed locally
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

const PORT = 4188;
const URL = `http://127.0.0.1:${PORT}/`;

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  stdio: 'pipe',
  shell: true,
});

await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Preview server startup timeout')), 15_000);
  server.stdout.on('data', (d) => {
    if (String(d).includes(String(PORT))) {
      clearTimeout(timer);
      resolve();
    }
  });
  server.stderr.on('data', (d) => {
    if (String(d).includes(String(PORT))) {
      clearTimeout(timer);
      resolve();
    }
  });
});

let browser;
try {
  browser = await playwright.chromium.launch({ headless: true, channel: 'chrome' }).catch(() => playwright.chromium.launch({ headless: true }));
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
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

  // Enter Persistent Offline Workspace
  await page.getByRole('button', { name: 'Open Persistent Offline Workspace' }).click();
  await page.getByRole('heading', { name: 'Financial Overview' }).waitFor({ timeout: 5000 });

  // Wait 2.5 seconds idle and verify NO infinite effect / network loop!
  counting = true;
  await page.waitForTimeout(2500);
  counting = false;
  if (requestCountAfterLoad > 3) {
    throw new Error(`Possible infinite loop detected: ${requestCountAfterLoad} network requests while idle!`);
  }

  // Quick Entry: add ₹5,000 Cement bags expense
  const tAdd0 = Date.now();
  await page.getByRole('button', { name: /Quick Entry|Add Entry/i }).first().click();
  await page.getByPlaceholder('0.00').fill('5000');
  await page.getByPlaceholder(/50 bags cement/i).fill('Cement bags');
  await page.getByRole('button', { name: 'Save Transaction' }).click();
  await page.getByText('Cement bags').first().waitFor({ timeout: 5000 });
  const addMs = Date.now() - tAdd0;

  // Navigate across all modules
  for (const label of ['Projects', 'Transactions', 'Reports', 'Contacts', 'Backup & Sync', 'Settings', 'Overview']) {
    await page.getByRole('button', { name: label, exact: true }).first().click();
    await page.waitForTimeout(100);
  }

  // Mobile 390px overflow check
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflowPx > 2) {
    throw new Error(`Mobile horizontal overflow detected: ${overflowPx}px`);
  }

  if (consoleErrors.length > 0 || pageErrors.length > 0) {
    throw new Error(`Errors found: console=${JSON.stringify(consoleErrors)} page=${JSON.stringify(pageErrors)}`);
  }

  console.log(
    `ALL LEDGERLY E2E & LAG CHECKS PASSED (load=${loadMs}ms, addTx=${addMs}ms, idleRequests=${requestCountAfterLoad}, mobileOverflow=${overflowPx}px, errors=0).`,
  );
  await browser?.close();
  server.kill();
  process.exit(0);
} catch (err) {
  console.error('LEDGERLY E2E FAILED:', err);
  await browser?.close();
  server.kill();
  process.exit(1);
}
