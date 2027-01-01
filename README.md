# Shelf for Linkwarden

Shelf replaces the new tab page with a searchable Linkwarden board. Save open tabs, organize collections, and work offline. Pending changes sync when the server becomes reachable.

## Install

Download the appropriate file from the [latest release](https://github.com/SathishKies/shelf-linkwarden-releases/releases/latest).

- **Firefox 140+ and compatible Zen builds** — Install the Mozilla-signed XPI. Upgrade from 1.10.0 once in the same profile. Keep automatic add-on updates enabled. The browser reads updates.json itself.
- **Chrome 120+ and compatible Helium builds** — Extract the Chrome-Helium ZIP to a permanent directory. Open the extensions page, enable Developer mode and choose Load unpacked. Select the directory containing manifest.json. To update, replace the files in that directory and reload Shelf.

Open Shelf settings and connect your Linkwarden server. Keep your token private. Cached bookmarks and queued edits are local browser data. Let pending edits sync before removing the extension or clearing its storage.

## Development

Use Node 26. Run `node build.js` and then `node --test`. The unpacked builds are in dist/chrome and dist/firefox. See [Release automation](FIREFOX-RELEASES.md) for publishing and recovery. Icon credits and licenses are in src/icons.

