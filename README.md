# WaveScan

## Google Drive autosave

Choose Save → Google Drive autosave → Connect Google Drive → Enable Drive autosave for each project you want to back up. Wait for **Drive synced** before switching devices or clearing browser data. Open My scans → Google Drive on the other device and connect the same account. Select the backup to restore the project and up to 40 undo/redo steps, including original images and deleted pages.

Use one device at a time. If WaveScan detects competing changes, it leaves the existing backup intact and continues autosaving your local history to a timestamped **separate copy**. Both appear in the Drive list. The Drive status panel identifies the active copy. Histories remain independent. If an older tab shows **Sync paused**, save locally, refresh to load the update, and reconnect Drive. A failed upload stays pending until sync succeeds.

WaveScan uses Google's appDataFolder and only requests drive.appdata. Backups are private application data, hidden from the regular Drive file list. Removing the app's data in Google Drive can delete them. Stopping autosave leaves the backup intact. Authorization is held in memory. Reconnect after refresh or token expiry. Local autosave works independently of Drive.

The production origin uses a public OAuth web client supplied through `VITE_GOOGLE_CLIENT_ID`. In Google Auth Platform testing mode only listed test users can connect. For a separate deployment, enable Drive API, authorize the exact JavaScript origin and set `VITE_GOOGLE_CLIENT_ID` before building. Never set a client secret in the browser. Run `node drive.mjs` to test with simulated Google endpoints.

The library at / shows browser saves. Start a new project or import an editable .wavescan file. Press ? for keyboard shortcuts. Use + and - to zoom, drag the page to pan, and press 0 to fit. White paper balances local lighting and darkens text. Sharpen increases edge contrast.

Share encrypts the visible pages and project name in your browser and temporarily stores the ciphertext in Vercel Runtime Cache. Choose 10 minutes, 30 minutes, 1 hour or 24 hours. The email option opens your email app with the link, code and expiry. Once the link appears the sender can close the app. Anyone with the code or link can open a copy until the displayed expiration time. The server checks expiry on each read and applies a matching cache lifetime to all parts. Temporary cache entries may be evicted early. Save important copies separately. A transfer can contain up to 96 MiB of serialized page data.

Run `npm ci` and `npm run dev`. Open the local URL printed by Vite. Deploy the repository including api/transfer.js on Vercel for HTTPS sharing. Scanning and editing run in the browser. Static hosting alone does not support temporary links.

Use + to add pages. Drag a rectangle on the preview after choosing Crop. Reset restores the imported page. Save in this browser stores the project in IndexedDB for this site and browser profile. Save again after edits. Download an editable .wavescan file to transfer projects. Project files contain original images even after cropping. Share the exported PDFs when only the visible crop should be shared.

Image imports are normalized to JPEG with a maximum long edge of 2600 pixels. PDFs contain images. Large batches depend on device memory. Compact quality reduces image sizes before PDF creation.

## Development and verification

Use Node 22.18 or later in the Node 22 series. Run `npm ci` and `npm run check` for lint, import and transfer tests, expiry checks and the production build. Install the browser engines with `npx playwright install chromium webkit`. Run `npm test` for Chromium and WebKit. The browser tests start Vite on an available port and close it when finished. No separate development server is needed. Chromium uses a simulated camera and WebKit uses image imports.

To test an existing instance, set `SCAN_URL` to its absolute HTTP or HTTPS URL. Use a test environment you control because sharing tests upload temporary copies. In PowerShell:

```powershell
$env:SCAN_URL = Read-Host "WaveScan test URL"
try { npm.cmd test } finally { Remove-Item Env:SCAN_URL }
```

The simulated Drive test and large-project test always use isolated local servers because they depend on injected settings or source files. The local transfer endpoint uses an in-memory cache. Production cache eviction can make a share unavailable before its expiration.

## Code map

- `main.js` coordinates project state, selection, history and rendering. Camera lifecycle, geometry editing and drag interactions live in `camera.js`, `page-editor.js` and `page-order.js`.
- `scanner.js` and `spread.js` handle detection and page geometry. `imaging.js` and `filters.js` render pages for preview and export.
- `autosave.js` stores history snapshots. `project-import.js` checks imported archives before replacing the active project. Keep legacy single-state files compatible when changing the archive format.
- `drive-panel.js` manages the Drive interface. `drive.js` manages authorization and queued transfers. `export.js` handles downloads. `share.js` and `api/transfer.js` handle temporary sharing.

## Large project checks

Run `node large-project.mjs`. It uses an isolated Chromium profile and synthetic pages to check the compact library listing, undo availability and a multi-part transfer. The library uses a cursor to read one record at a time and retains only metadata and small covers. Opening an item still loads its full history. PDF export uses binary JPEG data and ZIP creation adds one document at a time. Encryption and decryption still require the full payload in memory. The 96 MiB share limit remains in place.
