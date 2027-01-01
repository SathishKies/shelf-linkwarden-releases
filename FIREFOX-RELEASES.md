# Firefox releases and updates

Shelf 1.11.0 is the first signed build with the [GitHub update feed](https://github.com/SathishKies/shelf-linkwarden-releases/releases/latest/download/updates.json). Install that signed build once through the Firefox or Zen add-on manager, keeping the same profile and add-on ID. Leave automatic add-on updates enabled. Later updates depend on the browser schedule, access to the feed and browser support. Changes to permissions can require approval. A new-tab override may compete with Toby. No browser changes are made by these tools.

## GitHub Releases

The workflow in .github/workflows/firefox.yml builds both browsers. The latest stable release must contain updates.json, updates.xml, the signed Firefox XPI the Chrome/Helium ZIP and a developer-signed CRX3. Mozilla receives the review archive. GitHub distributes the Chromium ZIP for unpacked installation. Users update an unpacked copy by replacing its files and reloading it.

1. In SathishKies/shelf-linkwarden-releases, configure the firefox-production environment with WEB_EXT_API_ISSUER (JWT issuer) and WEB_EXT_API_KEY (JWT secret) from [Mozilla Developer Hub](https://addons.mozilla.org/developers/addon/api/key/). The workflow maps these two GitHub secret names to the standard web-ext variables WEB_EXT_API_KEY and WEB_EXT_API_SECRET respectively. Limit write access to trusted maintainers. These credentials apply to the Mozilla account. GitHub supplies a temporary token for publication.
2. Push reviewed changes to main. The check job runs without signing credentials. In Actions, select Shelf browser releases and run from main with the next version and the publish box unchecked for a preview. The preview also verifies access to the unlisted Shelf record on Mozilla with a read-only request.
3. To release, push a tag such as firefox-v1.11.1 on a main commit or run the same workflow on main with publication checked. Use one method per version. The release script sets the version on both builds, checks the previous feed, submits the unlisted Firefox build to Mozilla, verifies the approved package, and creates a GitHub draft. It publishes that draft as v1.11.1 and checks all five public downloads.
4. Check the Actions log before retrying. If Mozilla approved a build or a GitHub draft exists, recover that version instead of signing it twice.

## Helium updates

Shelf 1.11.2 is the first CRX with the GitHub update URL. On compatible builds, save the developer-signed CRX to disk and drag it from the file manager onto the Extensions page in Developer mode. Check the ID is bnkkagecekagpdafojdpfohkjlonnfmd. Let pending edits sync before changing installations. An unpacked installation may have a different ID and separate local data.

Keep updates.xml in every latest release and retain old versioned CRX files. The XML uses the Chromium update protocol and the same signing identity for every version. Unpacked copies still require manual replacement and reload.

For the 1.11.2 release only, the workflow retains a signed 1.11.1.1 test CRX as a one-day Actions artifact. It uses the production feed so a clean test profile can upgrade to 1.11.2. The test package is excluded from release downloads.

## Chromium signing

The release job passes CRX_PRIVATE_KEY from firefox-production to the publisher. It contains the Base64 encoding of the RSA private key in PKCS#8 DER format. Keep the key stable. GitHub cannot export it later. Its public fingerprint is pinned in automation/crx.mjs. The release job signs the exact ZIP, checks the CRX3 signature independently and publishes both files. A developer signature does not enable Chrome Web Store distribution or updates. Use the ZIP for unpacked installations on Windows.

## Run locally

Use Node 26, PowerShell 7.4+ and, for GitHub publication, GitHub CLI with write access. Run the following from Shelf. Use the same downloads repository for all updates.

~~~powershell
npm.cmd ci --prefix automation --ignore-scripts
npm.cmd run firefox -- prepare 1.11.1 github:SathishKies/shelf-linkwarden-releases
~~~

Prepare runs the staged extension tests and Mozilla lint and creates an unsigned preview and reproducible review ZIP under release/preview. It needs no keys. To publish, supply WEB_EXT_API_KEY and WEB_EXT_API_SECRET from a secret manager in the release environment. For GitHub releases also provide CRX_PRIVATE_KEY in the process environment. Authenticate GitHub CLI or provide GH_TOKEN. The publisher checks existing versions and refuses to replace an equal or newer release.

~~~powershell
npm.cmd run firefox -- publish 1.11.1 github:SathishKies/shelf-linkwarden-releases
~~~

For later versions use only the publish command with the new version. The sign action runs signing and generates the feed locally without publishing. Signed output goes to release/firefox/VERSION. Local builds use firefox-release.json. The release script stages a separate config for the requested version.

## Self-hosted alternative

Replace github:OWNER/REPOSITORY with a permanent HTTPS directory ending in a slash. For publish and resume set SHELF_STATIC_DIR to the corresponding local or mounted web directory. Ensure unauthenticated HTTPS access to both files, short cache lifetime for updates.json, and no redirects to login. The script writes the versioned XPI first and renames the completed feed into place. For the first release a missing feed must return HTTP 404 and SHELF_FIRST_RELEASE must be 1. Do not use this flag for later releases.

## Recovery and checks

If Mozilla review takes longer than 30 minutes, check Developer Hub before another submission. From the same source revision, download the approved XPI and run the following with the original host and version. The first-feed setting still applies when creating a feed.

~~~powershell
npm.cmd run firefox -- resume 1.11.1 github:SathishKies/shelf-linkwarden-releases "C:\path\to\approved.xpi"
~~~

Resume publishes without submitting again. Use only a trusted download from your Mozilla account. The script checks the CMS signature, expected signer name and issuer, file digests and build contents. Firefox performs its own trust validation. If a GitHub draft or published release already exists, inspect it before retrying. A public read-back failure can indicate caching or access problems after a successful upload. Keep old packages accessible.

See [Mozilla updates](https://extensionworkshop.com/documentation/manage/updating-your-extension/), [web-ext signing](https://extensionworkshop.com/documentation/develop/web-ext-command-reference/) and [GitHub release links](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases).
