# Silohaus design

Local-first desktop manager for isolated browser profiles. No profile cap and no proxy cap. Windows and macOS are the packaged targets. The manager is Electron. Each profile is a separate fingerprint-chromium process. Silohaus does not launch Google Chrome or Microsoft Edge.

## Decisions

- Name is Silohaus. License stays AGPLv3.
- v1 is local only. No cloud sync, teams, or subscription.
- Installers are unsigned. macOS Gatekeeper and Windows SmartScreen will warn.
- Chromium binaries are not committed. `scripts/download-chromium.mjs` fetches the pinned fingerprint-chromium build from `chromium-version.json` at package time. A path in Settings must be that patched build. Stock Chrome and Edge are refused.
- Storage is `node:sqlite` (`DatabaseSync`). Secrets use Electron `safeStorage` when the OS keychain is available, and AES-256-GCM with a `0600` key file in user data when it is not. Ciphertext is prefixed (`ss1:` / `aes1:`) so either format can be read.
- Spoofing is fingerprint-chromium launch flags, a persistent CDP session for geolocation and screen metrics, and the check-page extension. The README states what the engine does not hide.
- Android profiles are out of scope. macOS reports `MacIntel` as `navigator.platform`, matching Chrome, including on Apple Silicon. `navigator.deviceMemory` is capped at 8, matching Chrome.
- A profile OS is fixed after creation.
- Canvas, audio, and ClientRects noise default off.
- Trash retention defaults to 72 hours and is configurable.
- Proxy guard defaults to on, in block mode. Warn mode can launch anyway. Block mode cannot.
- The local API binds `127.0.0.1:58888` only. Automation routes need a bearer token. The in-browser check page is a separate route protected by a per-launch key. The direct IP is never written into that page.
- Authenticated proxies are reached through a per-profile `proxy-chain` forwarder on `127.0.0.1`. Chrome's command line receives only that local address. If the upstream proxy fails, the forwarder fails the request.

## Layout

- `src/shared` — types, parsing, fingerprints, cookies, guard, query, theme. No Electron.
- `src/main` — sqlite, secrets, forwarder, launcher, CDP, local API, IPC.
- `src/preload` — `contextBridge` API.
- `src/renderer` — React UI.
- `resources/fingerprint-extension` — page-world script and audit rules, tested in a VM.

## Data

Profiles, fingerprints (JSON), proxies, proxy checks, tags, folders, templates, extensions, settings, encrypted cookie jars, trash timestamps. Running sessions live in memory and in a lock file (`pid`, debug port) so a restarted manager can reattach to a live Chrome.

## Launch

1. Resolve the guard. Stop on block. Ask on warn.
2. Start the forwarder when a proxy is set.
3. Check the proxy through that forwarder when the guard is on. A proxied IP equal to the direct IP fails when comparison is on.
4. Stage the extension with a per-profile config. Write the bookmark bar.
5. Start Chrome with its own `--user-data-dir`, lock, and debugging port.
6. Attach CDP, apply emulation and the pre-page script, then open start pages.
7. Re-check the proxy on the configured interval. The row badge is green (exit IP and country), amber (checking), or red (lost).

## Proxy check

Bulk checks run at most 10 at a time. Endpoints, in order: ipinfo.io, ip-api.com, ipapi.co. The result stores exit IP, country, region, city, ISP, ASN, timezone, latency, protocol, and a failure reason: timeout, auth (407), refused, DNS, or direct-IP match. Dots: green under 5 minutes, grey unchecked or stale, red failed. UDP is reported as not tested.

## Not in v1

Patched Chromium, Android emulation, SSH/VPN transports, cookie robot, cloud sync, profile version history, and a remote DNS-resolver beacon. The check page says DNS identity was not run instead of marking it passed.
