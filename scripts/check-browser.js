// Browser test: opens the real site in Chrome and uses it like a visitor would.
// Run it with: npm run test:browser
// If Chrome is installed somewhere else, set CHROME_PATH first.
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

// Use a temporary database, so the real one is not changed
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'spoonful-browser-'));
process.env.DB_FILE = path.join(folder, 'test.db');
const app = require('../server');
const { db } = require('../src/db');

const RECIPE = '/recipe/52772/teriyaki-chicken-casserole';
const SCREENS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1280, height: 900 },
];

// Does something that opens a new page, and waits until that page has loaded
async function andWait(page, action) {
  await Promise.all([page.waitForNavigation(), action()]);
}

async function testRegistration(page, site) {
  await page.goto(site + '/register');
  await page.type('[name=username]', 'browser_test');
  await page.type('[name=email]', 'browser@example.com');
  await page.type('[name=password]', 'Secret123');
  await page.type('[name=confirm]', 'Secret123');
  await andWait(page, () => page.click('main form button[type=submit]'));
  assert.strictEqual(page.url(), site + '/cookbook');
}

async function testSaving(page, site) {
  await page.goto(site + RECIPE);
  await andWait(page, () => page.click('form.fav-form button'));
  assert.ok(await page.$('[name=note]'), 'the notes form should appear after saving');
}

async function testRating(page) {
  await page.type('[name=note]', 'Use less sugar');
  await page.$eval('[name=rating][value="4"]', (star) => star.click());
  await andWait(page, () => page.$eval('[name=note]', (note) => note.form.requestSubmit()));

  const note = await page.$eval('[name=note]', (field) => field.value);
  const rating = await page.$eval('[name=rating]:checked', (star) => star.value);
  assert.strictEqual(note, 'Use less sugar');
  assert.strictEqual(rating, '4');
}

async function testShoppingList(page, site) {
  await andWait(page, () => page.$eval('form[action^="/shopping/recipe/"]', (form) => form.requestSubmit()));
  await page.goto(site + '/shopping');

  const getItemsLeft = () => page.$eval('[data-shop-left]', (element) => Number(element.textContent));
  const before = await getItemsLeft();
  await page.click('form[data-toggle] button');
  await page.waitForSelector('form[data-toggle] button[aria-checked="true"]');
  assert.strictEqual(await getItemsLeft(), before - 1);
}

// The page must never be wider than the screen
async function testNoSidewaysScrolling(page, site) {
  for (const screen of SCREENS) {
    await page.setViewport({ width: screen.width, height: screen.height });
    for (const address of ['/', '/search?q=chicken', RECIPE, '/cookbook', '/shopping', '/about']) {
      await page.goto(site + address);
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(extra <= 0, `${address} is ${extra}px too wide on a ${screen.name}`);
    }
  }
}

async function main() {
  const server = app.listen(0); // 0 means any free port
  const site = `http://localhost:${server.address().port}`;
  let browser;

  try {
    const chromePath = process.env.CHROME_PATH;
    browser = await puppeteer.launch(chromePath ? { executablePath: chromePath } : { channel: 'chrome' });
    const page = await browser.newPage();

    await testRegistration(page, site);
    console.log('Passed: registration');
    await testSaving(page, site);
    console.log('Passed: saving a recipe');
    await testRating(page);
    console.log('Passed: rating and notes');
    await testShoppingList(page, site);
    console.log('Passed: shopping list');
    await testNoSidewaysScrolling(page, site);
    console.log('Passed: no sideways scrolling on phone, tablet and desktop');
  } catch (err) {
    console.error('Failed:', err.message);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    server.close();
    server.closeAllConnections();
    db.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

main();
