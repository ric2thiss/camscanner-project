# WaveScan defensive review

Scope includes tracked dependency metadata, browser and server data boundaries, project handling, sharing, Drive requests and Vercel headers. This is a targeted source review and functional regression check. It does not certify all code paths, third-party infrastructure, account configuration or cryptography.

## Changes and checks

- Restricted script, frame, connection and other resource origins in the deployment policy. Google Identity Services requires exceptions for sign-in. Inline styles remain enabled for the editor and privacy page.
- Disabled automatic redirects, browser credentials and response caching on transfer and Drive requests. Drive uses an explicit in-memory bearer token. The server refuses requests marked cross-site by browsers. This is a browser safeguard and does not authenticate API clients.
- Added JPEG frame checks before decoding saved and shared scans. Individual encoded images must fit 32 MiB, 8192 pixels per side and 16 megapixels. The frame header must be within the first 64 KiB. Saved edges accept up to 256 points each. Current captures are scaled to 2600 pixels on the long side.
- Checked transfer part lengths and counts on receipt. Kept the existing 96 MiB encrypted payload limit and expiry options.
- Extended ignored files for local configuration, keys and editable scans. A limited pattern check on tracked files found no matching private keys or credentials. This excludes repository history and provider secrets.

## Remaining considerations

- Only open expected projects. Large archives still require memory for JSON parsing, images and history. Limits on individual images do not cap total browser memory.
- Local projects and downloaded archives include originals and undo history. They are readable to someone with access to the browser profile or file. Share a rendered copy when recipients should only receive visible pages.
- Anyone with a share code can save a copy until expiration or revocation. Deleting a link cannot remove copies already downloaded. Temporary cache entries may be evicted early. The public transfer endpoint uses best-effort IP limits described below. Monitor account usage and free-tier limits.
- Repeat npm audit and npm run check after dependency changes. See README for browser tests. Drive operations use simulated endpoints in tests. Confirm real account consent separately after changes to Google configuration.

## Sharing limits

Fixed windows begin with the first request. Users on the same public IP share allowances. HTTP 429 includes Retry-After in seconds. The app does not automatically retry throttled requests.

| Operation | Requests | Window |
| --- | ---: | --- |
| Start an upload | 10 | 10 minutes |
| Publish an upload | 20 | 10 minutes |
| Read the first part, including retries | 40 | 1 minute |
| Transfer operations excluding revocation | 240 | 1 minute |
| Revoke | 30 | 1 minute |
| All requests, including malformed requests and revocation | 360 | 1 minute |

The first three limits use the existing Runtime Cache plus local counters. Concurrent requests are serialized per key in one instance. Cache eviction, separate regions and non-atomic updates between instances mean the shared limits are approximate. The last three limits are per running instance. Revocation has its own allowance within the overall ceiling. Counters use a hash of the network address. Development uses the socket address. No new database or paid firewall is required.
