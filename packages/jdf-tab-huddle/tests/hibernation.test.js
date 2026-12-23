// Hibernate / wake: which tabs each scope covers, how they are woken, the
// question before a big wake, and the popup's panel.
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { popupSender, dialogSender } from './senders.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const read = (file) => readFileSync(resolve(__dirname, '../src', file), 'utf8');

let tabs;
const tab = (id, index, extra = {}) => ({
  id, index, windowId: 1, url: `https://site.test/${id}`, status: 'complete',
  active: false, highlighted: false, pinned: false, audible: false, discarded: false, splitViewId: -1, ...extra,
});
const asleep = { discarded: true, status: 'unloaded' };
const send = (message, sender = popupSender) => dispatch({ windowId: 1, ...message }, sender);
const reloaded = () => chrome.tabs.reload.mock.calls.map(([id]) => id);
const discarded = () => chrome.tabs.discard.mock.calls.map(([id]) => id);

beforeEach(() => {
  chrome.runtime.lastError = null;
  chrome.tabs.query.mockImplementation(async ({ active } = {}) => tabs
    .filter((t) => active === undefined || t.active === active).map((t) => ({ ...t })));
  chrome.tabs.get.mockImplementation(async (id) => ({ ...tabs.find((t) => t.id === id) }));
  chrome.tabs.reload.mockReset().mockImplementation(async (id) => {
    Object.assign(tabs.find((t) => t.id === id), { discarded: false, status: 'complete' });
  });
  chrome.tabs.discard.mockReset().mockImplementation(async (id) => ({ id: id + 1000, discarded: true }));
  chrome.tabs.create.mockReset().mockResolvedValue({ id: 504 });
  chrome.tabs.remove.mockReset().mockResolvedValue(undefined);
});

describe('Waking', () => {
  beforeEach(() => {
    tabs = [
      tab(1, 0, asleep), tab(2, 1), tab(3, 2, { active: true, highlighted: true }),
      tab(4, 3, { ...asleep, highlighted: true }), tab(5, 4, { status: 'unloaded' }), tab(6, 5),
      tab(21, 0, { windowId: 2, active: true }), tab(22, 1, { windowId: 2, ...asleep }),
    ];
  });

  test.each([
    ['window', [1, 4, 5]], ['all', [1, 4, 5, 22]],
  ])('%s reloads its hibernating tabs and no others', async (scope, ids) => {
    expect(await send({ action: 'wakeTabs', scope })).toEqual({ success: true, woken: ids.length, failed: 0 });
    expect(reloaded()).toEqual(ids);
  });

  test('a tab that will not reload is counted, and the others still wake', async () => {
    const reload = chrome.tabs.reload.getMockImplementation();
    chrome.tabs.reload.mockImplementation(async (id) => {
      if (id === 4) throw new Error('No tab with id: 4.');
      return reload(id);
    });
    expect(await send({ action: 'wakeTabs', scope: 'window' })).toEqual({ success: true, woken: 2, failed: 1 });
  });

  test('an unknown scope is refused', async () => {
    expect(await send({ action: 'wakeTabs', scope: 'everything' })).toMatchObject({ success: false });
    expect(chrome.tabs.reload).not.toHaveBeenCalled();
  });

  test('without the popup\'s window nothing is woken or hibernated', async () => {
    for (const action of ['countHibernation', 'wakeTabs', 'hibernateTabs']) {
      expect(await dispatch({ action, scope: 'all' }, popupSender))
        .toMatchObject({ success: false, error: expect.stringMatching(/didn't say which window/) });
    }
    expect(chrome.tabs.reload).not.toHaveBeenCalled();
    expect(chrome.tabs.discard).not.toHaveBeenCalled();
  });
});

describe('Waking many tabs', () => {
  const many = (n) => [tab(1, 0, { active: true }), ...Array.from({ length: n }, (_, i) => tab(100 + i, i + 1, asleep))];
  const dialog = (confirmed) => dispatch({ action: 'wakeTabsConfirmation', confirmed }, dialogSender);

  test('10 tabs wake without asking', async () => {
    tabs = many(10);
    expect(await send({ action: 'wakeTabs', scope: 'window' })).toEqual({ success: true, woken: 10, failed: 0 });
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });

  test('11 tabs ask first, in the popup\'s window, and wake on Confirm', async () => {
    tabs = many(11);
    expect(await send({ action: 'wakeTabs', scope: 'window' })).toEqual({ success: true, pending: true });
    expect(chrome.tabs.reload).not.toHaveBeenCalled();
    const [props] = chrome.tabs.create.mock.calls[0];
    expect(props).toMatchObject({ windowId: 1, active: true, openerTabId: 1 });
    expect(props.url).toContain('confirmation-dialog.html?request=wake&tabs=11');

    // The dialog is now the active tab, one tab woke by itself, one closed.
    tabs[0].active = false;
    Object.assign(tabs[1], { discarded: false, status: 'complete' });
    tabs.splice(2, 1);
    tabs.push(tab(504, 12, { active: true }));
    // And one was unloaded again, which gave it a new id.
    tabs[2].id = 900;
    expect(await dialog(true)).toEqual({ success: true, woken: 9, failed: 0 });
    expect(reloaded()).toEqual([900, 103, 104, 105, 106, 107, 108, 109, 110]);
    // The request is spent.
    expect(await dialog(true)).toMatchObject({ success: false, expired: true });
  });

  test('Cancel wakes nothing and closes the dialog', async () => {
    tabs = many(11);
    await send({ action: 'wakeTabs', scope: 'window' });
    expect(await dialog(false)).toEqual({ success: true, cancelled: true });
    expect(chrome.tabs.remove).toHaveBeenCalledWith(504);
    expect(chrome.tabs.reload).not.toHaveBeenCalled();
  });

  test('at most 5 pages load at a time, and a page that never loads gives up its place', async () => {
    vi.useFakeTimers();
    try {
      tabs = many(7);
      chrome.tabs.reload.mockImplementation(async (id) => { tabs.find((t) => t.id === id).status = 'loading'; });
      // Not dispatch(): its own 3 s limit would run out on the fake clock.
      const reply = vi.fn();
      chrome.runtime.onMessage.callListeners({ action: 'wakeTabs', scope: 'window', windowId: 1 }, popupSender, reply);
      await vi.advanceTimersByTimeAsync(1000);
      expect(reloaded()).toHaveLength(5);
      tabs.find((t) => t.id === 100).status = 'complete';
      await vi.advanceTimersByTimeAsync(400);
      expect(reloaded()).toHaveLength(6);
      await vi.advanceTimersByTimeAsync(6000);
      expect(reply).toHaveBeenCalledWith({ success: true, woken: 7, failed: 0 });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Hibernating', () => {
  beforeEach(() => {
    tabs = [
      tab(1, 0, { pinned: true }), tab(2, 1), tab(3, 2, { active: true, splitViewId: 8 }),
      tab(4, 3, { splitViewId: 8 }), tab(5, 4, { audible: true }), tab(6, 5, { status: 'loading' }),
      tab(7, 6, asleep), tab(8, 7, { url: chrome.runtime.getURL('nap-room.html') }), tab(9, 8),
      tab(10, 9, { autoDiscardable: false }), tab(11, 10, { splitViewId: 9 }), tab(12, 11, { splitViewId: 9 }),
      tab(21, 0, { windowId: 2, active: true }), tab(22, 1, { windowId: 2 }),
    ];
  });

  test.each([
    ['window', [2, 9, 11, 12]], ['all', [2, 9, 11, 12, 22]],
  ])('%s leaves tabs in view, playing sound, loading, pinned, kept, asleep or Huddle\'s own', async (scope, ids) => {
    expect(await send({ action: 'hibernateTabs', scope })).toEqual({ success: true, hibernated: ids.length, failed: 0 });
    expect(discarded()).toEqual(ids);
  });

  test('a pair in the background is not in view because another window uses its Split View id', async () => {
    Object.assign(tabs.find((t) => t.id === 21), { splitViewId: 9 });
    expect(await send({ action: 'hibernateTabs', scope: 'window' })).toEqual({ success: true, hibernated: 4, failed: 0 });
    expect(discarded()).toEqual([2, 9, 11, 12]);
  });

  test('a tab the user switches to, or that starts to play, meanwhile stays awake', async () => {
    chrome.tabs.discard.mockImplementation(async (id) => {
      if (id === 2) {
        tabs[2].active = false;
        tabs.find((t) => t.id === 9).active = true;
        // Its Split View partner comes into view with it.
        tabs.find((t) => t.id === 21).active = false;
        tabs.find((t) => t.id === 22).audible = true;
        tabs.find((t) => t.id === 11).active = true;
      }
      return { id: id + 1000 };
    });
    expect(await send({ action: 'hibernateTabs', scope: 'all' })).toEqual({ success: true, hibernated: 1, failed: 0 });
    expect(discarded()).toEqual([2]);
  });

  test('a tab Chrome refuses, with an error or with no tab, is counted as failed', async () => {
    chrome.tabs.discard.mockRejectedValueOnce(new Error('Cannot discard tab')).mockResolvedValueOnce(undefined);
    expect(await send({ action: 'hibernateTabs', scope: 'window' })).toEqual({ success: true, hibernated: 2, failed: 2 });
  });

  test('the counts are what each action would do', async () => {
    expect(await send({ action: 'countHibernation' })).toEqual({
      success: true, wake: { window: 1, all: 1 }, hibernate: { window: 4, all: 5 },
    });
  });
});

describe('The panel', () => {
  const el = (id) => document.getElementById(id);
  const press = (key) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  const countOf = (id) => el(id).querySelector('.tab-count').textContent;
  let replies;

  beforeEach(() => {
    // The real popup markup, so the ids and the script stay in step.
    document.body.className = '';
    document.body.innerHTML = read('popup.html').match(/<body>([\s\S]*)<script/)[1];
    replies = {
      countHibernation: { success: true, wake: { window: 0, all: 6 }, hibernate: { window: 1, all: 4 } },
      wakeTabs: { success: true, woken: 3, failed: 0 },
      hibernateTabs: { success: true, hibernated: 1, failed: 0 },
    };
    chrome.runtime.sendMessage.mockImplementation((message, callback) => {
      if (callback) callback(replies[message.action]);
      return Promise.resolve();
    });
    chrome.windows.getCurrent.mockResolvedValue({ id: 1 });
    chrome.windows.getAll.mockResolvedValue([{ id: 1, tabs: [] }]);
    chrome.tabGroups.query.mockResolvedValue([]);
    initHibernationUi();
    refreshHotkeys();
    document.addEventListener('keydown', handleHotkeyKeydown);
  });

  afterEach(() => document.removeEventListener('keydown', handleHotkeyKeydown));

  const sent = (action) => chrome.runtime.sendMessage.mock.calls.map(([m]) => m).filter((m) => m.action === action);

  test('Q opens it with the counts, disables what has nothing to do, and warns first', () => {
    press('q');
    expect(el('hibernationSection').hidden).toBe(false);
    expect(countOf('hibernateAll')).toBe('4');
    expect(el('wakeWindow').disabled).toBe(true);
    expect(el('wakeAll').getAttribute('aria-label')).toBe('Wake in all windows, 6 tabs');
    expect(el('hibernationNote').textContent).toMatch(/Unsaved text is lost, and a silent call ends/);
    expect(document.activeElement).toBe(el('hibernationSection'));
  });

  test.each([
    ['1', 'hibernateTabs', 'window', 'Hibernated 1 tab'],
    ['2', 'hibernateTabs', 'all', 'Hibernated 1 tab'],
    ['4', 'wakeTabs', 'all', 'Woke 3 tabs'],
  ])('%s runs %s for %s and closes the panel', (key, action, scope, result) => {
    press('q');
    press(key);
    expect(sent(action)).toEqual([{ action, scope, windowId: 1 }]);
    expect(el('hibernationSection').hidden).toBe(true);
    expect(el('actionResult').textContent).toBe(result);
  });

  test('it is modal: the popup\'s keys and a disabled button\'s key do nothing', () => {
    press('q');
    press('d');
    press('3');
    expect(sent('removeDuplicatesWindow')).toEqual([]);
    expect(sent('wakeTabs')).toEqual([]);
    expect(el('hibernationSection').hidden).toBe(false);
  });

  test.each(['Escape', 'c'])('%s closes it and puts focus back on its button', (key) => {
    press('q');
    press(key);
    expect(el('hibernationSection').hidden).toBe(true);
    expect(document.body.classList.contains('hibernating')).toBe(false);
    expect(document.activeElement).toBe(el('openHibernation'));
    expect(document.querySelector('.p-head').hasAttribute('inert')).toBe(false);
  });

  test('a count that failed says so and offers nothing', () => {
    replies.countHibernation = { success: false, error: 'boom' };
    press('q');
    expect(el('hibernationNote').textContent).toBe('Couldn\'t count the tabs: boom');
    expect(el('hibernateAll').disabled).toBe(true);
  });

  test('the row says how many tabs hibernate, and nothing at zero', () => {
    updateHibernatedCount([{ tabs: [tab(1, 0, asleep), tab(2, 1)] }, { tabs: [tab(3, 0, asleep)] }]);
    expect(el('hibernatedCount').textContent).toBe('2 hibernated');
    updateHibernatedCount([{ tabs: [tab(2, 1)] }]);
    expect(el('hibernatedCount').textContent).toBe('');
  });

  test('results say what failed', () => {
    expect(describeActionResult('wakeTabs', { pending: true })).toBe('');
    expect(describeActionResult('wakeTabs', { woken: 2, failed: 1 })).toBe('Woke 2 tabs; 1 couldn\'t be woken');
    expect(describeActionResult('wakeTabs', { woken: 0, failed: 2 })).toBe('Couldn\'t wake any tabs');
    expect(describeActionResult('hibernateTabs', { hibernated: 1, failed: 1 })).toBe('Hibernated 1 tab; 1 couldn\'t be hibernated');
  });
});

describe('The dialog, asking about waking', () => {
  beforeEach(() => {
    document.body.innerHTML = read('confirmation-dialog.html').match(/<body>([\s\S]*)<script/)[1];
    window.close = vi.fn();
    Object.defineProperty(window, 'location', { value: { search: '?request=wake&tabs=43' }, writable: true, configurable: true });
    eval(`(function() { ${read('confirmation-dialog.js')} })();`);
  });

  test('says how many tabs will load, and nothing about splitting', () => {
    expect(document.querySelector('h1').textContent).toBe('Wake tabs');
    expect(document.getElementById('windowCount').textContent).toBe('This will load 43 hibernating tabs.');
    expect(document.getElementById('confirmButton').textContent).toBe('Wake 43 tabs');
    expect(document.body.textContent).not.toMatch(/split|window/i);
  });

  test('Confirm sends its own action and shows the result', async () => {
    chrome.runtime.sendMessage.mockResolvedValue({ success: true, woken: 42, failed: 1 });
    document.getElementById('confirmButton').click();
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ action: 'wakeTabsConfirmation', confirmed: true });
    await vi.waitFor(() => expect(document.getElementById('dialogResult').textContent)
      .toBe('Woke 42 tabs; 1 tab couldn\'t be woken'));
    expect(document.getElementById('cancelButton').textContent).toBe('Close');
  });
});
