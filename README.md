<img src="extension/icons/128.png" width="72" alt="">

# Tab Broom

A Brave and Chrome extension that closes the tabs you stopped using, and saves them so you can open them again.

**Website:** https://jaziljafar.github.io/tab-broom/

![The dashboard listing old tabs, ready to close and save](store/screenshot-1-review.png)

## Features

**Clean**
- See your unused tabs, oldest first, and close them together
- Close old tabs automatically after a time you choose (off by default)
- Set the most tabs you want open
- Remove duplicate tabs

**Keep what matters**
- Never auto-closes the tab you're on; skips pinned tabs and tabs playing sound by default
- Rules for each site: never close it, or close it sooner. Gmail and Google Calendar are protected from the start
- Search and reopen saved tabs, or undo the last clean
- Optional: keep tabs with text you typed into a form

**Organize**
- Group tabs by site or topic, or sort them
- Snooze a tab until later
- Save a window as a session
- Put idle tabs to sleep to free memory
- Export a backup, or import a list from OneTab

<img src="store/screenshot-2-popup.png" width="640" alt="The toolbar popup">

## Install

1. Download this repository (**Code > Download ZIP**) and unzip it into a folder you will keep.
2. Open `brave://extensions` or `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.

Needs Chrome 121 or later, or a Brave version based on it.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| `Alt+Shift+B` | Open the popup |
| `Alt+Shift+O` | Open the dashboard |
| `Alt+Shift+S` | Save and close this tab |
| `Alt+Shift+Z` | Undo the last clean |

Change them at `brave://extensions/shortcuts`.

## Privacy

No account, server, ads or tracking. Tabs and settings stay in your browser, and private windows are ignored. Removing the extension deletes your saved list, so export a backup first. See the [privacy policy](https://jaziljafar.github.io/tab-broom/store/privacy-policy.html).

## Good to know

- Closing a tab can lose text you haven't submitted. Turn on **Tabs with text I typed** in Settings to guard against this. It needs access to websites and can't detect every web editor.
- Topics come from a built-in list of sites in `extension/core.js`.

## Development

Plain JavaScript with no build step. Edit a file, then click reload on the extensions page.

| Path | What it does |
|---|---|
| `extension/core.js` | Rules for what counts as old, protected or duplicate |
| `extension/background.js` | Closing, saving, restoring and scheduled checks |
| `extension/popup.*`, `extension/dashboard.*` | The two screens |
| `tests/` | Logic tests and browser tests |
| `store/` | Chrome Web Store text and images |

Run the logic tests:

```bash
node --test tests/core.test.mjs
```

Run the browser tests:

```bash
npm install --no-save playwright && npx playwright install chromium
node tests/e2e.cjs
node tests/popup.cjs
```

Build the zip for the Chrome Web Store:

```bash
cd extension && zip -r ../store/tab-broom-store.zip .
```
