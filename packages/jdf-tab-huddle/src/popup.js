document.addEventListener('DOMContentLoaded', function () {
  // Initialize the Groups/Flat toggle
  initModeToggle();

  // Load saved preferences (migrates the legacy selectedMode preference)
  loadUserPreferences();

  // Setup event listeners for the action buttons
  setupEventListeners();

  // One windows/tabs/groups snapshot drives the multi-window sections, the
  // snooze Group button and the status bar
  loadBrowserSnapshot();

  // Initialize the Tab Snoozing UI (picker, presets, sleeping list)
  initSnoozeUi();

  // The hibernate / wake panel
  initHibernationUi();

  // Wire up single-key keyboard shortcuts and render their hints
  initKeyboardShortcuts();

  // Show the shortcuts that open Huddle and start Open links as tabs
  // (whatever the user bound them to)
  showOpenShortcut();

  // Open links as tabs, for the tab the popup was opened over
  initOpenLinks();

  // Wire up the Settings link to open the options page
  const settingsLink = document.getElementById('openOptions');
  if (settingsLink) {
    settingsLink.addEventListener('click', (event) => {
      event.preventDefault();
      if (chrome && chrome.runtime && chrome.runtime.openOptionsPage) {
        chrome.runtime.openOptionsPage();
      }
    });
  }
});

// ============================================================
// Groups / Flat toggle
// ============================================================

// In-memory mirror of the toggle's state; kept in sync with the DOM and
// with chrome.storage.local under the 'respectGroups' key.
let currentRespectGroups = true;

// Counts the user's own toggle choices (clicks and the G/F keys, which click
// the buttons). The saved preference loads asynchronously; a choice made
// before it arrives must win over it.
let modeChoiceCount = 0;

// Wire the two segmented-toggle buttons.
function initModeToggle() {
  const groupsBtn = document.getElementById('modeGroups');
  const flatBtn = document.getElementById('modeFlat');
  if (groupsBtn) groupsBtn.addEventListener('click', () => chooseRespectGroups(true));
  if (flatBtn) flatBtn.addEventListener('click', () => chooseRespectGroups(false));
}

// The user picked a mode.
function chooseRespectGroups(value) {
  modeChoiceCount++;
  setRespectGroups(value);
}

// Apply a respectGroups value to the toggle UI and (optionally) persist it.
function setRespectGroups(value, options = {}) {
  const persist = options.persist !== false;
  currentRespectGroups = value;

  const groupsBtn = document.getElementById('modeGroups');
  const flatBtn = document.getElementById('modeFlat');
  if (groupsBtn) groupsBtn.setAttribute('aria-pressed', String(value));
  if (flatBtn) flatBtn.setAttribute('aria-pressed', String(!value));

  if (persist) saveUserPreference('respectGroups', value);

  // The Groups/Flat toggle changed — recompute hotkeys/hints.
  refreshHotkeys();
}

// Current toggle state, read by every action button's click handler.
function getRespectGroups() {
  return currentRespectGroups;
}

// Load user preferences. Migrates the legacy `selectedMode` ('groups' |
// 'individual') string preference to the new boolean `respectGroups` key
// the first time it runs, then persists under the new key going forward.
function loadUserPreferences() {
  const choicesBefore = modeChoiceCount;
  chrome.storage.local.get(['respectGroups', 'selectedMode'], (result) => {
    // The user already chose (and that choice was saved) — keep it.
    if (modeChoiceCount !== choicesBefore) return;
    let value;
    let migrating;
    if (typeof result.respectGroups === 'boolean') {
      value = result.respectGroups;
      migrating = false;
    } else {
      // No new-style preference yet — derive it from the old mode string
      // (defaulting to groups, same default the old UI used).
      value = result.selectedMode !== 'individual';
      migrating = true;
    }
    setRespectGroups(value, { persist: migrating });
  });
}

// Save preference to chrome storage
function saveUserPreference(key, value) {
  chrome.storage.local.set({ [key]: value });
}

// Setup event listeners for the action buttons
function setupEventListeners() {
  document.getElementById('sortAllWindows').addEventListener('click', () => sortAllWindows(getRespectGroups()));
  document.getElementById('sortCurrentWindow').addEventListener('click', () => sortCurrentWindow(getRespectGroups()));
  document.getElementById('removeDuplicatesWindow').addEventListener('click', () => removeDuplicatesWindow(getRespectGroups()));
  document.getElementById('removeDuplicatesAllWindows').addEventListener('click', () => removeDuplicatesAllWindows(getRespectGroups()));
  document.getElementById('removeDuplicatesGlobally').addEventListener('click', () => removeDuplicatesGlobally(getRespectGroups()));
  document.getElementById('extractDomain').addEventListener('click', () => extractDomain(getRespectGroups()));
  document.getElementById('extractAllDomains').addEventListener('click', () => extractAllDomains(getRespectGroups()));
  document.getElementById('moveAllToSingleWindow').addEventListener('click', () => moveAllToSingleWindow(getRespectGroups()));
  document.getElementById('copyThisWindow').addEventListener('click', () => copyThisWindow(getRespectGroups()));
  document.getElementById('copyAllWindows').addEventListener('click', () => copyAllWindows(getRespectGroups()));
  document.getElementById('flattenWindow').addEventListener('click', () => flattenWindow());
  document.getElementById('compactWindow').addEventListener('click', () => compactWindow());
  document.getElementById('expandWindow').addEventListener('click', () => expandWindow());
  document.getElementById('huddleUpWindow').addEventListener('click', () => huddleUpWindow(getRespectGroups()));

  // AI listeners
  document.getElementById('aiOrganize').addEventListener('click', () => aiOrganize(getRespectGroups()));

  // Expand the Sleeping preview into its own full-page tab (the nap room).
  const expandBtn = document.getElementById('expandSleeping');
  if (expandBtn) {
    expandBtn.addEventListener('click', () => {
      chrome.tabs.create({ url: chrome.runtime.getURL('nap-room.html') });
    });
  }
}

// Simple logging helper
function log(message, ...args) {
  console.log('[Tab Organizer]', message, ...args);
  chrome.runtime.sendMessage({ type: 'log', data: { message, args } }).catch(() => { });
}

// Actions sent and not yet answered. A double click (or a held hotkey) would
// otherwise start the same action again while the first run is still moving or
// closing tabs, and the runs trip over each other.
const pendingActions = new Set();

// The id of the window this popup belongs to. Every action sends it: in the
// background, Chrome's "current window" is a window Chrome picks, which can
// be another window than this one. The popup's own getCurrent() is its window.
let popupWindowId = null;

// Sends message with this popup's window id: at once when the window snapshot
// has it (within milliseconds of opening), else after asking for it.
function sendWithWindow(message, callback) {
  const send = (windowId) => chrome.runtime.sendMessage({ ...message, windowId }, callback);
  if (popupWindowId != null) {
    send(popupWindowId);
    return;
  }
  Promise.resolve()
    .then(() => chrome.windows.getCurrent())
    .then((win) => { popupWindowId = (win && win.id) ?? null; send(popupWindowId); }, () => send(null));
}

// Generic function to send actions to the background script. The background
// replies once the work is done; the popup then says what happened and
// refreshes its window/tab counts.
function sendAction(action, data = {}) {
  if (pendingActions.has(action)) return;
  pendingActions.add(action);
  // Says the button is working until the reply (Merge windows can take a second).
  const button = document.querySelector(`[data-action="${action}"]`);
  if (button) button.setAttribute('aria-busy', 'true');
  const message = { action, ...data };
  sendWithWindow(message, function (response) {
    pendingActions.delete(action);
    if (button) button.removeAttribute('aria-busy');
    if (chrome.runtime.lastError) {
      log(`Error from background for action "${action}":`, chrome.runtime.lastError.message);
      showActionResult(`Couldn't ${ACTION_VERBS[action] || 'do that'}: ${chrome.runtime.lastError.message}`, 'error');
      return;
    }
    if (response && !response.success) {
      log(`Background failed for action "${action}":`, response.error);
      showActionResult(`Couldn't ${ACTION_VERBS[action] || 'do that'}: ${response.error || 'unknown error'}`, 'error');
      return;
    }
    if (response && response.cancelled) {
      log(`Action "${action}" was cancelled by the user.`);
    }
    const summary = describeActionResult(action, response || {});
    if (summary) showActionResult(summary, actionResultKind(response || {}));
    loadBrowserSnapshot();
  });
}

// "1 tab" / "3 tabs".
function plural(n, noun) {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

// For error messages: "Couldn't sort: …".
const ACTION_VERBS = {
  sortCurrentWindow: 'sort',
  sortAllWindows: 'sort',
  removeDuplicatesWindow: 'deduplicate',
  removeDuplicatesAllWindows: 'deduplicate',
  removeDuplicatesGlobally: 'deduplicate',
  flattenWindow: 'ungroup',
  extractDomain: 'extract the domain',
  extractAllDomains: 'split domains',
  moveAllToSingleWindow: 'merge windows',
  compactWindow: 'compact',
  expandWindow: 'expand',
  huddleUpWindow: 'huddle up',
  aiGroupTabs: 'organize with AI',
  wakeTabs: 'wake tabs',
  hibernateTabs: 'hibernate tabs',
};

// Appended when an action did its main work but the re-sort after it failed.
const SORT_FAILED_NOTE = '; couldn\'t sort, try Sort';

// Appended when some of the tabs an action meant to move stayed put.
function notMovedNote(r) {
  return r.notMoved ? `; ${r.notMoved} couldn't be moved` : '';
}

// One line saying what an action did, from the counts the background returns.
// Returns '' for actions that report elsewhere (AI opens its own tab, and a
// split or a wake that asks first shows its result in the confirmation dialog).
function describeActionResult(action, r) {
  const sortNote = r.sortFailed ? SORT_FAILED_NOTE : '';
  switch (action) {
    case 'sortCurrentWindow':
      return `Sorted ${plural(r.tabs || 0, 'tab')}`;
    case 'sortAllWindows':
      return `Sorted ${plural(r.tabs || 0, 'tab')} in ${plural(r.windows || 0, 'window')}`;
    case 'removeDuplicatesWindow':
    case 'removeDuplicatesAllWindows':
    case 'removeDuplicatesGlobally':
      // Deduplicating also re-sorts, so say so (or say that it couldn't).
      if (r.sortFailed) {
        return (r.removed ? `Closed ${plural(r.removed, 'duplicate')}` : 'No duplicates found') + sortNote;
      }
      return r.removed ? `Closed ${plural(r.removed, 'duplicate')} and sorted` : 'No duplicates found';
    case 'flattenWindow':
      return r.ungrouped ? `Ungrouped ${plural(r.ungrouped, 'tab')}` : 'No groups to ungroup';
    case 'extractDomain':
      return `Moved ${plural(r.moved || 0, 'tab')}${r.domain ? ` from ${r.domain}` : ''} to a new window`
        + notMovedNote(r) + sortNote;
    case 'extractAllDomains':
      if (r.pending) return '';
      return `Split into ${plural(r.windows || 0, 'window')}`
        + (r.notMoved ? `; ${plural(r.notMoved, 'tab')} couldn't be moved` : '') + sortNote;
    case 'moveAllToSingleWindow':
      if (!r.moved && r.notMoved) return `Couldn't move any of ${plural(r.notMoved, 'tab')}`;
      return r.moved
        ? `Merged ${plural(r.moved, 'tab')} into this window` + notMovedNote(r) + sortNote
        : 'Nothing to merge';
    case 'compactWindow':
      if (r.failed) {
        return r.paired
          ? `Paired ${plural(r.paired, 'Split View')}; ${r.failed} couldn't be paired`
          : 'Couldn\'t pair any tabs';
      }
      return r.paired ? `Paired ${plural(r.paired, 'Split View')}` : 'No neighbouring tabs to pair';
    case 'expandWindow':
      if (r.failed) {
        return r.unsplit
          ? `Separated ${plural(r.unsplit, 'Split View')}; ${r.failed} couldn't be separated`
          : 'Couldn\'t separate any Split Views';
      }
      return r.unsplit ? `Separated ${plural(r.unsplit, 'Split View')}` : 'No Split Views to separate';
    case 'huddleUpWindow':
      return (r.removed ? `Closed ${plural(r.removed, 'duplicate')}` : 'No duplicates')
        + (r.paired ? `, sorted and paired ${plural(r.paired, 'Split View')}` : ', sorted, nothing to pair')
        + (r.failed ? `; ${r.failed} couldn't be split or paired` : '') + sortNote;
    case 'wakeTabs':
      if (r.pending) return '';
      return (r.woken || !r.failed ? `Woke ${plural(r.woken || 0, 'tab')}` : 'Couldn\'t wake any tabs')
        + (r.woken && r.failed ? `; ${r.failed} couldn't be woken` : '');
    case 'hibernateTabs':
      return (r.hibernated || !r.failed ? `Hibernated ${plural(r.hibernated || 0, 'tab')}` : 'Couldn\'t hibernate any tabs')
        + (r.hibernated && r.failed ? `; ${r.failed} couldn't be hibernated` : '');
    default:
      return '';
  }
}

// A reply that says part of the work failed is shown as an error, so it reads
// differently from a clean success and stays up longer.
function actionResultKind(r) {
  return r.failed > 0 || r.notMoved > 0 || r.sortFailed ? 'error' : 'ok';
}

const ACTION_RESULT_MS = 8000;
// Errors are longer and carry what to do next, so they stay up longer.
const ACTION_ERROR_MS = 15000;
let actionResultTimer = null;

function showActionResult(text, kind = 'ok') {
  const el = document.getElementById('actionResult');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('error', kind === 'error');
  el.hidden = false;
  if (actionResultTimer) clearTimeout(actionResultTimer);
  actionResultTimer = setTimeout(() => {
    el.hidden = true;
    updateToastSpace();
  }, kind === 'error' ? ACTION_ERROR_MS : ACTION_RESULT_MS);
  updateToastSpace();
}

// The toasts float over the bottom of the popup. While any is showing, pad the
// page by the stack's height so the footer (or the picker's last row) sits
// above it instead of under it, where clicks would land on the toast. The
// height goes on the root element, whose scroll padding also uses it.
function updateToastSpace() {
  const stack = document.querySelector('.toasts');
  if (!stack) return;
  const showing = [...stack.children].some((el) => !el.hidden &&
    (!el.classList.contains('copy-feedback') || el.classList.contains('visible')));
  document.body.classList.toggle('has-toast', showing);
  const height = showing ? stack.getBoundingClientRect().height : 0;
  const root = document.documentElement.style;
  if (height > 0) root.setProperty('--toast-space', `${Math.ceil(height)}px`);
  else root.removeProperty('--toast-space');
}

// Sort tabs by URL across all windows
function sortAllWindows(respectGroups = true) {
  sendAction('sortAllWindows', { respectGroups });
}

// Sort tabs by URL in current window
function sortCurrentWindow(respectGroups = true) {
  sendAction('sortCurrentWindow', { respectGroups });
}

// Extract tabs from current domain into a new window
function extractDomain(respectGroups = true) {
  chrome.tabs.query({ active: true, currentWindow: true }, function (activeTabs) {
    if (activeTabs.length === 0) {
      log('No active tab found for extractDomain');
      return;
    }
    const activeTab = activeTabs[0];
    sendAction('extractDomain', {
      tabId: activeTab.id,
      url: activeTab.url,
      respectGroups
    });
  });
}

// Remove duplicates within current window only
function removeDuplicatesWindow(respectGroups = true) {
  sendAction('removeDuplicatesWindow', { respectGroups });
}

// Remove duplicates within each window separately
function removeDuplicatesAllWindows(respectGroups = true) {
  sendAction('removeDuplicatesAllWindows', { respectGroups });
}

// Remove duplicates across all windows globally
function removeDuplicatesGlobally(respectGroups = true) {
  sendAction('removeDuplicatesGlobally', { respectGroups });
}

// Extract all domains into separate windows
function extractAllDomains(respectGroups = true) {
  sendAction('extractAllDomains', { respectGroups });
}

// Ungroup all tabs in the current window (background message name kept as
// "flattenWindow" — only the visible label changed to "Ungroup").
function flattenWindow() {
  sendAction('flattenWindow');
}

// Pair adjacent tabs into Split Views / separate every Split View (Chrome 155+).
function compactWindow() {
  sendAction('compactWindow');
}

function expandWindow() {
  sendAction('expandWindow');
}

// Expand, Deduplicate and Compact in one go.
function huddleUpWindow(respectGroups = true) {
  sendAction('huddleUpWindow', { respectGroups });
}

// Move all tabs to a single window
function moveAllToSingleWindow(respectGroups = true) {
  chrome.tabs.query({ active: true, currentWindow: true }, function (activeTabs) {
    if (activeTabs.length === 0) {
      log('No active tab found for moveAllToSingleWindow');
      return;
    }
    const activeTab = activeTabs[0];
    sendAction('moveAllToSingleWindow', {
      activeTabId: activeTab.id,
      respectGroups
    });
  });
}

// Both copy buttons share one feedback line, so a bare "Copied!" leaves it
// ambiguous which scope actually ran. Name the scope and the tab count.
// Falls back to "Copied!" if the background sent no count.
function copyFeedbackMessage(tabCount, scope) {
  if (typeof tabCount !== 'number') return 'Copied!';
  const tabs = tabCount === 1 ? '1 tab' : `${tabCount} tabs`;
  return scope === 'window'
    ? `Copied ${tabs} (this window)`
    : `Copied ${tabs} (all windows)`;
}

const COPY_FEEDBACK_MS = 1500;
let copyFeedbackTimer = null;

function showCopyFeedback(text) {
  const feedback = document.getElementById('copyFeedback');
  if (!feedback) return;
  feedback.textContent = text;
  feedback.classList.add('visible');
  // A second copy restarts the clock instead of being hidden by the first's.
  if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
  copyFeedbackTimer = setTimeout(() => {
    feedback.classList.remove('visible');
    updateToastSpace();
  }, COPY_FEEDBACK_MS);
  updateToastSpace();
}

// A failed copy must say so: otherwise the user pastes whatever was on the
// clipboard before, believing it is their tabs.
function showCopyFailure(message) {
  if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
  copyFeedbackTimer = null;
  const feedback = document.getElementById('copyFeedback');
  if (feedback) feedback.classList.remove('visible');
  showActionResult(`Couldn't copy: ${message || 'unknown error'}`, 'error');
}

// Copy tab URLs to the clipboard.
// scope: 'window' (current window only) | 'all' (every open window).
function copyTabsToClipboard(scope = 'all', respectGroups = true) {
  sendWithWindow({ action: 'copyTabs', respectGroups, scope }, function (response) {
    if (chrome.runtime.lastError) {
      log('Error copying tabs:', chrome.runtime.lastError.message);
      showCopyFailure(chrome.runtime.lastError.message);
      return;
    }
    if (!response || !response.success || response.text === undefined) {
      log('Background failed to copy tabs:', response && response.error);
      showCopyFailure(response && response.error);
      return;
    }
    navigator.clipboard.writeText(response.text).then(() => {
      showCopyFeedback(copyFeedbackMessage(response.tabCount, scope));
    }).catch(err => {
      log('Clipboard write failed:', err);
      showCopyFailure((err && err.message) || 'the clipboard refused the write');
    });
  });
}

// Copy tab URLs from the current window only.
function copyThisWindow(respectGroups = true) {
  copyTabsToClipboard('window', respectGroups);
}

// Copy tab URLs from every open window.
function copyAllWindows(respectGroups = true) {
  copyTabsToClipboard('all', respectGroups);
}

// Read the popup's window, every window with its tabs, and every tab group in
// one parallel batch, then apply that snapshot to each control that depends
// on it. Returns the promise so callers (and tests) can wait for it.
function loadBrowserSnapshot() {
  return Promise.all([
    chrome.windows.getCurrent(),
    chrome.windows.getAll({ populate: true }),
    chrome.tabGroups.query({}),
  ]).then(([popupWindow, windows, groups]) => {
    popupWindowId = popupWindow.id;
    const currentWindow = windows.find(w => w.id === popupWindow.id);
    updateUIForWindowCount(windows);
    updateSnoozeButtonState(currentWindow && currentWindow.tabs.find(t => t.active));
    updateSplitViewButtons(currentWindow ? currentWindow.tabs : []);
    updateStatusBar(currentWindow, windows, groups);
    updateHibernatedCount(windows);
    // Multi-window visibility and the Group button may both have changed —
    // recompute hotkeys once for the whole snapshot.
    refreshHotkeys();
  }).catch(err => {
    log('Could not read windows/tabs for the popup:', err && err.message);
  });
}

// Update UI based on number of windows
function updateUIForWindowCount(windows) {
  // Both ways: a wake can open a second window while the popup stays open.
  document.querySelectorAll('.multi-window-section').forEach(section => {
    section.style.display = windows.length === 1 ? 'none' : '';
  });
  // These act on several windows. They stay in place, disabled, so no button
  // moves when a second window opens or closes.
  document.querySelectorAll('[data-needs-windows]').forEach(button => {
    button.disabled = windows.length === 1;
  });
}

// AI Organize: opens the organize page, which also asks for a key when none
// is on file. The model and key are set there and in Settings, not here.
function aiOrganize(respectGroups = true) {
  sendAction('aiGroupTabs', { respectGroups });
}

// ============================================================
// Tab Snoozing — Popup UI
// ============================================================

// Pending unit while the picker is open: 'tab' | 'selected' | 'window' | 'group'
let pendingSnoozeUnit = null;
// True from sending a snooze until its reply: a double click or a held preset
// key would otherwise snooze the tab twice, or snooze the tab that became
// active after the first one closed.
let snoozeInFlight = false;
// Preset metadata from the background: [{ key, label, wakeAt }]
let snoozePresetData = [];
// True once getSnoozePresets has failed: the picker says so when it opens.
let snoozePresetsFailed = false;

const SNOOZE_UNIT_TO_ACTION = {
  tab: 'snoozeTab',
  selected: 'snoozeSelected',
  window: 'snoozeWindow',
  group: 'snoozeGroup',
};
const SNOOZE_UNIT_TO_BUTTON_ID = {
  tab: 'snoozeTab',
  selected: 'snoozeSelected',
  window: 'snoozeWindow',
  group: 'snoozeGroup',
};
const SNOOZE_PRESET_KEYS = ['laterToday', 'tonight', 'tomorrow', 'weekend', 'nextWeek'];

// Format an epoch ms as a zero-padded local 24h clock ("18:00").
function formatSnoozeClock(wakeAt) {
  const d = new Date(wakeAt);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

// Format an epoch ms as a value for <input type="datetime-local"> (local time).
function toLocalDatetimeValue(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function initSnoozeUi() {
  const tabBtn = document.getElementById('snoozeTab');
  if (!tabBtn) return; // snooze UI not present in this DOM

  // Unit buttons open the picker for their unit.
  document.getElementById('snoozeTab').addEventListener('click', () => openSnoozePicker('tab'));
  document.getElementById('snoozeSelected').addEventListener('click', () => openSnoozePicker('selected'));
  document.getElementById('snoozeWindow').addEventListener('click', () => openSnoozePicker('window'));
  document.getElementById('snoozeGroup').addEventListener('click', () => openSnoozePicker('group'));

  // Picker controls.
  document.getElementById('snoozePickerCancel').addEventListener('click', () => closeSnoozePicker({ restoreFocus: true }));
  document.getElementById('snoozeCustomConfirm').addEventListener('click', () => submitCustomSnooze());

  // Preset buttons stay disabled (so no hotkey binds to them) until their
  // times arrive from the background.
  for (const key of SNOOZE_PRESET_KEYS) {
    const btn = document.getElementById('snoozePreset-' + key);
    if (btn) {
      btn.disabled = true;
      btn.addEventListener('click', () => {
        const data = snoozePresetData.find((d) => d.key === key);
        if (data) submitSnooze(data.wakeAt, key);
      });
    }
  }

  // Constrain the custom input to at least one minute in the future, and let
  // Enter in the field submit it (hotkeys are off while typing there).
  const customInput = document.getElementById('snoozeCustomTime');
  if (customInput) {
    customInput.min = toLocalDatetimeValue(Date.now() + 60000);
    customInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      submitCustomSnooze();
    });
  }

  // Fetch preset times/labels (single source of truth in the background).
  chrome.runtime.sendMessage({ action: 'getSnoozePresets' }, (response) => {
    if (chrome.runtime.lastError || !response || !response.success) {
      snoozePresetsFailed = true;
      for (const key of SNOOZE_PRESET_KEYS) {
        const btn = document.getElementById('snoozePreset-' + key);
        if (btn) btn.textContent = 'Unavailable';
      }
      if (pendingSnoozeUnit) showSnoozeFeedback('Could not load snooze times');
      return;
    }
    snoozePresetsFailed = false;
    snoozePresetData = response.presets || [];
    labelSnoozePresetButtons();
  });

  // Delegated Wake now / Discard clicks on the sleeping list.
  const list = document.getElementById('snoozedList');
  if (list) {
    list.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-action]');
      if (!btn) return;
      const li = btn.closest('.snoozed-item');
      if (!li) return;
      const id = li.getAttribute('data-id');
      const action = btn.getAttribute('data-action');
      if (action === 'wake') wakeNow(id);
      else if (action === 'discard') discardSnooze(id);
    });
  }

  const undoBtn = document.getElementById('discardUndo');
  if (undoBtn) undoBtn.addEventListener('click', () => undoDiscard());

  // Undo stays until the next button press anywhere else (hotkeys click too).
  document.addEventListener('click', (event) => {
    const btn = event.target.closest && event.target.closest('button');
    if (pendingDiscard && btn && !btn.closest('#discardNotice')) hideDiscardNotice();
  });

  document.addEventListener('focusin', rememberListFocus);

  // Live-refresh the list when an alarm fires (or any snooze mutation happens).
  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes && changes.snoozedItems) {
        renderSnoozedList();
      }
    });
  }

  renderSnoozedList();
}

// ============================================================
// Hibernate / wake panel
// ============================================================
// Hibernate unloads tabs but keeps them in the tab strip; Wake loads them
// again. The background decides which tabs that covers, and counts them here.

const HIBERNATION_NOTE = 'Hibernated tabs stay in place and load again when opened. Unsaved text is lost, and a silent call ends. Pinned tabs and tabs playing sound stay awake.';

// The row that opens the panel says how many tabs hibernate now.
function updateHibernatedCount(windows) {
  const el = document.getElementById('hibernatedCount');
  if (!el) return;
  const count = windows.flatMap(w => w.tabs || []).filter(t => t.discarded || t.status === 'unloaded').length;
  el.textContent = count ? `${count} hibernated` : '';
}

function hibernationButtons() {
  return document.querySelectorAll('#hibernationSection [data-scope]');
}

function initHibernationUi() {
  const opener = document.getElementById('openHibernation');
  if (!opener) return;
  opener.addEventListener('click', openHibernation);
  document.getElementById('hibernationCancel').addEventListener('click', closeHibernation);
  hibernationButtons().forEach((btn) => {
    btn.addEventListener('click', () => {
      const wakes = btn.dataset.does === 'wake';
      // The result goes to the popup's result line: slow pages take seconds.
      closeHibernation();
      showActionResult(wakes ? 'Waking tabs…' : 'Hibernating tabs…');
      sendAction(wakes ? 'wakeTabs' : 'hibernateTabs', { scope: btn.dataset.scope });
    });
  });
}

function showHibernationNote(text, isError = false) {
  const note = document.getElementById('hibernationNote');
  note.textContent = text;
  note.classList.toggle('error', isError);
}

// Show or hide the panel. Every other section is hidden while it is open; the
// header is the one left.
function toggleHibernation(open) {
  document.getElementById('hibernationSection').hidden = !open;
  document.getElementById('openHibernation').setAttribute('aria-expanded', String(open));
  document.body.classList.toggle('hibernating', open);
  const head = document.querySelector('.p-head');
  if (head) head.toggleAttribute('inert', open);
  refreshHotkeys();
}

function openHibernation() {
  hibernationButtons().forEach((btn) => {
    btn.disabled = true;
    btn.querySelector('.tab-count').textContent = '…';
  });
  showHibernationNote(HIBERNATION_NOTE);
  toggleHibernation(true);
  document.getElementById('hibernationSection').focus();
  sendWithWindow({ action: 'countHibernation' }, (response) => {
    const error = chrome.runtime.lastError;
    if (error || !response || !response.success) {
      showHibernationNote(`Couldn't count the tabs: ${(error && error.message) || (response && response.error) || 'unknown error'}`, true);
      return;
    }
    hibernationButtons().forEach((btn) => {
      const count = response[btn.dataset.does][btn.dataset.scope];
      btn.disabled = count === 0;
      btn.querySelector('.tab-count').textContent = String(count);
      // The column says the scope, so the name repeats it for screen readers.
      const where = btn.dataset.scope === 'all' ? 'all windows' : 'this window';
      btn.setAttribute('aria-label', `${btn.firstChild.textContent} in ${where}, ${plural(count, 'tab')}`);
    });
    refreshHotkeys();
  });
}

function closeHibernation() {
  toggleHibernation(false);
  document.getElementById('openHibernation').focus();
}

// "Later today" and "Tonight" add a fixed time late in the evening, which can
// land after midnight. Name the day then, instead of calling tomorrow today.
const SNOOZE_SAME_DAY_LABELS = { laterToday: 'Later', tonight: 'In an hour' };

function snoozePresetLabel(p, now = Date.now()) {
  const wake = new Date(p.wakeAt);
  const today = new Date(now);
  const sameDay = wake.getFullYear() === today.getFullYear() &&
    wake.getMonth() === today.getMonth() && wake.getDate() === today.getDate();
  if (SNOOZE_SAME_DAY_LABELS[p.key] && !sameDay) {
    return `${SNOOZE_SAME_DAY_LABELS[p.key]} · ${formatWakeTime(p.wakeAt, now)}`;
  }
  return `${p.label} · ${formatSnoozeClock(p.wakeAt)}`;
}

function labelSnoozePresetButtons() {
  for (const p of snoozePresetData) {
    const btn = document.getElementById('snoozePreset-' + p.key);
    if (btn) {
      btn.textContent = snoozePresetLabel(p);
      btn.disabled = false;
    }
  }
  // Setting the labels removed the key badges, and the buttons are now enabled.
  refreshHotkeys();
}

// Show Compact/Expand only where Chrome can create Split Views, and disable
// whichever has nothing to do in this window. Compact's check is a cheap
// lower bound; the background decides which neighbours can actually pair.
function updateSplitViewButtons(tabs) {
  const row = document.getElementById('splitViewRow');
  if (!row) return;
  const supported = typeof chrome.tabs.createSplit === 'function' &&
    typeof chrome.tabs.unsplit === 'function';
  row.hidden = !supported;
  if (!supported) return;
  const isSplit = t => t.splitViewId != null && t.splitViewId !== -1;
  document.getElementById('compactWindow').disabled = tabs.filter(t => !t.pinned && !isSplit(t)).length < 2;
  document.getElementById('expandWindow').disabled = !tabs.some(isSplit);
  document.getElementById('huddleUpWindow').disabled = tabs.length < 2;
}

// Disable the Group button when the active tab is not in a group.
function updateSnoozeButtonState(activeTab) {
  const grpBtn = document.getElementById('snoozeGroup');
  if (!grpBtn || !activeTab) return;
  const inGroup = activeTab.groupId !== undefined && activeTab.groupId !== -1;
  grpBtn.disabled = !inGroup;
  grpBtn.title = inGroup
    ? 'Snooze the active tab\'s group'
    : 'Snooze the active tab\'s group (active tab is not in a group)';
}

function markSelectedUnitButton(unit) {
  for (const [u, id] of Object.entries(SNOOZE_UNIT_TO_BUTTON_ID)) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    btn.classList.toggle('selected', u === unit);
    btn.setAttribute('aria-expanded', String(u === unit));
  }
}

function openSnoozePicker(unit) {
  const panel = document.getElementById('snoozePickerPanel');
  if (!panel) return;
  // Clicking the already-selected unit again toggles the picker closed.
  if (pendingSnoozeUnit === unit && !panel.hidden) {
    closeSnoozePicker();
    return;
  }
  pendingSnoozeUnit = unit;
  markSelectedUnitButton(unit);
  clearSnoozeFeedback();
  if (snoozePresetsFailed) showSnoozeFeedback('Could not load snooze times');
  panel.hidden = false;
  document.body.classList.add('picking');
  // Every other section is hidden while picking; the header is the one left.
  const head = document.querySelector('.p-head');
  if (head) head.toggleAttribute('inert', true);
  // The picker is now the active (modal) hotkey set.
  refreshHotkeys();
  // Opened by hotkey, focus would stay on <body>: start Tab from the chip.
  const chip = document.getElementById(SNOOZE_UNIT_TO_BUTTON_ID[unit]);
  if (chip) chip.focus();
}

// Hiding the panel would drop focus on <body> if it was inside it; hand it
// back to the unit chip that opened the picker. `restoreFocus` does so even
// when focus was elsewhere (Escape / Cancel after opening by hotkey).
function closeSnoozePicker({ restoreFocus = false } = {}) {
  const panel = document.getElementById('snoozePickerPanel');
  const unit = pendingSnoozeUnit;
  const focusWasInside = !!(panel && panel.contains(document.activeElement));
  if (panel) panel.hidden = true;
  document.body.classList.remove('picking');
  const head = document.querySelector('.p-head');
  if (head) head.toggleAttribute('inert', false);
  pendingSnoozeUnit = null;
  markSelectedUnitButton(null);
  // Back to the main hotkey set.
  refreshHotkeys();
  if (unit && (focusWasInside || restoreFocus)) {
    let chip = document.getElementById(SNOOZE_UNIT_TO_BUTTON_ID[unit]);
    if (!chip || chip.disabled) chip = document.getElementById('snoozeTab');
    if (chip) chip.focus();
  }
}

function showSnoozeFeedback(text) {
  const el = document.getElementById('snoozeFeedback');
  if (!el) return;
  el.textContent = text;
  el.classList.add('visible');
}

function clearSnoozeFeedback() {
  const el = document.getElementById('snoozeFeedback');
  if (!el) return;
  el.textContent = '';
  el.classList.remove('visible');
}

// Send the snooze message for the pending unit and surface the result.
function submitSnooze(wakeAt, preset) {
  const unit = pendingSnoozeUnit;
  if (!unit || snoozeInFlight) return;
  const action = SNOOZE_UNIT_TO_ACTION[unit];
  snoozeInFlight = true;
  sendWithWindow({ action, wakeAt, preset }, (response) => {
    snoozeInFlight = false;
    if (chrome.runtime.lastError) {
      showSnoozeFeedback('Could not snooze');
      return;
    }
    if (response && response.success) {
      // The picker closes, so the confirmation goes to the popup's result line
      // (#snoozeFeedback lives inside the picker and would vanish with it).
      closeSnoozePicker();
      showActionResult('Snoozed until ' + formatWakeTime(response.record.wakeAt));
      // No explicit re-render of the list: the background's storage write
      // fires the chrome.storage.onChanged listener, which re-renders it once.
      // The tabs did change, so the counts, Group button and hotkeys refresh.
      loadBrowserSnapshot();
    } else {
      showSnoozeFeedback((response && response.error) || 'Could not snooze');
    }
  });
}

// Validate the custom datetime (parseable, >= now + 1 min) before submitting.
function submitCustomSnooze() {
  const input = document.getElementById('snoozeCustomTime');
  if (!input) return;
  const value = input.value;
  const parsed = value ? Date.parse(value) : NaN;
  const now = Date.now();
  if (!value || Number.isNaN(parsed) || parsed < now + 60000) {
    showSnoozeFeedback('Pick a time in the future');
    return;
  }
  submitSnooze(parsed, 'custom');
}

// A read that failed never reads as "nothing sleeping": the section stays,
// says so, and offers Retry.
function showSnoozedListError(list, section, countEl) {
  list.innerHTML = '';
  const li = document.createElement('li');
  li.className = 'snoozed-item snoozed-error';
  const text = document.createElement('span');
  text.className = 'snoozed-summary';
  text.textContent = 'Couldn\'t read your sleeping tabs';
  const retry = document.createElement('button');
  retry.id = 'snoozedRetry';
  retry.className = 'snoozed-wake';
  retry.textContent = 'Retry';
  retry.addEventListener('click', () => renderSnoozedList());
  li.appendChild(text);
  li.appendChild(retry);
  list.appendChild(li);
  if (countEl) countEl.hidden = true;
  if (section) section.hidden = false;
  refreshHotkeys();
}

// Rebuild the sleeping list from storage; toggle section visibility and count.
function renderSnoozedList() {
  const list = document.getElementById('snoozedList');
  if (!list) return;
  const section = document.getElementById('sleepingSection');
  const countEl = document.getElementById('sleepingCount');
  chrome.runtime.sendMessage({ action: 'listSnoozed' }, (response) => {
    if (chrome.runtime.lastError || !response || !response.success) {
      showSnoozedListError(list, section, countEl);
      return;
    }
    const items = response.items || [];
    list.innerHTML = '';
    for (const item of items) {
      const li = document.createElement('li');
      li.className = 'snoozed-item';
      li.setAttribute('data-id', item.id);
      if (item.waking) li.setAttribute('data-waking', '');

      const summary = document.createElement('span');
      summary.className = 'snoozed-summary';
      summary.textContent = item.summary;
      summary.title = item.summary;

      const time = document.createElement('span');
      time.className = 'snoozed-time';
      // A record the worker is waking right now says so in its wake time's place.
      time.textContent = item.waking ? 'Waking…' : formatWakeTime(item.wakeAt);

      const wakeBtn = document.createElement('button');
      wakeBtn.className = 'snoozed-wake';
      wakeBtn.setAttribute('data-action', 'wake');
      wakeBtn.textContent = 'Wake';
      wakeBtn.title = 'Wake now: reopen these tabs';
      wakeBtn.setAttribute('aria-label', `Wake ${item.summary} now`);

      const discardBtn = document.createElement('button');
      discardBtn.className = 'snoozed-discard';
      discardBtn.setAttribute('data-action', 'discard');
      discardBtn.innerHTML = DISMISS_ICON;
      discardBtn.title = 'Discard these tabs without reopening them';
      discardBtn.setAttribute('aria-label', `Discard ${item.summary} without reopening`);

      // A wake in progress can be neither woken again nor discarded.
      if (item.waking) {
        wakeBtn.disabled = true;
        discardBtn.disabled = true;
      }

      li.appendChild(summary);
      li.appendChild(time);
      li.appendChild(wakeBtn);
      li.appendChild(discardBtn);
      list.appendChild(li);
    }
    if (countEl) {
      countEl.hidden = false;
      countEl.textContent = String(items.length);
    }
    if (section) section.hidden = items.length === 0;
    // The sleeping list (and its Wake now/Discard buttons) was rebuilt — recompute hotkeys.
    refreshHotkeys();
    restoreListFocus();
  });
}

// The sleeping-list button that last had focus, as { id, index, action }.
// Recorded on focusin, because disabling a row's buttons while its request runs
// (setSnoozedRowPending) can drop focus before the list is rebuilt.
let lastListFocus = null;

function rememberListFocus(event) {
  const btn = event.target.closest && event.target.closest('#snoozedList button[data-action]');
  const li = btn && btn.closest('.snoozed-item[data-id]');
  if (!li) return;
  const rows = [...document.querySelectorAll('#snoozedList .snoozed-item[data-id]')];
  lastListFocus = { id: li.getAttribute('data-id'), index: rows.indexOf(li), action: btn.getAttribute('data-action') };
}

// Only when focus was lost (fell to <body>): put it back on the same button of
// the same row, else on that button in the row now at the same place, skipping
// rows whose buttons are disabled (being woken).
function restoreListFocus() {
  if (!lastListFocus || document.activeElement !== document.body) return;
  const { id, index, action } = lastListFocus;
  const button = (li) => li && li.querySelector(`button[data-action="${action}"]:not(:disabled)`);
  const rows = [...document.querySelectorAll('#snoozedList .snoozed-item[data-id]')];
  const same = button(rows.find((li) => li.getAttribute('data-id') === id));
  const usable = rows.filter(button);
  const target = same || button(usable[Math.min(index, usable.length - 1)]);
  if (!target) return;
  const record = lastListFocus;
  target.focus();
  // A stand-in row keeps the record, so focus goes back to the row if it
  // returns (Undo).
  if (!same) lastListFocus = record;
}

// Disables (or re-enables) a sleeping row's buttons while its request runs,
// so a second Enter can't send it again. A row rebuilt meanwhile is left as
// the new list says.
function setSnoozedRowPending(id, pending) {
  const list = document.getElementById('snoozedList');
  if (!list) return null;
  const li = [...list.querySelectorAll('.snoozed-item')].find((el) => el.getAttribute('data-id') === id);
  if (!li || li.hasAttribute('data-waking')) return li || null;
  for (const btn of li.querySelectorAll('button')) btn.disabled = pending;
  refreshHotkeys();
  return li;
}

// What a wakeSnoozed reply means for the user: an error line, or how many
// tabs came back. Shared wording with the nap room's own copy.
function describeWakeReply(response) {
  if (!response || !response.success) {
    return { text: (response && response.error) || 'Couldn\'t wake these tabs', kind: 'error' };
  }
  const created = response.createdCount || 0;
  if (response.failedCount > 0) {
    return { text: `Reopened ${plural(created, 'tab')} — ${response.failedCount} could not be reopened`, kind: 'error' };
  }
  return { text: `Reopened ${plural(created, 'tab')}`, kind: 'ok' };
}

function wakeNow(id) {
  // The list re-renders via the storage.onChanged listener when the background
  // mutates snoozedItems — no explicit re-render (avoids a double render).
  setSnoozedRowPending(id, true);
  chrome.runtime.sendMessage({ action: 'wakeSnoozed', id }, (response) => {
    setSnoozedRowPending(id, false);
    if (chrome.runtime.lastError) {
      showActionResult(`Couldn't wake: ${chrome.runtime.lastError.message}`, 'error');
      return;
    }
    // Already waking, or woken or discarded meanwhile: the list shows it.
    if (response && !response.success && (response.waking || response.notFound)) {
      renderSnoozedList();
      return;
    }
    const { text, kind } = describeWakeReply(response);
    showActionResult(text, kind);
    // Woken tabs (or a whole window) opened behind the popup: refresh the
    // counts, the multi-window controls and the hotkeys.
    loadBrowserSnapshot();
  });
}

// A drawn close mark (not an emoji, and not a trash can: a sleeping item is
// dismissed, in the nap voice). The button's accessible name comes from its
// aria-label.
const DISMISS_ICON = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">'
  + '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" '
  + 'stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

// Discarding drops the snoozed tabs for good (they were closed at snooze time),
// so it is undoable instead of asking for confirmation. There is no time limit:
// the notice stays until another button is pressed or the popup closes.
let pendingDiscard = null; // { record, undoing }

function discardSnooze(id) {
  chrome.runtime.sendMessage({ action: 'cancelSnoozed', id }, (response) => {
    if (chrome.runtime.lastError) {
      showActionResult(`Couldn't discard: ${chrome.runtime.lastError.message}`, 'error');
      return;
    }
    // A plain { success: false } means it was already gone (woken or discarded
    // elsewhere); the list re-renders from storage, so say nothing.
    if (response && response.error) {
      showActionResult(`Couldn't discard: ${response.error}`, 'error');
      return;
    }
    if (!response || !response.success || !response.record) return;
    showDiscardNotice(response.record);
  });
}

function showDiscardNotice(record) {
  const notice = document.getElementById('discardNotice');
  const text = document.getElementById('discardNoticeText');
  if (!notice || !text) return;
  pendingDiscard = { record };
  text.textContent = `Discarded ${record.summary}.`;
  notice.hidden = false;
  updateToastSpace();
  refreshHotkeys();
  const undo = document.getElementById('discardUndo');
  if (undo) undo.focus();
}

function hideDiscardNotice() {
  pendingDiscard = null;
  const notice = document.getElementById('discardNotice');
  if (notice) {
    // Chrome moves focus off a hidden Undo only later; drop it now, so the
    // list can take it back.
    if (notice.contains(document.activeElement)) document.activeElement.blur();
    notice.hidden = true;
  }
  updateToastSpace();
  refreshHotkeys();
  restoreListFocus();
}

// The notice (and its record) stays until the background confirms the record
// is back, so a failed Undo can be tried again instead of losing the tabs.
function undoDiscard() {
  if (!pendingDiscard || pendingDiscard.undoing) return;
  const current = pendingDiscard;
  current.undoing = true;
  // The storage.onChanged listener re-renders the list once the record is back.
  chrome.runtime.sendMessage({ action: 'restoreSnoozed', record: current.record }, (response) => {
    current.undoing = false;
    const error = chrome.runtime.lastError
      ? chrome.runtime.lastError.message
      : (!response ? 'no reply' : response.error);
    if (error) {
      showActionResult(`Couldn't undo: ${error}`, 'error');
      return;
    }
    // success, or { success: false } without an error: the record is already there.
    if (pendingDiscard === current) hideDiscardNotice();
  });
}

// Human-friendly wake time: "Today 18:00", "Tomorrow 09:00", "Sat 09:00",
// "12 Jul, 09:00". Clock is local 24h; weekday/month via Intl (default locale).
function formatWakeTime(wakeAt, now = Date.now()) {
  const wake = new Date(wakeAt);
  const nowDate = new Date(now);
  const clock = formatSnoozeClock(wakeAt);

  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const startOfWakeDay = new Date(wake.getFullYear(), wake.getMonth(), wake.getDate()).getTime();
  const dayDiff = Math.round((startOfWakeDay - startOfToday) / 86400000);

  if (dayDiff === 0) return `Today ${clock}`;
  if (dayDiff === 1) return `Tomorrow ${clock}`;
  if (dayDiff >= 2 && dayDiff <= 6) {
    const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(wake);
    return `${weekday} ${clock}`;
  }
  const month = new Intl.DateTimeFormat(undefined, { month: 'short' }).format(wake);
  return `${wake.getDate()} ${month}, ${clock}`;
}

// ============================================================
// Keyboard Shortcuts — single-key hotkeys for visible controls
// ============================================================
//
// Every actionable, VISIBLE, ENABLED button in the current popup state is
// assigned a unique single letter. A small key-badge is rendered on each
// button so the binding is discoverable, and a document-level keydown listener
// maps the pressed key to its button and clicks it. The map is recomputed
// whenever the visible state changes (Groups/Flat toggle, picker open/close,
// sleeping-list re-render, button enable/disable), so hidden panels and
// disabled buttons are never bound.
//
// The redesigned single-panel DOM exposes each control by a stable id (no more
// -groups/-individual suffixes and no mode panels), so the preference key is
// simply the element id.
//
// Sleeping-list rows never take letters. Their Wake now buttons get the
// digits 1–9 in list order, which stay stable as the rest of the popup
// changes; Discard never gets a key at all.
//
// Map keys are single characters: a letter like 'd', or a row digit like '1'.

// Preferred mnemonic letters per control, resolved greedily (first free wins).
const HOTKEY_PREFERENCES = {
  // Header Groups/Flat toggle
  modeGroups: ['g'],
  modeFlat: ['f'],
  // This window
  sortCurrentWindow: ['s'],           // Sort
  removeDuplicatesWindow: ['d'],      // Deduplicate
  flattenWindow: ['u'],               // Ungroup
  compactWindow: ['v'],               // split View
  expandWindow: ['j'],                // Expand (e and x are taken)
  huddleUpWindow: ['h'],              // Huddle up
  aiOrganize: ['o'],                  // AI Organize
  // All windows
  sortAllWindows: ['a'],              // sort All windows
  moveAllToSingleWindow: ['m'],       // Merge windows
  removeDuplicatesAllWindows: ['p'],  // dedupe Per window
  removeDuplicatesGlobally: ['b'],    // dedupe gloBally
  // Extract and copy
  extractDomain: ['e'],               // Extract domain
  extractAllDomains: ['x'],           // split domains (X)
  copyThisWindow: ['c'],              // Copy links (this window)
  copyAllWindows: ['y'],              // copY links (all windows)
  // Snooze unit buttons
  snoozeTab: ['t'],                   // Tab
  snoozeSelected: ['l'],              // seLected
  snoozeWindow: ['w'],                // Window
  snoozeGroup: ['r'],                 // gRoup
  // Sleeping preview
  expandSleeping: ['n'],              // Nap room
  // Footer
  openLinks: ['k'],                   // linKs (l is seLected)
  openOptions: ['i'],                 // settIngs
  // Undo the last Discard (Discard itself never gets a hotkey)
  discardUndo: ['z'],
  // Hibernate / wake, and its panel (modal while open)
  openHibernation: ['q'],             // Q, the last free letter
  hibernateWindow: ['1'],
  hibernateAll: ['2'],
  wakeWindow: ['3'],
  wakeAll: ['4'],
  hibernationCancel: ['c'],
  // Snooze picker (modal set while the panel is open)
  'snoozePreset-laterToday': ['l'],
  'snoozePreset-tonight': ['t'],
  'snoozePreset-tomorrow': ['m'],
  'snoozePreset-weekend': ['w'],
  'snoozePreset-nextWeek': ['n'],
  snoozeCustomConfirm: ['s'],
  snoozePickerCancel: ['c'],
};

const HOTKEY_FALLBACK_LETTERS = 'abcdefghijklmnopqrstuvwxyz';

const MAX_ROW_HOTKEYS = 9;

// The current key -> button element map for the visible state.
let activeHotkeys = new Map();

// True when the pressed target should be allowed to type (never hijack keys
// from text inputs, textareas, selects, contenteditable, or the datetime-local
// custom-time field).
function isTextInputTarget(el) {
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return false;
}

// Layout-free visibility test: walk ancestors and reject if any is hidden via
// the [hidden] attribute or inline display:none / visibility:hidden. This
// mirrors every way the popup hides controls (hidden picker/sleeping sections,
// display:none multi-window sections) and works
// identically in the browser and in jsdom (which has no layout engine).
function isHotkeyVisible(el) {
  let node = el;
  while (node && node.nodeType === 1) {
    if (node.hidden) return false;
    const style = node.style;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
    node = node.parentElement;
  }
  return true;
}

// The lookup key into HOTKEY_PREFERENCES for a given element. Every popup
// control carries a stable id; sleeping-list row buttons have no id and key
// off their data-action instead.
function hotkeyPreferenceKey(el) {
  if (el.id) return el.id;
  const action = el.getAttribute && el.getAttribute('data-action');
  if (action) return 'row:' + action;
  return '';
}

// Collect the actionable buttons for the CURRENT visible state, in priority
// (document) order. When the snooze picker is open it is modal: only its
// buttons bind.
function collectHotkeyTargets() {
  const panel = document.getElementById('snoozePickerPanel');
  const pickerOpen = panel && !panel.hidden && isHotkeyVisible(panel);

  if (pickerOpen) {
    const pickerIds = [
      'snoozePreset-laterToday', 'snoozePreset-tonight', 'snoozePreset-tomorrow',
      'snoozePreset-weekend', 'snoozePreset-nextWeek',
      'snoozeCustomConfirm', 'snoozePickerCancel',
    ];
    return pickerIds
      .map((id) => document.getElementById(id))
      .filter((el) => el && !el.disabled && isHotkeyVisible(el));
  }

  const hibernation = document.getElementById('hibernationSection');
  if (hibernation && !hibernation.hidden) {
    return [...hibernation.querySelectorAll('button')].filter((el) => !el.disabled);
  }

  // Main state: every actionable [data-action] button in document order. The
  // picker's preset/confirm/cancel buttons have no data-action, so they are
  // naturally excluded; the header toggle, action buttons, snooze units, the
  // Expand link and the sleeping-list rows come in DOM order, which also gives
  // the rows the lowest letter-assignment priority.
  // Discard is left out on purpose: a single stray key must never drop tabs.
  const targets = [];
  document.querySelectorAll('button[data-action]').forEach((b) => targets.push(b));
  return targets.filter((el) => !el.disabled && isHotkeyVisible(el) && el.getAttribute('data-action') !== 'discard');
}

function isSleepingRowWake(el) {
  return el.getAttribute('data-action') === 'wake' && !!el.closest('.snoozed-item');
}

// Build a fresh { key -> element } map for the current visible state.
function buildHotkeyMap() {
  const targets = collectHotkeyTargets();
  const map = new Map();
  const used = new Set();

  // Sleeping rows: Wake now takes 1–9 by the row's place in the list, and
  // never a letter. A row whose Wake now is disabled (its request is running,
  // or it is waking) keeps its digit, unbound, so pressing the same digit
  // again never lands on the next row's Wake now.
  const enabledWakes = new Set(targets.filter(isSleepingRowWake));
  const rowWakes = [...document.querySelectorAll('.snoozed-item button[data-action="wake"]')]
    .filter((el) => isHotkeyVisible(el));
  rowWakes.slice(0, MAX_ROW_HOTKEYS).forEach((el, n) => {
    if (enabledWakes.has(el)) map.set(String(n + 1), el);
  });

  for (const el of targets.filter((t) => !isSleepingRowWake(t))) {
    let chosen = null;
    const prefs = HOTKEY_PREFERENCES[hotkeyPreferenceKey(el)] || [];
    for (const c of prefs) {
      if (!used.has(c)) { chosen = c; break; }
    }
    if (!chosen) {
      // Fall back to the first free letter in the button's own label...
      const label = (el.textContent || '').toLowerCase();
      for (const c of label) {
        if (c >= 'a' && c <= 'z' && !used.has(c)) { chosen = c; break; }
      }
    }
    if (!chosen) {
      // ...then to any remaining letter of the alphabet.
      for (const c of HOTKEY_FALLBACK_LETTERS) {
        if (!used.has(c)) { chosen = c; break; }
      }
    }
    if (chosen) {
      used.add(chosen);
      map.set(chosen, el);
    }
  }
  return map;
}

// Draw a small key-badge on each mapped button, and expose the same binding to
// assistive tech (the badge itself is aria-hidden).
function renderHotkeyHints(map) {
  for (const [key, el] of map) {
    const badge = document.createElement('span');
    badge.className = 'hotkey-hint';
    badge.textContent = key.toUpperCase();
    badge.setAttribute('aria-hidden', 'true');
    el.appendChild(badge);
    el.setAttribute('aria-keyshortcuts', key.toUpperCase());
  }
}

// Recompute the active hotkey map and redraw the hints. Idempotent: existing
// badges are cleared first so button labels stay clean for letter fallback.
function refreshHotkeys() {
  if (typeof document === 'undefined' || !document.querySelectorAll) return;
  document.querySelectorAll('.hotkey-hint').forEach((s) => s.remove());
  document.querySelectorAll('[aria-keyshortcuts]').forEach((el) => el.removeAttribute('aria-keyshortcuts'));
  activeHotkeys = buildHotkeyMap();
  renderHotkeyHints(activeHotkeys);
}

// Document-level key handler: click the button bound to the pressed key.
function handleHotkeyKeydown(event) {
  if (event.defaultPrevented) return;
  // Leave shortcuts with modifiers to Chrome / the OS / the global command.
  if (event.ctrlKey || event.metaKey || event.altKey) return;

  const panel = document.getElementById('snoozePickerPanel');
  const pickerOpen = panel && !panel.hidden && isHotkeyVisible(panel);

  // Escape closes the picker if it is open (even from within the time field).
  if (event.key === 'Escape') {
    if (document.body.classList.contains('hibernating')) {
      event.preventDefault();
      closeHibernation();
      return;
    }
    if (pickerOpen) {
      event.preventDefault();
      closeSnoozePicker({ restoreFocus: true });
    }
    return;
  }

  // Never hijack keys while the user is typing.
  if (isTextInputTarget(event.target)) return;

  // A held key auto-repeats; one press is one action.
  if (event.repeat) return;

  const key = event.key && event.key.length === 1 ? event.key.toLowerCase() : '';
  if (!key) return;

  const el = activeHotkeys.get(key);
  if (el) {
    event.preventDefault();
    el.click();
  }
}

// Show the browser shortcuts that start Open links as tabs and open this
// popup ("⌥⇧L for links · ⌥⇧U to open"), read from chrome.commands so they
// reflect any rebinding at chrome://extensions/shortcuts. Chrome leaves a
// command unbound when another extension already has its keys, and then the
// footer says where to set one.
function showOpenShortcut() {
  const el = document.getElementById('openShortcut');
  if (!el || !chrome.commands || !chrome.commands.getAll) return;
  chrome.commands.getAll((commands) => {
    const shortcut = (name) => ((commands || []).find((c) => c.name === name) || {}).shortcut || '';
    openLinksShortcut = shortcut('open-links');
    renderOpenLinksButton();
    const links = document.getElementById('openLinksShortcut');
    links.textContent = openLinksShortcut ? `${openLinksShortcut} for links` : OPEN_LINKS_NO_SHORTCUT;
    links.title = links.textContent;
    links.hidden = false;
    const open = shortcut('_execute_action');
    const popup = document.getElementById('openPopupShortcut');
    popup.textContent = open ? `${open} to open` : '';
    popup.hidden = !open;
    el.hidden = false;
  });
}

// ============================================================
// Open links as tabs
// ============================================================
// Starts the link clumper in the tab the popup was opened over, then closes
// the popup so the page's "drag over links" hint can be seen. Opening the
// popup is the gesture that lets Huddle into that tab (activeTab). On a page
// Chrome keeps from extensions the button says so instead, and stays
// focusable so the reason can be read.

const OPEN_LINKS_RESTRICTED = 'Chrome doesn\'t let extensions run on this page';
const OPEN_LINKS_NO_SHORTCUT = 'Set a shortcut at chrome://extensions/shortcuts';

// The tab the popup was opened over, and why links can't be opened there
// ('' when they can).
let openLinksTab = null;
let openLinksBlocked = '';
// The open-links shortcut as Chrome reports it ('' when unbound).
let openLinksShortcut = '';

// Why Chrome won't let Huddle into a page at `url`, or '' when it will. The
// worker has the last word (a PDF, a page without links).
function openLinksBlockedReason(url, fileAccess) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return OPEN_LINKS_RESTRICTED;
  }
  if (u.protocol === 'file:') return fileAccess ? '' : OPEN_LINKS_RESTRICTED;
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return OPEN_LINKS_RESTRICTED;
  const webStore = u.hostname === 'chromewebstore.google.com'
    || (u.hostname === 'chrome.google.com' && u.pathname.startsWith('/webstore'));
  return webStore ? OPEN_LINKS_RESTRICTED : '';
}

function setOpenLinksBlocked(reason) {
  openLinksBlocked = reason;
  renderOpenLinksButton();
}

// The tooltip gives the reason on a page Huddle can't open links in, and the
// shortcut (or where to set one) otherwise.
function renderOpenLinksButton() {
  const button = document.getElementById('openLinks');
  if (!button) return;
  if (openLinksBlocked) {
    button.setAttribute('aria-disabled', 'true');
    button.setAttribute('aria-description', openLinksBlocked);
    button.title = openLinksBlocked;
  } else {
    button.removeAttribute('aria-disabled');
    button.removeAttribute('aria-description');
    button.title = openLinksShortcut ? `Open links on this page as tabs (${openLinksShortcut})` : OPEN_LINKS_NO_SHORTCUT;
  }
}

async function initOpenLinks() {
  const button = document.getElementById('openLinks');
  if (!button) return;
  button.addEventListener('click', openLinksAsTabs);
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const fileAccess = await chrome.extension.isAllowedFileSchemeAccess();
    openLinksTab = tab || null;
    setOpenLinksBlocked(tab ? openLinksBlockedReason(tab.url, fileAccess) : OPEN_LINKS_RESTRICTED);
  } catch (error) {
    log('Could not read the current tab for Open links as tabs:', error.message);
    setOpenLinksBlocked(OPEN_LINKS_RESTRICTED);
  }
}

function openLinksAsTabs() {
  if (openLinksBlocked) {
    showActionResult(openLinksBlocked);
    return;
  }
  if (!openLinksTab || pendingActions.has('openLinksAsTabs')) return;
  pendingActions.add('openLinksAsTabs');
  const button = document.getElementById('openLinks');
  if (button) button.setAttribute('aria-busy', 'true');
  chrome.runtime.sendMessage({ action: 'openLinksAsTabs', tabId: openLinksTab.id }, (response) => {
    pendingActions.delete('openLinksAsTabs');
    if (button) button.removeAttribute('aria-busy');
    if (chrome.runtime.lastError) {
      showActionResult(`Couldn't open links as tabs: ${chrome.runtime.lastError.message}`, 'error');
    } else if (response && response.success) {
      window.close();
    } else {
      showActionResult((response && (response.reason || response.error)) || 'Couldn\'t open links as tabs');
    }
  });
}

// Register the listener and compute the initial map.
function initKeyboardShortcuts() {
  if (typeof document === 'undefined' || !document.addEventListener) return;
  document.addEventListener('keydown', handleHotkeyKeydown);
  refreshHotkeys();
}

// Update status bar with tab/window/group counts. currentWindow is the popup's
// own window (populated), taken from the same snapshot as windows/allGroups.
function updateStatusBar(currentWindow, windows, allGroups) {
  // This window
  if (currentWindow) {
    const thisWindowTabs = currentWindow.tabs.length;
    const thisWindowGroups = allGroups.filter(g => g.windowId === currentWindow.id).length;
    const thisParts = [thisWindowTabs + (thisWindowTabs === 1 ? ' tab' : ' tabs')];
    if (thisWindowGroups > 0) {
      thisParts.push(thisWindowGroups + (thisWindowGroups === 1 ? ' group' : ' groups'));
    }
    const thisEl = document.getElementById('statusThisWindow');
    if (thisEl) thisEl.textContent = thisParts.join(' · ');
  }

  // All windows
  const totalTabs = windows.reduce((sum, w) => sum + w.tabs.length, 0);
  const totalWindows = windows.length;
  const totalGroups = allGroups.length;
  const allParts = [
    totalTabs + (totalTabs === 1 ? ' tab' : ' tabs'),
    totalWindows + (totalWindows === 1 ? ' window' : ' windows')
  ];
  if (totalGroups > 0) {
    allParts.push(totalGroups + (totalGroups === 1 ? ' group' : ' groups'));
  }
  const allEl = document.getElementById('statusAllWindows');
  if (allEl) allEl.textContent = allParts.join(' · ');
}
