import http from 'http';
import { test } from '../fixtures/extension.js';
import { expect } from '@playwright/test';
import { resetBrowserState, createTabs, createWindow, getCurrentWindowId } from '../helpers/tabs.js';
import { openPopup } from '../helpers/popup.js';

// Real pages from a local server, which counts how often each was loaded.
let server;
let base;
const loads = {};

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    loads[req.url] = (loads[req.url] || 0) + 1;
    res.setHeader('content-type', 'text/html');
    res.end(`<title>${req.url}</title>`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(() => server.close());

test.beforeEach(async ({ sw, context }) => {
  await resetBrowserState(sw, context);
  for (const k of Object.keys(loads)) delete loads[k];
});

const pageTabs = (sw, windowId) => sw.evaluate(async ({ windowId, base }) => (await chrome.tabs.query({ windowId }))
  .filter((t) => t.url.startsWith(base)).map(({ url, status, discarded }) => ({ url, status, discarded })), { windowId, base });
const asleepPaths = async (sw, windowId) => (await pageTabs(sw, windowId))
  .filter((t) => t.discarded).map((t) => new URL(t.url).pathname);

// Opens n loaded pages in this window, then the popup (as a tab).
async function setUp({ sw, context, extensionId }, n) {
  const windowId = await getCurrentWindowId(sw);
  await createTabs(sw, Array.from({ length: n }, (_, i) => `${base}/${i + 1}`));
  await expect.poll(async () => (await pageTabs(sw, windowId)).filter((t) => t.status === 'complete').length).toBe(n);
  return { windowId, popup: await openPopup(context, extensionId) };
}

test('hibernates this window\'s other tabs and leaves another window alone, then wakes only those', async ({ sw, context, extensionId }) => {
  const { windowId, popup } = await setUp({ sw, context, extensionId }, 4);
  const other = await createWindow(sw, [`${base}/other`, `${base}/other2`]);
  await expect.poll(async () => (await pageTabs(sw, other.windowId)).filter((t) => t.status === 'complete').length).toBe(2);
  await sw.evaluate(async (u) => {
    const [t] = await chrome.tabs.query({ url: u });
    await chrome.tabs.update(t.id, { pinned: true });
  }, `${base}/1`);

  await popup.bringToFront();
  await popup.keyboard.press('q');
  await expect(popup.locator('#hibernateWindow')).toBeEnabled();
  await popup.keyboard.press('1');
  await expect(popup.locator('#actionResult')).toHaveText(/^Hibernated \d tabs$/);
  expect((await asleepPaths(sw, windowId)).sort()).toEqual(['/2', '/3', '/4']);
  expect(await asleepPaths(sw, other.windowId)).toEqual([]);
  await expect(popup.locator('#hibernatedCount')).toHaveText(/^\d hibernated$/);

  await popup.keyboard.press('q');
  await expect(popup.locator('#wakeWindow')).toBeEnabled();
  await popup.keyboard.press('3');
  await expect(popup.locator('#actionResult')).toHaveText(/^Woke \d tabs$/);
  await expect.poll(() => asleepPaths(sw, windowId)).toEqual([]);
  // Loaded again once each; the tab that was awake was not touched.
  await expect.poll(() => [1, 2, 3, 4].map((i) => loads[`/${i}`])).toEqual([1, 2, 2, 2]);
});

test('waking more than 10 tabs asks first; Confirm wakes them and Close goes back', async ({ sw, context, extensionId }) => {
  const { windowId, popup } = await setUp({ sw, context, extensionId }, 11);
  await popup.click('#openHibernation');
  await popup.click('#hibernateWindow');
  await expect(popup.locator('#actionResult')).toHaveText(/^Hibernated 1\d tabs$/);
  expect(await asleepPaths(sw, windowId)).toHaveLength(11);

  const [dialog] = await Promise.all([
    context.waitForEvent('page'),
    popup.click('#openHibernation').then(() => popup.click('#wakeWindow')),
  ]);
  await expect(dialog.locator('#windowCount')).toHaveText(/^This will load 1\d hibernating tabs\.$/);
  expect(await asleepPaths(sw, windowId)).toHaveLength(11);
  await dialog.click('#confirmButton');
  await expect(dialog.locator('#dialogResult')).toHaveText(/^Woke 1\d tabs$/, { timeout: 15000 });
  await expect.poll(() => asleepPaths(sw, windowId)).toEqual([]);

  await Promise.all([dialog.waitForEvent('close'), dialog.click('#cancelButton')]);
  await expect.poll(() => sw.evaluate(async (id) => (await chrome.tabs.query({ windowId: id, active: true }))[0]?.url, windowId))
    .toContain('popup.html');
});
