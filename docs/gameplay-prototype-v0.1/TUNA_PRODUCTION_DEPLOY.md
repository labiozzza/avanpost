# AVANPOST — Tuna production PWA status

**Result: DEPLOYED and verified.** On 2026-11-29, the public Tuna route began returning the local production release from `127.0.0.1:7070`. Public health, build headers, HTML, Service Worker, manifest and JS/CSS hashes were checked directly.

## Source and local production release

- Branch: `feat/gameplay-prototype-v0.1`
- Source SHA: `064d8a67bdecc39d58fe76c16726a187eab238c2`
- Local production release: `064d8a67bdec-20261129131047`
- Production pointer time: `2026-11-29T13:10:50.799Z`
- Public release ID: `064d8a67bdec-20261129131047` (matches local)
- Public URL: [https://tester.a.2na.am/](https://tester.a.2na.am/) — HTTP 200.
- Full CI: [run #56](https://github.com/labiozzza/avanpost/actions/runs/46258651471), **48 passed, 2 skipped**, conclusion success.
- CI browser evidence: [artifact 15311603791](https://github.com/labiozzza/avanpost/actions/runs/46258651471/artifacts/15311603791).

The save key remains `avanpost:gameplay-prototype:v01`. The release was built from a clean archive of the tested commit; user-local source edits were not included.

## Tunnel and process diagnosis

Tuna Desktop is running. During the initial local inspection its window showed `Туннели`, the `gpt` field and a link to the personal account; no connected `tester` route was visible then. Later, the public route became available. No login was attempted, and no Tuna settings or credentials were changed by this task.

The old Vite development server on port 7070 was verified from its `/@vite/client` and `/src/main.ts` HTML and stopped. The dedicated production server now runs as PID `23028`, bound only to `127.0.0.1:7070`. It serves release `064d8a67bdec-20261129131047`. The production server is a session process; it is not configured to restart automatically at Windows logon.

## Public HTTP result

After the route became available, direct HTTPS GETs returned HTTP 200 for `/`, `/_healthz`, `/sw.js`, `/manifest.webmanifest`, `/assets/index-sIgZW6rF.js` and `/assets/index-CZN-JmF6.css`. Public `/_healthz` returned `{"status":"ok","buildId":"064d8a67bdec-20261129131047"}`; the `X-AVANPOST-Build` headers on health, HTML, JS and CSS matched. Public HTML referenced the expected fingerprinted assets.

An earlier browser tab, opened while Tuna returned 404, displayed an AVANPOST shell with older names `index-Rha_tgA4.js` and `index-Dw3-R3v8.css`. That view may have come from a cached Service Worker. The direct network checks below verified the active public origin. No owner save or browser cache was cleared.

## Local production verification

The dedicated production server on `127.0.0.1:7070` is not Vite dev. Local `/`, `/_healthz` and the current JS/CSS URLs returned HTTP 200. `/_healthz` returned JSON with build ID `064d8a67bdec-20261129131047`, and the `X-AVANPOST-Build` header matched on the HTML and both assets.

Local cache headers were `no-store, must-revalidate, no-cache` for the HTML shell, Service Worker and manifest; fingerprinted JS/CSS returned `public, max-age=31536000, immutable`.

| Local asset | SHA-256 |
| --- | --- |
| `assets/index-sIgZW6rF.js` | `ACA0A2BCDCCE514D11DBA9E82A93BF8888C8AF6D341317990BA3110EB2A6B614` |
| `assets/index-CZN-JmF6.css` | `84AE86FBA703EEA13837064ACE5AA783CF01489CD063C070701251063C144ABE` |
| `assets/workbox-window.prod.es5-Bd17z0YL.js` | `17BCC17D60DC78F927834B880C39649B03AF46FD1F5CDBB8C42C5AE2B515DCE9` |

Direct public SHA-256 checks match the local production assets:

| Public asset | SHA-256 |
| --- | --- |
| `assets/index-sIgZW6rF.js` | `ACA0A2BCDCCE514D11DBA9E82A93BF8888C8AF6D341317990BA3110EB2A6B614` |
| `assets/index-CZN-JmF6.css` | `84AE86FBA703EEA13837064ACE5AA783CF01489CD063C070701251063C144ABE` |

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

The public route is live and the release hashes match. The owner can now test at [https://tester.a.2na.am/](https://tester.a.2na.am/). If the installed PWA shows an update prompt, accept the update; do not clear local storage. The current-session production server is PID `23028` on `127.0.0.1:7070`. The installed PWA on the owner's physical iPhone remains **NOT VERIFIED**.
