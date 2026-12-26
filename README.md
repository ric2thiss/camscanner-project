# WaveScan

Use Share to send the visible pages and project name to another device. Keep the sender window open while the recipient opens the link or enters the code in Share. Codes expire after ten minutes. The copy can be saved or exported independently. PeerJS handles connection setup and the app encrypts the transfer using a key derived from the code. No shared project is stored on the application server. If the network blocks WebRTC, use a downloaded project file instead.

Run npm ci and npm run dev. Open http://localhost:5173 on the same computer. For a phone, serve the contents of dist from an HTTPS site after running npm run build. The app runs entirely in the browser.

Use + to add pages. Drag a rectangle on the preview after choosing Crop. Reset restores the imported page. Save in this browser stores the project in IndexedDB for this site and browser profile. Save again after edits. Download an editable .wavescan file to transfer projects. Project files contain original images even after cropping. Share the exported PDFs when only the visible crop should be shared.

Image imports are normalized to JPEG with a maximum long edge of 2600 pixels. PDFs contain images. Large batches depend on device memory. Compact quality reduces image sizes before PDF creation.

To test, install Chromium and WebKit with npx playwright install chromium webkit, leave the dev server running on port 5173 and run npm test in another terminal. The tests use a simulated camera in Chromium and image imports in WebKit.
