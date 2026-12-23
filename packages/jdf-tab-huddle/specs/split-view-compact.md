# Split View: Compact and Expand

## Summary

Add two "This window" actions built on Chrome's Split View write API:

- **Compact** pairs neighbouring tabs into Split Views, halving the number of tab-strip entries without moving or closing anything.
- **Expand** separates every Split View in the window.

Both appear only where the browser provides `chrome.tabs.createSplit` and `chrome.tabs.unsplit` (Chrome 155+).

Tracked in [#46](https://github.com/joaodinissf/jdf-suite/issues/46). Re-pairing splits that sort or dedup dissolve is a separate follow-up.

## Motivation

A window with many tabs becomes a strip of unreadable slivers. A Split View shows two pages under one tab-strip entry, so pairing neighbours is a lossless way to compact a window, and Expand undoes it. Until Chrome 155 extensions could only read `splitViewId`, so Huddle could preserve splits but never create them.

Platform references:
- API: `tabs.create({ splitWithTabId })`, `tabs.createSplit(tabIds)`, `tabs.unsplit(splitViewId)`, proposed in [w3c/webextensions#1019](https://github.com/w3c/webextensions/pull/1019).
- Implementation: [Chromium 456257896](https://issues.chromium.org/issues/456257896).
- Announcement: [Chrome for Developers](https://developer.chrome.com/blog/split-view-api-extensions).

## Behavior

### Popup UI

A `grid3` row, `#splitViewRow`, is the second row of the popup's Arrange section. It is `hidden` in the markup; `updateSplitViewButtons()` reveals it from the popup's browser snapshot when both API methods exist.

| Button ID | Label | Hotkey | Disabled when |
|---|---|---|---|
| `compactWindow` | Compact | V | fewer than two unpinned tabs in the window are outside a split |
| `expandWindow` | Expand | J | no tab in the window is in a split |

Both actions are mode-independent: they ignore the Groups/Flat toggle.

### Compact

`planCompactPairs(tabs)` works in tab-strip order and never moves a tab. Pinned tabs are left out: they are never paired, with each other or with anything else, so Compact and Huddle up leave the pinned part of the strip as it is. Chrome only splits two adjacent tabs with matching `pinned`, `groupId` and `windowId`, neither already in a split. So the rest of the strip is cut into runs:

- a new run starts at every change of group;
- a tab already in a split ends the current run and is left alone;
- within a run, tabs pair as (0,1), (2,3), …, and an odd tab at the end stays unpaired.

`handleCompactWindow` sends one `createSplit` call per pair, in order. A rejected pair, for example a tab closed meanwhile, is counted and the rest continue. The response is `{ success, paired, failed }`.

### Expand

`handleExpandWindow` collects the distinct `splitViewId`s in the popup's window (`message.windowId`) and separates each one. That includes splits the user made, not only Huddle's.

Windows Chrome reopens keep their old split ids, so splits in different windows can share one, and `unsplit(id)` acts only on the first window that has it. Where another window has the same id, `separateSplit` pins and unpins the right half instead, which separates that window's pair only, then puts the half back in its group and place. Either way it reads the tabs again, and a split that is still there counts as failed. Huddle up separates splits the same way.

The response is `{ success, unsplit, failed }`.

### Older browsers

`splitWriteSupported()` checks that both methods exist; there is no version check. Without them the row stays hidden, and a stray `compactWindow` / `expandWindow` message answers `{ success: false, error: 'unsupported' }` without touching tabs.

## Testing

- **Unit** (`tests/split-view.test.js`, `tests/popup.test.js`, `tests/keyboard.test.js`):
  - pairing rules: runs, odd leftovers, pinned tabs left out, group boundaries, existing splits, index order;
  - per-pair calls and error tolerance;
  - the unsupported path;
  - row visibility and disabled states;
  - V/J hotkeys bound only while the row is visible.
- **E2E** (`e2e/tests/split-view-compact.spec.js`): Compact then Expand on a real window. The spec skips when the browser lacks the API, which includes Playwright's bundled Chromium until it reaches 155. Run it with `PW_EXECUTABLE` pointing at a Chrome for Testing 155+ build.
