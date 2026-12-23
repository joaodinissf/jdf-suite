# Huddle Test Suite

## Overview

- **Unit Tests**: 1127 tests across 23 Vitest files (mocked Chrome APIs)
- **E2E Tests**: 170 tests across 23 Playwright spec files (real Chromium browser)
- **Total**: 1297 tests

## Unit Tests (Vitest)

`tests/setup.js` mocks the Chrome APIs, loads the worker and the pages' scripts, and exposes their functions. Its `dispatch(message, sender)` sends a message through the worker's real `chrome.runtime.onMessage` listener and resolves with the reply; `tests/senders.js` holds the sender Chrome gives each caller (the popup, the popup open in a tab, the nap room, Settings, the split dialog, the organize page, the Open links as tabs content script (`content-clumper.js`), and the worker as a page sees it).

| Suite | Tests | Coverage |
|---|---|---|
| routing.test.js | 163 | Every worker action routed from its real caller; the table checked against the dispatcher's if/else chain and each page's scripts; which tabs each Deduplicate closes |
| background.test.js | 61 | Worker logic: sort (Groups mode's exact moves), dedupe (a loading tab by its pendingUrl), merge into the active tab's window, split domains, results |
| snooze.test.js | 96 | Snoozing and waking: records, custom times, window groups, alarms, failed reads, a wake cut short and done again by a new worker, the window a wake opens in; clicking a wake notification focuses its window and tab, and any other notification is only cleared |
| hibernation.test.js | 27 | Hibernate / wake: which tabs each covers, tabs that change meanwhile, the question before a big wake, the popup's panel |
| snooze-ui.test.js | 45 | Snooze controls in the popup and the nap room, including the waking state and failed reads; keyboard focus after Wake, Discard, Undo and a re-render (popup and nap room), Undo with no time limit, the picker's focus and inert header |
| nap-room.test.js | 27 | The nap room page: overdue tabs counted and dated, group rows, Wake now's name, the main landmark |
| popup.test.js | 83 | Popup UI and message passing |
| popup-feedback.test.js | 24 | Popup result and error messages; a running action's button is `aria-busy`; keyboard focus scrolls clear of a toast |
| keyboard.test.js | 29 | Popup hotkeys, including K for Open links as tabs and I for Settings |
| split-view.test.js | 72 | Split view compact, expand, Huddle up (the steps' order; the planned version against the steps on 300 random windows per mode with a fake tab strip, never falling back; a huddled window untouched; one new tab, one move; the fallback; the fewest moves) and repair; windows whose Split Views share an id; sort order (a loading tab by its pendingUrl) |
| confirmation-dialog.test.js | 28 | Split domains dialog |
| content-clumper.test.js | 46 | The Open links as tabs content script: armed on start with Huddle's own crosshair (system crosshair as fallback) and no text selection; one plain drag opens and ends it, a click or a drag under 4 px cancels, Escape cancels, the click after a drag is swallowed once; a drag in flight ends on blur and hidden tabs; only trusted events; the confirm and the 25 cap; an orphaned copy after an update; the worker's top-frame, http(s) and 25-link checks |
| open-links.test.js | 40 | Open links as tabs: the shipped manifest (activeTab and scripting, no content script, no host permission at all, OpenRouter's included, no `windows`, the open-links command and its ChromeOS key); the shortcut starts it in its own tab, and on a page Chrome won't script (each of Chrome's refusals) or a PDF the toolbar badge gives the reason, then clears, each tab on its own timer; starting it again re-arms the copy already there; the clumper loads into the very document checked, and a page that changed in between says to start again; the popup's footer action (K) sends its tab and closes, is `aria-disabled` with the reason over restricted pages, and shows the bound shortcuts; the page hint (shadow root, polite status, no clicks or focus, Esc, 3 s, Escape, no motion under reduced motion) |
| options.test.js | 6 | Settings page: status lines fade or stay; Open links as tabs comes last, has no controls, and its help line names the bound shortcut |
| options-ai.test.js | 30 | Settings: the AI section; the model catalog loads only with a key on file or once the list is used (the recommended models show until then); the "Don't use providers that train on my prompts" checkbox; Enter in the model picker saves; while the key is checked, Save keeps focus and says so; errors describe their fields |
| ai-config.test.js | 46 | Key checks, key form and model picker shared by Settings and the organize page; a key check that never answers gives up after 15 s; a confirmed unlisted default is kept |
| ai-models.test.js | 49 | Key expiry, model catalog helpers (a catalog cut off by the timeout reads as no answer), JSON schema |
| ai-service.test.js | 41 | Key encoding and expiry, query stripping (`data:` keeps its type, `blob:` its origin, `file:` its file name), the prompt (titles capped at 200, addresses at 300, a `data:`, `blob:` or `file:` tab's title sent as its cleaned address), reading the model's answer (null answers and groups) |
| openrouter-requests.test.js | 51 | What is asked of OpenRouter, model by model (Claude Haiku 5.5, the default, gets the strict schema, the cap and no temperature) (the output cap as `max_tokens` or `max_completion_tokens`, and its size, and `data_collection: deny` unless Settings turned it off), and its refusals (one for the data policy names the setting and the account's OpenRouter privacy settings); a key save keeps a confirmed unlisted default, and a default saved as Haiku 4.5 is kept through a run, a key save and a model save |
| ai-runtime.test.js | 34 | The OpenRouter client: error statuses (mid-stream ones keep their kind), streaming and its edge cases, the idle timer (keep-alives count), JSON fallback |
| ai-handlers.test.js | 46 | Worker AI handlers: runs, Apply, window scoping, pinned tabs; a content script's port is closed |
| store-listing.test.js | 7 | The manifest's description says Huddle organizes your browser tabs, names its parts (Open links as tabs among them) and fits Chrome's 132 characters; the 16, 48 and 128 px icons exist at those sizes and the manifest and toolbar use them; `store/`, pasted into the store's dashboard, keeps in step with the manifest: the summary is its description, every permission (and no other) has a justification and there are no host permissions, one privacy policy URL, and the screenshots (1 to 5, 1280 × 800) and small promo tile (440 × 280) are PNGs without alpha that `store/listing.md` names |
| ai-proposal.test.js | 76 | The organize page; the line under Organize saying what it sends; tab icons from Chrome's favicon cache |

```bash
pnpm test                # Run all unit tests
pnpm run test:watch      # Run tests in watch mode
pnpm run test:coverage   # Run tests with coverage report
```

## E2E Tests (Playwright)

Real browser tests that load the extension into Chromium and verify end-to-end behavior.

| Spec File | Tests | Feature |
|---|---|---|
| sort-current-window.spec.js | 8 | Sort within single window (groups, individual, pinned, special URLs) |
| sort-all-windows.spec.js | 4 | Sort across all windows (multi-window, group preservation) |
| extract-domain.spec.js | 7 | Extract single domain to new window (cross-window, pinned immunity) |
| extract-all-domains.spec.js | 8 | One window per domain + misc window (confirmation dialog) |
| remove-duplicates-window.spec.js | 9 | Dedup within window (same/cross-group, pinned, both modes) |
| remove-duplicates-all-windows.spec.js | 4 | Dedup each window independently |
| remove-duplicates-globally.spec.js | 7 | Cross-window dedup (group-aware; a window left empty closes) |
| move-all-to-single-window.spec.js | 7 | Consolidate tabs (pinned immunity, group recreation; Flat leaves no groups and sorts) |
| window-kinds.spec.js | 23 | Dedup keeps the copy in view, with what was typed in it; Merge, Split, Extract and Dedupe across leave pop-up and app windows alone; with Huddle allowed in Incognito, Merge, Split and Extract keep to regular or incognito tabs, whichever window they start from |
| copy-all-tabs.spec.js | 8 | Clipboard copy, window vs all-windows scope; Flat has no blank lines |
| flatten-window.spec.js | 3 | Ungrouping, pinned immunity |
| split-view-compact.spec.js | 3 | Compact then Expand; Huddle up (skips below Chrome 155) |
| huddle-up.spec.js | 3 | Huddle up's planned version against the steps on random windows in real Chrome, Groups and Flat; a huddled window untouched, three new tabs three moves (skips below Chrome 155) |
| split-view-repair.spec.js | 5 | Splits survive sort, merge and extract (skips below Chrome 155) |
| hibernation.spec.js | 2 | Hibernating and waking real tabs, and the question above 10 tabs |
| popup-ui.spec.js | 10 | Mode switching, preference persistence, buttons disabled with one window, even buttons, height under 600px, no text below the compact 10.5px step but the key badges |
| keyboard.spec.js | 4 | Popup hotkeys |
| open-links.spec.js | 8 | On the shipped manifest, started through Huddle's toolbar button (DevTools `Extensions.triggerAction`, with `--enable-unsafe-extension-debugging`): nothing opens until it is started; the hint; one plain drag opens 5 at once and ends it, so the next drag opens nothing; starting again re-arms it; over 25 links asks (answered through `page.on('dialog')`) and opens the first 25; Escape cancels; a reload ends it; a page's own events open nothing; `chrome://` is refused; no site access and no `windows` permission |
| confirmation-dialog.spec.js | 5 | Window count display, confirm/cancel flow |
| snooze.spec.js | 13 | Snooze and wake; the Group button follows the active tab |
| ai-flow.spec.js | 26 | Organize with AI against a fake OpenRouter that answers CORS like the real one; with no host permission granted, Save key in Settings, the model catalog and a run all work, and an answer that fails the CORS check shows the connection message in Settings and on the organize page (the line under Organize, `data_collection: deny` sent); Claude Haiku 5.5 as the default, and a default saved as Haiku 4.5 kept in the organize page and Settings; Settings with no key contacts OpenRouter only once the model list is used; two-window cases for what is sent and what Apply moves; a tab pinned before Apply stays pinned; Escape and Cmd/Ctrl+Enter in the proposal's fields |
| trust-boundary.spec.js | 2 | The content script in a page where Open links as tabs was started: no `storage.local` (the key) and no `storage.sync`, only `clumpOpenUrls` accepted, no organize port |
| settings.spec.js | 1 | At 320 px the delete question keeps Delete and Keep side by side |

```bash
pnpm test:e2e            # Run E2E tests (requires Chromium)
```

### E2E Infrastructure

- **Fixture** (`e2e/fixtures/extension.js`): Launches Chromium with extension loaded via `--load-extension`
- **Helpers**: Tab/window management, popup interaction, polling assertions
- **Constants**: IANA-reserved domains (example.com/org/net) to avoid URL redirects
- **Fake OpenRouter** (`e2e/helpers/fake-openrouter.js`): `context.route` answers openrouter.ai. Huddle has no host permission for it, so Chrome applies CORS to the fake's answers as to the real API's; the fake allows any origin, as OpenRouter does. Playwright answers the preflights itself and adds an allow-origin header to a fulfilled answer that has none, so `cors: false` sends one naming another origin, which Chrome refuses like an answer with none
- **Open links as tabs** needs a real user gesture for `activeTab`. `e2e/helpers/open-links.js` makes one with the DevTools protocol: `Extensions.triggerAction` clicks Huddle's toolbar button over a tab (Chrome started with `--enable-unsafe-extension-debugging`), and the worker's `armClumper` then starts it there, as the shortcut and the popup do. So these specs run on the shipped manifest, with no test build. The shortcut itself and the popup opened over a web page can't be pressed from Playwright; the unit tests cover their wiring

## CI Integration

The workflow is [`.github/workflows/jdf-tab-huddle-ci.yml`](../../../.github/workflows/jdf-tab-huddle-ci.yml) at the monorepo root. It runs on every pull request to `main`, and every push to `main`, that touches `packages/jdf-tab-huddle/**` or the workflow itself, on Ubuntu, with `packages/jdf-tab-huddle` as its working directory:

| Job | What it runs |
|---|---|
| Lint + unit tests + manifest validate | `pnpm run lint`, `pnpm test` (Vitest), `pnpm run validate` |
| E2E (Playwright, headless extension) | After the first job passes: `pnpm run test:e2e` in headless Playwright Chromium (cached by Playwright version); the test results are uploaded as an artifact on failure |

The release workflow runs lint and the unit tests again on the tagged tree before it packages anything ([CI-CD.md](CI-CD.md)).

## Commands

```bash
pnpm test                # Unit tests
pnpm test:e2e            # E2E tests
pnpm run test:coverage   # Unit tests with coverage
pnpm run lint            # ESLint
```
