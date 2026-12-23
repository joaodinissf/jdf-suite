import { test } from '../fixtures/extension.js';
import { expect } from '@playwright/test';
import { resetBrowserState, createWindow, sleep } from '../helpers/tabs.js';
import { waitForCondition } from '../helpers/assertions.js';

// Which windows the actions across windows work on: ordinary ones only, and
// only regular ones or only incognito ones, whichever the popup is in. And
// which copy of a duplicate stays: the one in view.

const page = (host, path) => `https://${host}.example/${path}`;

test.beforeEach(async ({ sw, context }) => {
  await context.route(/^https?:/, (route) => route.fulfill({ contentType: 'text/html', body: '<textarea></textarea>' }));
  await resetBrowserState(sw, context);
});

/** Every window as { id, type, incognito, urls } (urls in strip order). */
function windowsNow(sw) {
  return sw.evaluate(async () => (await chrome.windows.getAll({ populate: true })).map((w) => ({
    id: w.id,
    type: w.type,
    incognito: w.incognito,
    urls: w.tabs.map((t) => t.pendingUrl || t.url),
  })));
}

/** Opens a window of the given kind and waits for its addresses. */
async function openWindow(sw, options) {
  const id = await sw.evaluate(async (o) => (await chrome.windows.create({ focused: false, ...o })).id, options);
  await sleep(300);
  return id;
}

/** Runs a background action as the popup of `windowId` would, with that window's active tab. */
function run(sw, action, windowId, respectGroups) {
  return sw.evaluate(async ({ action, windowId, respectGroups }) => {
    const [tab] = await chrome.tabs.query({ windowId, active: true });
    return new Promise((resolve) => {
      if (action === 'merge') handleMoveAllToSingleWindow({ activeTabId: tab.id, windowId, respectGroups }, resolve);
      if (action === 'split') handleExtractAllDomains(respectGroups, resolve, windowId);
      if (action === 'extract') handleExtractDomain({ tabId: tab.id, url: tab.url, windowId, respectGroups }, resolve);
      if (action === 'dedupeAcross') handleRemoveDuplicatesGlobally(respectGroups, resolve, windowId);
      if (action === 'dedupe') handleRemoveDuplicatesWindow(windowId, respectGroups, resolve);
      if (action === 'huddleUp') handleHuddleUpWindow(windowId, respectGroups, resolve);
    });
  }, { action, windowId, respectGroups });
}

test.describe('the copy in view stays', () => {
  for (const action of ['dedupe', 'huddleUp']) {
    test(`${action} keeps the active tab, with what was typed in it, not an earlier background copy`, async ({ sw, context }) => {
      test.skip(action === 'huddleUp' && !(await sw.evaluate(() => splitWriteSupported())), 'needs Chrome 155');
      const background = await context.newPage();
      await background.goto(page('form', 'x'));
      const inView = await context.newPage();
      await inView.goto(page('form', 'x'));
      await inView.fill('textarea', 'not saved yet');
      await inView.bringToFront();
      const windowId = await sw.evaluate(async () => (await chrome.windows.getLastFocused()).id);

      const result = await run(sw, action, windowId, true);

      expect(result).toMatchObject({ success: true, removed: 1 });
      await waitForCondition(async () => background.isClosed(), 5000);
      expect(inView.isClosed()).toBe(false);
      expect(await inView.inputValue('textarea')).toBe('not saved yet');
    });
  }

  test('Dedupe across keeps the copy in the window it was started from', async ({ sw }) => {
    await createWindow(sw, [page('dup', '1'), page('other', '1')]);
    const mine = await createWindow(sw, [page('dup', '1'), page('other', '2')]);
    await sleep(300);

    const result = await run(sw, 'dedupeAcross', mine.windowId, true);

    expect(result).toMatchObject({ success: true, removed: 1 });
    const open = await sw.evaluate(async (id) => (await chrome.tabs.get(id)).active, mine.tabIds[0]);
    expect(open).toBe(true);
  });
});

test.describe('pop-up and app windows are left alone', () => {
  // An installed app's window; Chrome opens one for --app.
  test.use({ extraArgs: ['--app=data:text/html,app'] });

  for (const action of ['merge', 'split', 'extract', 'dedupeAcross']) {
    for (const respectGroups of [true, false]) {
      test(`${action} (${respectGroups ? 'Groups' : 'Flat'})`, async ({ sw }) => {
        await openWindow(sw, { type: 'popup', url: page('b', 'call') });
        // The reset keeps one window, which can be the app's own.
        const appId = await openAppWindowId(sw);
        const mine = await createWindow(sw, [page('b', '1'), page('a', '1')]);
        await createWindow(sw, [page('b', '2'), page('a', '2'), page('b', 'call')]);
        await sleep(300);

        const result = await run(sw, action, mine.windowId, respectGroups);

        expect(result.success).toBe(true);
        expect(result.notMoved || 0).toBe(0);
        const after = await windowsNow(sw);
        expect(after.filter((w) => w.type === 'popup').map((w) => w.urls)).toEqual([[page('b', 'call')]]);
        expect(after.some((w) => w.id === appId && w.type === 'app')).toBe(true);
        if (action === 'dedupeAcross') expect(result.removed).toBe(0);
      });
    }
  }
});

function openAppWindowId(sw) {
  return sw.evaluate(async () => (await chrome.windows.getAll()).find((w) => w.type === 'app')?.id);
}

test.describe('with Huddle allowed in Incognito', () => {
  test.use({ allowIncognito: true });

  const regularUrls = [page('a', '1'), page('b', '1'), page('a', '2'), page('b', '2')];
  const secretUrls = [page('a', 's1'), page('b', 's1'), page('a', 's2'), page('b', 's2')];

  // Two regular and two incognito windows with the same two sites.
  async function setUp(sw) {
    const ids = {};
    ids.regular = await openWindow(sw, { url: regularUrls.slice(0, 2) });
    await openWindow(sw, { url: regularUrls.slice(2) });
    ids.incognito = await openWindow(sw, { url: secretUrls.slice(0, 2), incognito: true });
    await openWindow(sw, { url: secretUrls.slice(2), incognito: true });
    // The window every test starts with would count as one more regular one.
    await sw.evaluate(async () => {
      for (const w of await chrome.windows.getAll({ populate: true })) {
        if (w.tabs.every((t) => t.url === 'about:blank')) await chrome.windows.remove(w.id);
      }
    });
    await sleep(300);
    return ids;
  }

  for (const from of ['regular', 'incognito']) {
    for (const respectGroups of [true, false]) {
      const mode = respectGroups ? 'Groups' : 'Flat';
      for (const [action, expected] of [
        ['merge', { moved: 2, notMoved: 0 }],
        ['split', { windows: 2, notMoved: 0 }],
        ['extract', { moved: 2, notMoved: 0 }],
      ]) {
        test(`${action} from ${from === 'incognito' ? 'an' : 'a'} ${from} window moves only ${from} tabs, and counts them (${mode})`, async ({ sw }) => {
          const ids = await setUp(sw);
          const others = (await windowsNow(sw)).filter((w) => w.incognito !== (from === 'incognito'));

          const result = await run(sw, action, ids[from], respectGroups);

          expect(result).toMatchObject({ success: true, sortFailed: false, ...expected });
          const after = await windowsNow(sw);
          expect(after.filter((w) => w.incognito !== (from === 'incognito'))).toEqual(others);
          const mine = after.filter((w) => w.incognito === (from === 'incognito')).map((w) => w.urls);
          const [a1, b1, a2, b2] = from === 'incognito' ? secretUrls : regularUrls;
          const layouts = {
            merge: [[a1, a2, b1, b2]],
            split: [[a1, a2], [b1, b2]],
            extract: [[a1, a2], [b1], [b2]],
          };
          expect(mine.sort((x, y) => x[0].localeCompare(y[0]))).toEqual(layouts[action]);
        });
      }
    }
  }
});
