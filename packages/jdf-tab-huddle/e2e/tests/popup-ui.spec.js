import { test } from '../fixtures/extension.js';
import { expect } from '@playwright/test';
import { resetBrowserState, createWindow, createTabs, sleep } from '../helpers/tabs.js';
import { openPopup, switchMode } from '../helpers/popup.js';
import { waitForCondition } from '../helpers/assertions.js';
import { URLS } from '../helpers/constants.js';

test.beforeEach(async ({ sw, context }) => {
  await resetBrowserState(sw, context);
});

test('54: Default toggle is "Groups"', async ({ context, extensionId }) => {
  const popup = await openPopup(context, extensionId);

  // The Groups segment should be pressed by default.
  await expect(popup.locator('#modeGroups')).toHaveAttribute('aria-pressed', 'true');
  await expect(popup.locator('#modeFlat')).toHaveAttribute('aria-pressed', 'false');

  await popup.close();
});

test('55: Switch to Flat mode', async ({ context, extensionId }) => {
  const popup = await openPopup(context, extensionId);

  await switchMode(popup, 'individual');

  // The Flat segment should now be pressed.
  await expect(popup.locator('#modeFlat')).toHaveAttribute('aria-pressed', 'true');
  await expect(popup.locator('#modeGroups')).toHaveAttribute('aria-pressed', 'false');

  await popup.close();
});

test('56: Toggle preference persisted', async ({ sw, context, extensionId }) => {
  // Open popup and switch to Flat mode
  const popup1 = await openPopup(context, extensionId);
  await switchMode(popup1, 'individual');
  // The toggle's storage.local.set is fire-and-forget: poll for it to land
  // instead of a fixed sleep.
  await waitForCondition(async () => {
    const result = await sw.evaluate(() => chrome.storage.local.get(['respectGroups']));
    return result.respectGroups === false;
  });
  await popup1.close();

  // Reopen popup and verify Flat mode is restored
  const popup2 = await openPopup(context, extensionId);
  await sleep(300); // allow loadUserPreferences to run

  await expect(popup2.locator('#modeFlat')).toHaveAttribute('aria-pressed', 'true');
  await expect(popup2.locator('#modeGroups')).toHaveAttribute('aria-pressed', 'false');

  await popup2.close();
});

test('57: A single window disables the buttons that need more, without moving any (both toggle states)', async ({ sw, context, extensionId }) => {
  const popup = await openPopup(context, extensionId);
  const needWindows = ['sortAllWindows', 'moveAllToSingleWindow', 'removeDuplicatesAllWindows', 'removeDuplicatesGlobally'];
  for (const mode of ['groups', 'individual']) {
    await switchMode(popup, mode);
    for (const id of needWindows) {
      await expect(popup.locator(`#${id}`)).toBeVisible();
      await expect(popup.locator(`#${id}`)).toBeDisabled();
    }
    await expect(popup.locator('#copyAllWindows')).toBeEnabled();
  }
  const boxes = () => popup.evaluate(() => [...document.querySelectorAll('.btn')].map((b) => {
    const r = b.getBoundingClientRect();
    return [b.id, r.x, r.y, r.width, r.height];
  }));
  const before = await boxes();
  await popup.close();

  await createWindow(sw, [URLS.EXAMPLE_A]);
  const again = await openPopup(context, extensionId);
  for (const id of needWindows) await expect(again.locator(`#${id}`)).toBeEnabled();
  expect(await again.evaluate(() => [...document.querySelectorAll('.btn')].map((b) => {
    const r = b.getBoundingClientRect();
    return [b.id, r.x, r.y, r.width, r.height];
  }))).toEqual(before);
  await again.close();
});

test('57a: Buttons in a row are equally wide, no label is cut, and the tallest popup fits under 600px', async ({ sw, context, extensionId }) => {
  await createWindow(sw, [URLS.EXAMPLE_A]);
  await sw.evaluate(() => chrome.storage.local.set({ snoozedItems: [1, 2, 3].map((n) => createSnoozeRecord({
    type: 'tab', tabs: [{ url: `https://example.com/${n}`, title: `Example ${n}`, index: 0 }],
    windowId: 1, wakeAt: Date.now() + n * 3600e3, preset: 'custom',
  })) }));
  const popup = await openPopup(context, extensionId);
  await expect(popup.locator('.snoozed-item')).toHaveCount(3);
  await expect(popup.locator('#sortAllWindows')).toBeEnabled();
  const layout = await popup.evaluate(() => {
    // Every badge and row shows, whatever this Chrome or window can do.
    document.getElementById('splitViewRow').hidden = false;
    document.querySelectorAll('.btn, .chip').forEach((b) => { b.disabled = false; });
    refreshHotkeys();
    return {
      height: document.body.getBoundingClientRect().height,
      uneven: [...document.querySelectorAll('.grid2, .grid3')].filter((g) => g.checkVisibility())
        .filter((g) => {
          const widths = [...g.children].map((c) => c.getBoundingClientRect().width);
          return Math.max(...widths) - Math.min(...widths) > 0.5;
        }).length,
      cut: [...document.querySelectorAll('.btn')].filter((b) => b.checkVisibility() &&
        (b.scrollWidth > b.clientWidth || b.offsetHeight > 32)).map((b) => b.id),
    };
  });
  expect(layout.uneven).toBe(0);
  expect(layout.cut).toEqual([]);
  expect(layout.height).toBeLessThan(600);
  await popup.close();
});

test('58: Multiple windows: every button is there (both toggle states)', async ({ sw, context, extensionId }) => {
  await createWindow(sw, [URLS.EXAMPLE_A]);
  await sleep(300);

  const popup = await openPopup(context, extensionId);
  await sleep(300);

  const allButtonIds = [
    'sortAllWindows',
    'sortCurrentWindow',
    'extractDomain',
    'extractAllDomains',
    'moveAllToSingleWindow',
    'removeDuplicatesWindow',
    'removeDuplicatesAllWindows',
    'removeDuplicatesGlobally',
  ];

  for (const id of allButtonIds) {
    await expect(popup.locator(`#${id}`)).toBeVisible();
  }

  // Switch to Flat mode — the same buttons remain visible.
  await switchMode(popup, 'individual');

  for (const id of allButtonIds) {
    await expect(popup.locator(`#${id}`)).toBeVisible();
  }

  await popup.close();
});

test('59: All buttons have correct IDs (single action set)', async ({ sw, context, extensionId }) => {
  // Create second window to ensure all buttons are rendered (not hidden)
  await createWindow(sw, [URLS.EXAMPLE_A]);
  await sleep(300);

  const popup = await openPopup(context, extensionId);
  await sleep(300);

  const allButtonIds = [
    'sortAllWindows',
    'sortCurrentWindow',
    'extractDomain',
    'extractAllDomains',
    'moveAllToSingleWindow',
    'removeDuplicatesWindow',
    'removeDuplicatesAllWindows',
    'removeDuplicatesGlobally',
    'copyThisWindow',
    'copyAllWindows',
  ];

  expect(allButtonIds).toHaveLength(10);

  for (const id of allButtonIds) {
    const button = popup.locator(`#${id}`);
    await expect(button).toHaveCount(1);
  }

  await popup.close();
});

test('59a: AI organize is a plain action, with no AI settings cog or model line', async ({ context, extensionId }) => {
  const popup = await openPopup(context, extensionId);

  // The model and key live on the organize page and in Settings.
  await expect(popup.locator('#aiOrganize')).toBeVisible();
  await expect(popup.locator('#aiSettings')).toHaveCount(0);
  await expect(popup.locator('#aiModelLine')).toHaveCount(0);

  await popup.close();
});

test('59b: The popup says what an action did (closed duplicates) and refreshes its counts', async ({ sw, context, extensionId }) => {
  // One page open three times: deduplicating closes two copies.
  await createTabs(sw, [URLS.EXAMPLE_A, URLS.EXAMPLE_A, URLS.EXAMPLE_A, URLS.TEST_A]);
  await sleep(300);

  const popup = await openPopup(context, extensionId);
  // The counts arrive with the popup's first snapshot; read them only then.
  const status = popup.locator('#statusThisWindow');
  await expect(status).toHaveText(/^\d+ tabs?$/);
  const before = parseInt(await status.textContent(), 10);
  await popup.click('#removeDuplicatesWindow');

  // The line appears only once the background has finished (dedupe + sort).
  await expect(popup.locator('#actionResult')).toHaveText('Closed 2 duplicates and sorted');
  await expect(popup.locator('#actionResult')).toHaveAttribute('role', 'status');
  // The footer counts refresh to the new total instead of staying stale.
  await expect(status).toHaveText(`${before - 2} tabs`);

  await popup.close();
});

test('59c: No popup text is below the compact 10.5px step, apart from hotkey badges', async ({ sw, context, extensionId }) => {
  // One sleeping item, so the list's time, Wake, Discard and Nap room show too.
  await sw.evaluate(() => chrome.storage.local.set({ snoozedItems: [createSnoozeRecord({
    type: 'tab', tabs: [{ url: 'https://example.com/', title: 'Example', index: 0 }],
    windowId: 1, wakeAt: Date.now() + 3600e3, preset: 'custom',
  })] }));
  const popup = await openPopup(context, extensionId);
  await expect(popup.locator('.snoozed-item')).toHaveCount(1);
  const small = await popup.evaluate(() => [...document.querySelectorAll('body *')]
    .filter((el) => el.checkVisibility() && !el.closest('.hotkey-hint') &&
      [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
    .map((el) => `${el.id || el.className} ${getComputedStyle(el).fontSize}`)
    .filter((s) => parseFloat(s.split(' ').pop()) < 10.5));
  expect(small).toEqual([]);

  await popup.close();
});
