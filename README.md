# Shelf for Linkwarden 2.3.0

Shelf 2.3.0 completes the strict TypeScript migration of the board, popup and settings. It improves open-tab icons and handles replacement tabs without losing their current browser IDs. Existing connections, cached libraries, queued edits and automatic updates keep their formats.

Shelf prefers inline tab icons and the browser’s local favicon cache. If needed while online, the browser may request the HTTPS icon supplied by a tab from the site or its CDN without a referrer. Shelf never sends unsaved tabs to Linkwarden for icon lookup. Missing images use the packaged Linkwarden mark.

## Canvas

Use **Overview** to browse expandable collections. The left sidebar opens individual collections and provides Starred, Recent, Duplicates and Tags. Select **Recent** for the latest 30 bookmarks. Older caches without creation dates use descending bookmark IDs as an approximation. The list uses saved bookmarks, without recording browsing history.

Choose **Add bookmark** to enter a web address, optional title and tags. Pick an existing collection or create one. Drag open tabs and bookmarks onto a collection in either the sidebar or the main area. **Save all tabs** creates a new collection for the selected window. Offline changes sync automatically when the server is available.

Use the pane dividers to resize the workspace. Narrow windows switch between Library, Bookmarks and Open tabs. Click your profile to open connection settings inside Shelf. When the sidebar is hidden, use the profile button in the header. Canvas uses local Inter font files and Phosphor icons, with license notices included in the package.

Drag a tab within **Open tabs** to change its position in the selected browser window. With a tab checkbox focused, use **Alt + ↑ / ↓**. Pinned tabs stay in the pinned section. When several tabs share a URL, Shelf shows one row and moves the first matching tab. Dropping tabs on a collection still saves them.

Hover over a bookmark or focus it with the keyboard for Edit, Move, View tags (when tagged) and Select. Touch devices show the actions below the card. Right-click still opens the context menu.

Shelf requests the display name and avatar from your configured Linkwarden instance. It caches these locally with your connection for offline use, checks for changes after 15 minutes when opening Shelf, and clears them on disconnect. If the server has no photo, Shelf shows initials.

## Development

Use Node 26. Run `npm ci --ignore-scripts` once and `npm run check` to check types, build both targets and run the unit tests. The standalone build still runs with `node build.js` without installing packages. Run it before browser fixtures and after editing TypeScript.

- The connection worker lives in `typed/worker.ts`. Browser requests and replies are defined in `typed/messaging.ts`. Use `typed/contracts.ts` for shared bookmark and collection operations. Offline storage and replay live in `typed/offline.ts`, `typed/sync.ts` and `typed/journal.ts`.
- Edit `typed/` for URL validation, pagination, session requests, ordering, workspace data, cached reads and scoped search. Shared definitions are in `typed/models.d.ts`. Use erasable types and import runtime modules with .js extensions.
- Edit `typed/app.ts` for the board and popup, `typed/options.ts` for settings, and `typed/tabs.ts` and `typed/live.ts` for the open-tab panel. Shared view types and DOM control definitions are in `typed/view.d.ts` and `typed/controls.d.ts`.
- The build strips types with Node and generates `src/lib/` for local fixtures. Never edit generated files. The release source contains TypeScript, while the extensions ship JavaScript. No TypeScript compiler runs in the browser.

## Sign in with Linkwarden

Open Shelf settings and enter the trusted instance root, including any path prefix. Choose **Username & password** or **Access token**. Email login requires server email support. Enter the verification code when prompted. Keep using a token if password login is disabled or your account uses single sign-on.

Shelf uses [Linkwarden’s session endpoint](https://github.com/linkwarden/linkwarden/blob/v2.18.0/apps/web/pages/api/v1/session/index.ts). The extension sends your password and any verification code only to that instance. It stores the resulting session token using the same storage rules as manual access tokens. Existing token connections continue to work.

**Sign out** requests revocation of the Shelf device session and clears local data. Closing a session-only browser removes the local credential but may leave a long-lived server session. Sign out before closing, or remove the session in Linkwarden if Shelf cannot confirm revocation. **Disconnect** leaves manually supplied tokens valid. Sync pending edits before changing accounts or signing out.


Shelf replaces the new tab page with a searchable Linkwarden board. Save open tabs, organize collections, and work offline. Pending changes sync when the server becomes reachable.

## Install

Download the appropriate file from the [latest release](https://github.com/SathishKies/shelf-linkwarden-releases/releases/latest).

- **Firefox 140+ and compatible Zen builds** — Install the Mozilla-signed XPI. Upgrade from 1.10.0 once in the same profile. Keep automatic add-on updates enabled. The browser reads updates.json itself.
- **Helium** — Where supported, install the signed CRX for GitHub updates. Keep the same browser profile and extension ID.
- **Chrome 120+ and other compatible Chromium builds** — Extract the Chrome-Helium ZIP to a permanent directory. Open the extensions page, enable Developer mode and choose Load unpacked. Select the directory containing manifest.json. To update, replace the files in that directory and reload Shelf.

Open Shelf settings and connect your Linkwarden server. Keep your token private. Cached bookmarks and queued edits are local browser data. Let pending edits sync before removing the extension or clearing its storage.

## Release automation

The unpacked builds are in dist/chrome and dist/firefox. See [Release automation](FIREFOX-RELEASES.md) for publishing and recovery. Icon credits and licenses are in src/icons.
