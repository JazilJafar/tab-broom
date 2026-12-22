# Chrome Web Store: what to paste where

## Store listing tab
**Name** (comes from the zip): Tab Broom
**Category:** Workflow & Planning
**Language:** English

**Description**

Too many tabs and no time to tidy them? Tab Broom finds the tabs you stopped using, closes them, and saves them in a list you can search and reopen from.

You stay in control. Automatic cleaning is off until you turn it on, and you can undo the last clean.

CLEAN
• See which tabs you haven't used, oldest first, and close them together
• Or close them automatically after 6 hours, 3 days, a month: you choose
• Set the most tabs you want open
• Remove duplicate tabs

KEEP WHAT MATTERS
• Never auto-closes the tab you're on, and by default skips pinned tabs and tabs playing sound
• Set rules for each site: never close it, or close it sooner
• Optional: keep tabs with text you typed into a form
• Days when your browser is closed don't have to count

ORGANIZE
• Group tabs by site or topic, or sort them
• Snooze a tab and it opens again when you need it
• Save a window as a session and reopen it later
• Put idle tabs to sleep to free memory
• Search open and saved tabs from the toolbar

PRIVATE
• No account, no ads, no tracking
• Your tabs and settings stay in your browser
• Export a backup any time, or import a list from OneTab

**Images:** `store-icon-128.png` as the store icon, the five `screenshot-*.png` files (1280x800), and `promo-440x280.png` as the small promo tile.

## Privacy tab
**Single purpose**
Tab Broom manages open browser tabs: it finds unused and duplicate tabs, closes or organizes them, and lets the user reopen them.

**Permission reasons**
| Permission | Reason to paste |
|---|---|
| tabs | Reads the title, address and last-used time of open tabs to list unused and duplicate tabs, save them before closing, and reopen them. |
| tabGroups | Names and colors the tab groups created when the user chooses Group by site or Group by topic. |
| storage | Stores saved tabs, sessions and settings on the user's device. |
| unlimitedStorage | Lets the saved-tab list grow past the default storage limit, so saved tabs are not lost. |
| alarms | Runs the regular check for unused tabs and reopens snoozed tabs at the chosen time. |
| notifications | Tells the user when tabs were cleaned automatically, with an Undo button, and when snoozed tabs reopen. |
| contextMenus | Adds right-click actions: save and close this tab, snooze it, never close this site. |
| favicon | Shows each site's icon beside its tab in the lists. |
| scripting | Used only if the user turns on "Tabs with text I typed". Checks for unfinished form text just before a tab is closed or put to sleep. The text is never stored or sent. |
| Host permissions (optional) | Not granted at install. Requested only when the user turns on "Tabs with text I typed", because the check above must work on any site the user has open. |

**Remote code:** No, I am not using remote code.

**Data usage:** Tick **Web history** (page addresses, titles and last-used times are saved on the device). If you're unsure about another box, read its description in the form; the form check reads whether text was typed but keeps nothing. Then tick the three certifications. They are your statements, so read them first; the code sends no data anywhere.

**Privacy policy URL:** https://claude.ai/artifact/LMSu9oCUJsf99TVSVwBafC (share it publicly first)

## Test instructions tab
No login needed. After install the dashboard opens. Go to Open tabs, choose "All tabs", tick a tab and click "Close and save". It appears under Saved. New tabs only count as old after the time set in Settings (6 hours at the shortest).

## Steps
1. Sign in at https://chrome.google.com/webstore/devconsole and register as a developer (one-time fee). Google also asks for a contact email and may ask whether you are a trader.
2. Open https://claude.ai/artifact/LMSu9oCUJsf99TVSVwBafC and share it so anyone with the link can view it.
3. Click **New item** and upload `tab-broom-store.zip`.
4. Paste the text above, add the images, and submit for review.

For an update, raise `version` in `manifest.json` and upload a new zip.
