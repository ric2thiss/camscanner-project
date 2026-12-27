# WaveScan

The library at / shows browser saves. Start a new project or import an editable .wavescan file. Press ? for keyboard shortcuts. Use + and - to zoom, drag the page to pan, and press 0 to fit. White paper balances local lighting and darkens text. Sharpen increases edge contrast.

Share encrypts the visible pages and project name in your browser and temporarily stores the ciphertext in Vercel Runtime Cache. Choose 10 minutes, 30 minutes, 1 hour or 24 hours. The email option opens your email app with the link, code and expiry. Once the link appears the sender can close the app. Anyone with the code or link can open a copy until the displayed expiration time. The server checks expiry on each read and applies a matching cache lifetime to all parts. Temporary cache entries may be evicted early. Save important copies separately. A transfer can contain up to 96 MiB of serialized page data.

Run npm ci and npm run dev. Open http://localhost:5173 on the same computer. Deploy the repository including api/transfer.js on Vercel for HTTPS sharing. Scanning and editing run in the browser. Static hosting alone does not support temporary links.

Use + to add pages. Drag a rectangle on the preview after choosing Crop. Reset restores the imported page. Save in this browser stores the project in IndexedDB for this site and browser profile. Save again after edits. Download an editable .wavescan file to transfer projects. Project files contain original images even after cropping. Share the exported PDFs when only the visible crop should be shared.

Image imports are normalized to JPEG with a maximum long edge of 2600 pixels. PDFs contain images. Large batches depend on device memory. Compact quality reduces image sizes before PDF creation.

To test, install Chromium and WebKit with npx playwright install chromium webkit, leave the dev server running on port 5173 and run npm test in another terminal. The tests use a simulated camera in Chromium and image imports in WebKit.
