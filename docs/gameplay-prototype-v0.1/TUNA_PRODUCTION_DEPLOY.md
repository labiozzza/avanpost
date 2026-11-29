# AVANPOST — Tuna production PWA status

**Result: local production release ready; NOT DEPLOYED publicly.** On 2026-11-29, direct HTTPS to the public origin still returned Tuna's HTML `404 Tunnel not found` page. The local production server and release are healthy, but no public release ID or asset hashes can be confirmed.

## Source and local production release

- Branch: `feat/gameplay-prototype-v0.1`
- Source SHA: `064d8a67bdecc39d58fe76c16726a187eab238c2`
- Local production release: `064d8a67bdec-20261129131047`
- Production pointer time: `2026-11-29T13:10:50.799Z`
- Public release ID: **NOT VERIFIED**
- Public URL: [https://tester.a.2na.am/](https://tester.a.2na.am/) — currently returns Tuna 404.
- Full CI: [run #56](https://github.com/labiozzza/avanpost/actions/runs/46258651471), **48 passed, 2 skipped**, conclusion success.
- CI browser evidence: [artifact 15311603791](https://github.com/labiozzza/avanpost/actions/runs/46258651471/artifacts/15311603791).

The save key remains `avanpost:gameplay-prototype:v01`. The release was built from a clean archive of the tested commit; user-local source edits were not included.

## Tunnel and process diagnosis

Tuna Desktop is running. Its local window showed `Туннели`, the `gpt` field and a link to the personal account; it did not show a connected `tester` route. No login was attempted and no credentials were read or changed.

The old Vite development server on port 7070 was verified from its `/@vite/client` and `/src/main.ts` HTML and stopped. The dedicated production server now runs as PID `23028`, bound only to `127.0.0.1:7070`. It serves release `064d8a67bdec-20261129131047`. The production server is a session process; it is not configured to restart automatically at Windows logon.

## Public HTTP result

At 2026-11-29 13:18:05 UTC, a direct HTTPS GET to `/_healthz` returned `HTTP/1.1 404 Not Found`, `Content-Type: text/html; charset=utf-8`, and Tuna's page titled `Туннель не найден`. A repeat at 13:25:01 UTC returned the same Tuna 404. Neither response had an `X-AVANPOST-Build` header or JSON health body. Public HTML, release ID, Service Worker and JS/CSS hashes therefore remain **NOT VERIFIED**.

The browser tab opened at the public URL displayed an AVANPOST shell with older asset names `index-Rha_tgA4.js` and `index-Dw3-R3v8.css`. This may be a cached Service Worker response and is not evidence of the active public server. No owner save or browser cache was cleared.

## Local production verification

The dedicated production server on `127.0.0.1:7070` is not Vite dev. Local `/`, `/_healthz` and the current JS/CSS URLs returned HTTP 200. `/_healthz` returned JSON with build ID `064d8a67bdec-20261129131047`, and the `X-AVANPOST-Build` header matched on the HTML and both assets.

Local cache headers were `no-store, must-revalidate, no-cache` for the HTML shell, Service Worker and manifest; fingerprinted JS/CSS returned `public, max-age=31536000, immutable`.

| Local asset | SHA-256 |
| --- | --- |
| `assets/index-sIgZW6rF.js` | `ACA0A2BCDCCE514D11DBA9E82A93BF8888C8AF6D341317990BA3110EB2A6B614` |
| `assets/index-CZN-JmF6.css` | `84AE86FBA703EEA13837064ACE5AA783CF01489CD063C070701251063C144ABE` |
| `assets/workbox-window.prod.es5-Bd17z0YL.js` | `17BCC17D60DC78F927834B880C39649B03AF46FD1F5CDBB8C42C5AE2B515DCE9` |

Public JS/CSS hashes are **NOT VERIFIED** because the public health endpoint currently returns Tuna's 404 page.

The local PWA build passed `check:pwa`: 46 precache entries, 40 checked cache files and 25 game assets.

The accepted two-resource source has the reported acceptance result of 130 unit PASS, 32 E2E PASS and 2 SKIPPED. Existing local coverage exercises the mine, tree planting, sawmill and house upgrade. In the isolated PWA run below, the HUD showed only `Древесина` and `Порода`.

## Isolated Service Worker update and offline test

An isolated headless Playwright browser context used the old release `12a9c3befabf-20261123145813`; its controlled PWA stored `economyVersion: 3` with `stone` and `boards` fields. The new release showed the update prompt with a waiting worker in `installed` state. After choosing update:

- The new JS and CSS bundles loaded from the production server.
- The save migrated to `economyVersion: 4`; the current save no longer contained legacy resource keys.
- The pre-migration backup at `avanpost:gameplay-prototype:v01:before-economy-v4` matched the saved legacy value byte-for-byte.
- An offline cold start loaded the Phaser scene with the new resource labels and the migrated save.
- Browser page errors: `0`; console errors: `0`.

This isolated browser test predates release `064d8a67bdec-20261129131047`; it was not a verification of the current public release. It was not the owner's installed PWA or physical iPhone. Owner PWA update status: **NOT VERIFIED**. Physical iPhone status: **NOT VERIFIED**.

## Startup reliability

No existing AVANPOST/Tuna scheduled task was found. Registering a persistent per-user logon task to supervise and restart the production server was rejected by the automatic approval review. Its stated reason was that this would change Windows startup behavior and run beyond the session, and that publication authorization did not explicitly approve this persistence. No alternate startup mechanism was used; production server PID `23028` is active for the current session.

## Required next action

Reconnect the existing `tester.a.2na.am` Tuna route to `127.0.0.1:7070` in Tuna Desktop or its personal account. Keep the existing domain and do not send credentials in chat. After it returns HTTP 200, recheck the public health JSON, release header, HTML, Service Worker and JS/CSS hashes. Until then, the public PWA is unavailable and this release must not be marked deployed.
