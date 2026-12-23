import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

describe('Popup Script', () => {
  beforeEach(() => {
    // Setup DOM for popup tests
    document.body.innerHTML = `
      <button id="modeGroups" aria-pressed="true">Groups</button>
      <button id="modeFlat" aria-pressed="false">Flat</button>
      <button id="sortAllWindows">Sort All Windows</button>
      <button id="sortCurrentWindow">Sort Current Window</button>
      <button id="removeDuplicatesWindow">Remove Duplicates</button>
      <button id="removeDuplicatesAllWindows">Remove Duplicates (All Windows)</button>
      <button id="removeDuplicatesGlobally">Remove Duplicates (Globally)</button>
      <button id="extractDomain">Extract Domain</button>
      <button id="extractAllDomains">Extract All Domains</button>
      <button id="moveAllToSingleWindow">Move All To Single Window</button>
      <button id="copyThisWindow">Copy this window</button>
      <button id="copyAllWindows">Copy all windows</button>
      <button id="flattenWindow">Ungroup</button>
      <div id="splitViewRow" hidden>
        <button id="compactWindow">Compact</button>
        <button id="expandWindow">Expand</button>
        <button id="huddleUpWindow">Huddle up</button>
      </div>
      <div id="copyFeedback" class="copy-feedback">Copied!</div>
      <button id="aiOrganize">Organize with AI</button>
      <span id="statusThisWindow"></span>
      <span id="statusAllWindows"></span>
      <div id="actionResult" hidden></div>
    `;

    chrome.storage.local.get.mockImplementation((keys, callback) => {
      callback({ respectGroups: true });
    });
    chrome.storage.local.set.mockImplementation(() => {});
    chrome.tabs.query.mockImplementation((query, callback) => {
      callback([{ id: 1, url: 'https://example.com', active: true }]);
    });
    chrome.runtime.sendMessage.mockImplementation((message, callback) => {
      if (callback) callback({ success: true });
      return Promise.resolve();
    });
  });

  describe('getRespectGroups / setRespectGroups', () => {
    test('setRespectGroups(false) flips the toggle state and DOM', () => {
      setRespectGroups(false);
      expect(getRespectGroups()).toBe(false);
      expect(document.getElementById('modeGroups').getAttribute('aria-pressed')).toBe('false');
      expect(document.getElementById('modeFlat').getAttribute('aria-pressed')).toBe('true');
    });

    test('setRespectGroups(true) restores the Groups state', () => {
      setRespectGroups(false);
      setRespectGroups(true);
      expect(getRespectGroups()).toBe(true);
      expect(document.getElementById('modeGroups').getAttribute('aria-pressed')).toBe('true');
      expect(document.getElementById('modeFlat').getAttribute('aria-pressed')).toBe('false');
    });

    test('persists to chrome.storage.local under "respectGroups" by default', () => {
      setRespectGroups(false);
      expect(chrome.storage.local.set).toHaveBeenCalledWith({ respectGroups: false });
    });

    test('does not persist when { persist: false } is passed', () => {
      setRespectGroups(false, { persist: false });
      expect(chrome.storage.local.set).not.toHaveBeenCalled();
    });
  });

  describe('saveUserPreference function', () => {
    test('should save preference to chrome storage', () => {
      saveUserPreference('respectGroups', false);
      expect(chrome.storage.local.set).toHaveBeenCalledWith({ respectGroups: false });
    });
  });

  describe('loadUserPreferences function', () => {
    test('should load and apply an existing respectGroups preference without re-persisting', () => {
      chrome.storage.local.get.mockImplementation((keys, callback) => {
        callback({ respectGroups: false });
      });

      loadUserPreferences();
      expect(chrome.storage.local.get).toHaveBeenCalledWith(
        ['respectGroups', 'selectedMode'],
        expect.any(Function)
      );
      expect(getRespectGroups()).toBe(false);
      expect(chrome.storage.local.set).not.toHaveBeenCalled();
    });

    test('migrates the legacy selectedMode="individual" preference to respectGroups=false', () => {
      chrome.storage.local.get.mockImplementation((keys, callback) => {
        callback({ selectedMode: 'individual' });
      });

      loadUserPreferences();
      expect(getRespectGroups()).toBe(false);
      // The migrated value is persisted under the new key.
      expect(chrome.storage.local.set).toHaveBeenCalledWith({ respectGroups: false });
    });

    test('migrates a missing/legacy "groups" preference to respectGroups=true', () => {
      chrome.storage.local.get.mockImplementation((keys, callback) => {
        callback({});
      });

      loadUserPreferences();
      expect(getRespectGroups()).toBe(true);
      expect(chrome.storage.local.set).toHaveBeenCalledWith({ respectGroups: true });
    });

    test('a toggle choice made before the saved preference arrives is kept', () => {
      let deliver;
      chrome.storage.local.get.mockImplementation((keys, callback) => {
        deliver = callback;
      });

      initModeToggle();
      setRespectGroups(true, { persist: false });
      loadUserPreferences();
      document.getElementById('modeFlat').click();
      deliver({ respectGroups: true });

      expect(getRespectGroups()).toBe(false);
      expect(document.getElementById('modeFlat').getAttribute('aria-pressed')).toBe('true');
      expect(chrome.storage.local.set).toHaveBeenLastCalledWith({ respectGroups: false });
    });

    test('the saved preference still applies when it arrives before any choice', () => {
      let deliver;
      chrome.storage.local.get.mockImplementation((keys, callback) => {
        deliver = callback;
      });

      initModeToggle();
      loadUserPreferences();
      deliver({ respectGroups: false });

      expect(getRespectGroups()).toBe(false);
    });
  });

  describe('Action functions', () => {
    test('sortAllWindows should send correct message', () => {
      sortAllWindows(true);
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'sortAllWindows', respectGroups: true, windowId: 1 },
        expect.any(Function)
      );
    });

    test('sortCurrentWindow should send correct message', () => {
      sortCurrentWindow(false);
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'sortCurrentWindow', respectGroups: false, windowId: 1 },
        expect.any(Function)
      );
    });

    test('extractDomain should query active tab and send message', () => {
      extractDomain(true);
      expect(chrome.tabs.query).toHaveBeenCalledWith(
        { active: true, currentWindow: true },
        expect.any(Function)
      );
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'extractDomain', tabId: 1, url: 'https://example.com', respectGroups: true, windowId: 1 },
        expect.any(Function)
      );
    });

    test('removeDuplicatesWindow should send correct message', () => {
      removeDuplicatesWindow(true);
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'removeDuplicatesWindow', respectGroups: true, windowId: 1 },
        expect.any(Function)
      );
    });

    test('removeDuplicatesAllWindows should send correct message', () => {
      removeDuplicatesAllWindows(false);
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'removeDuplicatesAllWindows', respectGroups: false, windowId: 1 },
        expect.any(Function)
      );
    });

    test('removeDuplicatesGlobally should send correct message', () => {
      removeDuplicatesGlobally(true);
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'removeDuplicatesGlobally', respectGroups: true, windowId: 1 },
        expect.any(Function)
      );
    });

    test('extractAllDomains should send correct message', () => {
      extractAllDomains(false);
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'extractAllDomains', respectGroups: false, windowId: 1 },
        expect.any(Function)
      );
    });

    test('moveAllToSingleWindow should query active tab and send message', () => {
      moveAllToSingleWindow(true);
      expect(chrome.tabs.query).toHaveBeenCalledWith(
        { active: true, currentWindow: true },
        expect.any(Function)
      );
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'moveAllToSingleWindow', activeTabId: 1, respectGroups: true, windowId: 1 },
        expect.any(Function)
      );
    });

    test('flattenWindow should send correct message (background action name unchanged)', () => {
      flattenWindow();
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'flattenWindow', windowId: 1 },
        expect.any(Function)
      );
    });

    test('compactWindow and expandWindow send their actions', () => {
      compactWindow();
      expandWindow();
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ action: 'compactWindow', windowId: 1 }, expect.any(Function));
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ action: 'expandWindow', windowId: 1 }, expect.any(Function));
    });

    test('huddleUpWindow sends its action with the Groups/Flat choice', () => {
      huddleUpWindow(false);
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ action: 'huddleUpWindow', respectGroups: false, windowId: 1 }, expect.any(Function));
    });

    test('an action sent before the window snapshot asks for the popup\'s own window first', async () => {
      setPopupWindowId(null);
      chrome.windows.getCurrent.mockResolvedValue({ id: 7 });
      sortCurrentWindow(true);
      expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'sortCurrentWindow', respectGroups: true, windowId: 7 },
        expect.any(Function)
      ));
    });
  });

  describe('Copy tabs (this window / all windows)', () => {
    test('copyThisWindow sends scope=window with respectGroups true', () => {
      copyThisWindow(true);
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'copyTabs', respectGroups: true, scope: 'window', windowId: 1 },
        expect.any(Function)
      );
    });

    test('copyThisWindow sends scope=window with respectGroups false', () => {
      copyThisWindow(false);
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'copyTabs', respectGroups: false, scope: 'window', windowId: 1 },
        expect.any(Function)
      );
    });

    test('copyAllWindows sends scope=all with respectGroups true', () => {
      copyAllWindows(true);
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'copyTabs', respectGroups: true, scope: 'all', windowId: 1 },
        expect.any(Function)
      );
    });

    test('copyAllWindows sends scope=all with respectGroups false', () => {
      copyAllWindows(false);
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'copyTabs', respectGroups: false, scope: 'all', windowId: 1 },
        expect.any(Function)
      );
    });
  });

  describe('Copy feedback message', () => {
    test('names the scope so the two buttons are distinguishable', () => {
      expect(copyFeedbackMessage(12, 'window')).toBe('Copied 12 tabs (this window)');
      expect(copyFeedbackMessage(12, 'all')).toBe('Copied 12 tabs (all windows)');
    });

    test('singularises a single tab', () => {
      expect(copyFeedbackMessage(1, 'window')).toBe('Copied 1 tab (this window)');
    });

    test('reports an empty copy rather than claiming tabs were copied', () => {
      expect(copyFeedbackMessage(0, 'all')).toBe('Copied 0 tabs (all windows)');
    });

    test('falls back to "Copied!" when the background sends no count', () => {
      expect(copyFeedbackMessage(undefined, 'window')).toBe('Copied!');
    });
  });

  test('the popup pairs this window (left) with all windows (right), and says each scope to screen readers', () => {
    const page = new window.DOMParser().parseFromString(
      readFileSync(resolve(__dirname, '../src/popup.html'), 'utf8'), 'text/html');
    const pairs = [
      ['sortCurrentWindow', 'sortAllWindows'],
      ['removeDuplicatesWindow', 'removeDuplicatesAllWindows'],
      ['copyThisWindow', 'copyAllWindows'],
    ];
    const grid = page.getElementById('sortCurrentWindow').parentElement;
    expect([...grid.children].map((b) => b.id)).toEqual(pairs.flat());
    for (const [left, right] of pairs) {
      const [l, r] = [page.getElementById(left), page.getElementById(right)];
      expect(l.textContent).toBe(r.textContent);
      for (const b of [l, r]) expect(b.getAttribute('aria-label')).toContain(b.textContent);
      expect(l.getAttribute('aria-label')).toContain('this window');
      expect(r.getAttribute('aria-label')).toContain('all windows');
    }
    expect([...page.querySelectorAll('[data-needs-windows]')].map((b) => b.id).sort()).toEqual(
      ['moveAllToSingleWindow', 'removeDuplicatesAllWindows', 'removeDuplicatesGlobally', 'sortAllWindows']);
  });

  test('the popup declares its language, like the other pages', () => {
    const html = readFileSync(resolve(__dirname, '../src/popup.html'), 'utf8');
    expect(html).toMatch(/<html lang="en">/);
  });

  describe('Error handling', () => {
    test('should handle chrome.runtime.lastError in callbacks', () => {
      chrome.runtime.lastError = { message: 'Test error' };
      const consoleSpy = vi.spyOn(console, 'log');

      sortAllWindows(true);

      const callback = chrome.runtime.sendMessage.mock.calls[0][1];
      callback({ success: false, error: 'Background error' });

      expect(consoleSpy).toHaveBeenCalled();
      // The lost message is what the user reads, not the reply's own error.
      const result = document.getElementById('actionResult');
      expect(result.textContent).toBe("Couldn't sort: Test error");
      expect(result.classList.contains('error')).toBe(true);

      delete chrome.runtime.lastError;
    });
  });

  describe('updateStatusBar', () => {
    test('singular counts: "1 tab" / "1 tab · 1 window" (no groups)', () => {
      const windows = [{ id: 10, tabs: [{ id: 1 }] }];

      updateStatusBar(windows[0], windows, []);

      expect(document.getElementById('statusThisWindow').textContent).toBe('1 tab');
      expect(document.getElementById('statusAllWindows').textContent).toBe('1 tab · 1 window');
    });

    test('plural counts with groups: "N tabs, M groups" style summaries', () => {
      const windows = [
        { id: 10, tabs: [{ id: 1 }, { id: 2 }, { id: 3 }] },
        { id: 20, tabs: [{ id: 4 }, { id: 5 }] },
      ];
      const groups = [{ id: 100, windowId: 10 }, { id: 101, windowId: 10 }, { id: 102, windowId: 20 }];

      updateStatusBar(windows[0], windows, groups);

      expect(document.getElementById('statusThisWindow').textContent).toBe('3 tabs · 2 groups');
      expect(document.getElementById('statusAllWindows').textContent).toBe('5 tabs · 2 windows · 3 groups');
    });
  });

  describe('loadBrowserSnapshot', () => {
    beforeEach(() => {
      document.body.insertAdjacentHTML('beforeend', `
        <div class="multi-window-section" id="mwButtons"></div>
        <button id="mergeStub" data-needs-windows>Merge windows</button>
        <button id="snoozeGroup">Group</button>
      `);
    });

    function mockSnapshot({ popupWindowId, windows, groups = [] }) {
      chrome.windows.getCurrent.mockResolvedValue({ id: popupWindowId });
      chrome.windows.getAll.mockResolvedValue(windows);
      chrome.tabGroups.query.mockResolvedValue(groups);
    }

    test('reads windows and groups once each, in one parallel batch, and no tabs.query', async () => {
      mockSnapshot({ popupWindowId: 10, windows: [{ id: 10, tabs: [{ id: 1, active: true, groupId: -1 }] }] });

      await loadBrowserSnapshot();

      expect(chrome.windows.getCurrent).toHaveBeenCalledTimes(1);
      expect(chrome.windows.getAll).toHaveBeenCalledTimes(1);
      expect(chrome.windows.getAll).toHaveBeenCalledWith({ populate: true });
      expect(chrome.tabGroups.query).toHaveBeenCalledTimes(1);
      expect(chrome.tabs.query).not.toHaveBeenCalled();
    });

    test('uses the popup\'s own window (matched by id, not list order) for "this window" and the Group button', async () => {
      mockSnapshot({
        popupWindowId: 20,
        windows: [
          { id: 10, tabs: [{ id: 1, active: true, groupId: 7 }, { id: 2 }] },
          { id: 20, tabs: [{ id: 3, active: true, groupId: -1 }] },
        ],
        groups: [{ id: 7, windowId: 10 }],
      });

      await loadBrowserSnapshot();

      expect(document.getElementById('statusThisWindow').textContent).toBe('1 tab');
      expect(document.getElementById('statusAllWindows').textContent).toBe('3 tabs · 2 windows · 1 group');
      expect(document.getElementById('snoozeGroup').disabled).toBe(true);
      expect(document.getElementById('mwButtons').style.display).toBe('');
      expect(document.getElementById('mergeStub').disabled).toBe(false);
    });

    test('a single window hides the all-windows count and disables the buttons that need more; a grouped active tab enables the Group button', async () => {
      mockSnapshot({
        popupWindowId: 10,
        windows: [{ id: 10, tabs: [{ id: 1, active: true, groupId: 7 }] }],
        groups: [{ id: 7, windowId: 10 }],
      });

      await loadBrowserSnapshot();

      expect(document.getElementById('mwButtons').style.display).toBe('none');
      expect(document.getElementById('mergeStub').disabled).toBe(true);
      expect(document.getElementById('snoozeGroup').disabled).toBe(false);
      expect(document.getElementById('statusThisWindow').textContent).toBe('1 tab · 1 group');
    });

    test('a failed read leaves the popup\'s defaults in place', async () => {
      chrome.windows.getCurrent.mockResolvedValue({ id: 10 });
      chrome.windows.getAll.mockRejectedValue(new Error('boom'));
      chrome.tabGroups.query.mockResolvedValue([]);

      await loadBrowserSnapshot();

      expect(document.getElementById('mwButtons').style.display).toBe('');
      expect(document.getElementById('snoozeGroup').disabled).toBe(false);
      expect(document.getElementById('statusThisWindow').textContent).toBe('');
    });
  });

  describe('updateSplitViewButtons', () => {
    const tab = (id, splitViewId = -1) => ({ id, splitViewId });

    afterEach(() => {
      delete chrome.tabs.createSplit;
      delete chrome.tabs.unsplit;
    });

    function withSplitApi() {
      chrome.tabs.createSplit = vi.fn();
      chrome.tabs.unsplit = vi.fn();
    }

    test('stays hidden where Chrome cannot create Split Views', () => {
      updateSplitViewButtons([tab(1), tab(2)]);
      expect(document.getElementById('splitViewRow').hidden).toBe(true);
    });

    test('shows the row when the API exists; Expand disabled without splits', () => {
      withSplitApi();
      updateSplitViewButtons([tab(1), tab(2)]);
      expect(document.getElementById('splitViewRow').hidden).toBe(false);
      expect(document.getElementById('compactWindow').disabled).toBe(false);
      expect(document.getElementById('expandWindow').disabled).toBe(true);
      expect(document.getElementById('huddleUpWindow').disabled).toBe(false);
    });

    test('Huddle up needs at least two tabs', () => {
      withSplitApi();
      updateSplitViewButtons([tab(1)]);
      expect(document.getElementById('huddleUpWindow').disabled).toBe(true);
    });

    test('pinned tabs do not count towards Compact', () => {
      withSplitApi();
      updateSplitViewButtons([{ ...tab(1), pinned: true }, { ...tab(2), pinned: true }, tab(3)]);
      expect(document.getElementById('compactWindow').disabled).toBe(true);
    });

    test('a window already fully split disables Compact and enables Expand', () => {
      withSplitApi();
      updateSplitViewButtons([tab(1, 5), tab(2, 5), tab(3)]);
      expect(document.getElementById('compactWindow').disabled).toBe(true);
      expect(document.getElementById('expandWindow').disabled).toBe(false);
    });

    test('loadBrowserSnapshot applies it to the popup\'s window', async () => {
      withSplitApi();
      chrome.windows.getCurrent.mockResolvedValue({ id: 10 });
      chrome.windows.getAll.mockResolvedValue([{ id: 10, tabs: [tab(1, 4), tab(2, 4)] }]);
      chrome.tabGroups.query.mockResolvedValue([]);

      await loadBrowserSnapshot();

      expect(document.getElementById('splitViewRow').hidden).toBe(false);
      expect(document.getElementById('expandWindow').disabled).toBe(false);
    });
  });

  describe('AI wiring — click-driven', () => {
    beforeEach(() => {
      popupSetupEventListeners();
    });

    test('clicking #aiOrganize sends aiGroupTabs with the current respectGroups toggle (Groups mode)', () => {
      setRespectGroups(true, { persist: false });
      document.getElementById('aiOrganize').click();
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'aiGroupTabs', respectGroups: true, windowId: 1 },
        expect.any(Function)
      );
    });

    test('clicking #aiOrganize sends aiGroupTabs with the current respectGroups toggle (Flat mode)', () => {
      setRespectGroups(false, { persist: false });
      document.getElementById('aiOrganize').click();
      expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(
        { action: 'aiGroupTabs', respectGroups: false, windowId: 1 },
        expect.any(Function)
      );
    });

  });

  // The model and the key live on the organize page and in Settings.
  describe('no AI settings in the popup', () => {
    const popupHtml = readFileSync(resolve(__dirname, '../src/popup.html'), 'utf8');

    test('the popup has no AI settings cog and no model line', () => {
      expect(popupHtml).not.toContain('id="aiSettings"');
      expect(popupHtml).not.toContain('openAiSettings');
      expect(popupHtml).not.toContain('id="aiModelLine"');
      expect(popupHtml).toContain('id="aiOrganize"');
    });

    test('the popup script no longer asks for the AI status', () => {
      popupSetupEventListeners();
      document.getElementById('aiOrganize').click();
      const actions = chrome.runtime.sendMessage.mock.calls.map(([m]) => m.action);
      expect(actions).toEqual(['aiGroupTabs']);
      expect(global.updateAiButtonState).toBeUndefined();
      expect(global.openAiSettings).toBeUndefined();
    });
  });
});

describe('Action results', () => {
  test.each([
    ['sortCurrentWindow', { tabs: 14 }, 'Sorted 14 tabs'],
    ['sortCurrentWindow', { tabs: 1 }, 'Sorted 1 tab'],
    ['sortAllWindows', { tabs: 20, windows: 2 }, 'Sorted 20 tabs in 2 windows'],
    ['removeDuplicatesWindow', { removed: 3 }, 'Closed 3 duplicates and sorted'],
    ['removeDuplicatesGlobally', { removed: 1 }, 'Closed 1 duplicate and sorted'],
    ['removeDuplicatesAllWindows', { removed: 0 }, 'No duplicates found'],
    ['flattenWindow', { ungrouped: 5 }, 'Ungrouped 5 tabs'],
    ['flattenWindow', { ungrouped: 0 }, 'No groups to ungroup'],
    ['extractDomain', { moved: 4, domain: 'example.com' }, 'Moved 4 tabs from example.com to a new window'],
    ['extractAllDomains', { windows: 3 }, 'Split into 3 windows'],
    // The dialog opened: the result is shown there, not in the popup.
    ['extractAllDomains', { success: true, pending: true }, ''],
    ['moveAllToSingleWindow', { moved: 6 }, 'Merged 6 tabs into this window'],
    ['moveAllToSingleWindow', { moved: 0 }, 'Nothing to merge'],
    ['compactWindow', { paired: 2 }, 'Paired 2 Split Views'],
    ['expandWindow', { unsplit: 0 }, 'No Split Views to separate'],
    // Part of the work failed: say so instead of reading as success.
    ['compactWindow', { paired: 2, failed: 1 }, "Paired 2 Split Views; 1 couldn't be paired"],
    ['compactWindow', { paired: 0, failed: 2 }, "Couldn't pair any tabs"],
    ['expandWindow', { unsplit: 1, failed: 1 }, "Separated 1 Split View; 1 couldn't be separated"],
    ['expandWindow', { unsplit: 0, failed: 1 }, "Couldn't separate any Split Views"],
    ['huddleUpWindow', { removed: 2, paired: 3 }, 'Closed 2 duplicates, sorted and paired 3 Split Views'],
    ['huddleUpWindow', { removed: 0, paired: 0 }, 'No duplicates, sorted, nothing to pair'],
    ['huddleUpWindow', { removed: 1, paired: 2, failed: 1 }, "Closed 1 duplicate, sorted and paired 2 Split Views; 1 couldn't be split or paired"],
    ['huddleUpWindow', { removed: 1, paired: 2, sortFailed: true }, "Closed 1 duplicate, sorted and paired 2 Split Views; couldn't sort, try Sort"],
    ['removeDuplicatesWindow', { removed: 2, sortFailed: true }, "Closed 2 duplicates; couldn't sort, try Sort"],
    ['removeDuplicatesGlobally', { removed: 0, sortFailed: true }, "No duplicates found; couldn't sort, try Sort"],
    ['extractDomain', { moved: 3, notMoved: 2, domain: 'a.test' }, "Moved 3 tabs from a.test to a new window; 2 couldn't be moved"],
    ['extractDomain', { moved: 3, domain: 'a.test', sortFailed: true }, "Moved 3 tabs from a.test to a new window; couldn't sort, try Sort"],
    ['extractAllDomains', { windows: 3, notMoved: 1 }, "Split into 3 windows; 1 tab couldn't be moved"],
    ['moveAllToSingleWindow', { moved: 5, notMoved: 2 }, "Merged 5 tabs into this window; 2 couldn't be moved"],
    ['moveAllToSingleWindow', { moved: 0, notMoved: 2 }, "Couldn't move any of 2 tabs"],
    ['moveAllToSingleWindow', { moved: 5, sortFailed: true }, "Merged 5 tabs into this window; couldn't sort, try Sort"],
    ['aiGroupTabs', {}, ''],
  ])('%s %j → "%s"', (action, response, expected) => {
    expect(describeActionResult(action, response)).toBe(expected);
  });

  test('the result line is a polite live region that shows the text, and errors are marked', () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="actionResult" role="status" aria-live="polite" hidden></div>');
    const el = document.getElementById('actionResult');
    showActionResult('Sorted 3 tabs');
    expect(el.hidden).toBe(false);
    expect(el.textContent).toBe('Sorted 3 tabs');
    expect(el.classList.contains('error')).toBe(false);
    showActionResult("Couldn't sort: boom", 'error');
    expect(el.classList.contains('error')).toBe(true);
  });
});

describe('Snooze picker is modal', () => {
  test('opening it marks the popup as picking, closing it clears the mark', () => {
    document.body.innerHTML = `
      <div class="grp" id="snoozeSection">
        <button id="snoozeTab" class="chip">Tab</button>
        <div id="snoozePickerPanel" hidden></div>
        <div id="snoozeFeedback"></div>
      </div>`;
    openSnoozePicker('tab');
    expect(document.getElementById('snoozePickerPanel').hidden).toBe(false);
    expect(document.body.classList.contains('picking')).toBe(true);
    closeSnoozePicker();
    expect(document.getElementById('snoozePickerPanel').hidden).toBe(true);
    expect(document.body.classList.contains('picking')).toBe(false);
  });
});
