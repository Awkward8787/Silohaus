# Silohaus

Silohaus is a local-first desktop app for running many Chrome profiles. Each profile is a separate Chrome window with its own cookies, proxy, and fingerprint settings. There is no account and no limit on profiles or proxies.

The manager is Electron. The profile windows are Chrome for Testing, or the Chrome or Edge already installed on the computer. They are not Electron windows, so the TLS stack is Chrome’s.

Silohaus is free software under the GNU Affero General Public License v3.0. See [LICENSE](LICENSE).

## What you can do

- Create, edit, clone, and trash profiles. Trash keeps them for 72 hours by default.
- Search by name, tag, and folder. Filter by proxy, password, and status. Choose columns.
- Save unlimited HTTP, HTTPS, SOCKS4, and SOCKS5 proxies. Paste the usual URL shapes, including `host:port:user:pass`.
- Check one proxy or many. The result shows the exit IP, place, ISP, ASN, timezone, latency, and a pass or fail reason: timeout, authentication failure, connection refused, DNS, or an exit IP that matches your direct connection.
- Require a working proxy before a window opens. The default is to stop the launch. You can switch that to a warning with “Launch anyway”.
- While a profile is open, its row shows the exit IP. A later failure turns the row red, and the local forwarder keeps failing closed.
- Open a check page inside the profile. It reads the public IP, WebRTC candidates, timezone, user agent, client hints, and WebGL renderer.
- Start and stop profiles from `127.0.0.1:58888` for Playwright, Puppeteer, or Selenium.

## v1 fingerprint scope

v1 does not ship a patched browser. It sets launch flags, Chrome DevTools Protocol emulation, and a small extension that runs before page scripts.

That covers the user agent and client hints, screen and device pixel ratio, timezone, locale, geolocation coordinates (the permission prompt still appears), CPU cores, the memory value Chrome actually exposes (never more than 8), a WebGL vendor and renderer chosen from a list for that OS, WebRTC handling, font checks, and media-device counts. Canvas, audio, and ClientRects noise exist and are off by default.

A determined detector can still tell this apart from a custom Chromium build. In particular:

- `navigator.platform` on Mac profiles is `MacIntel`, including Apple silicon, because that is what Chrome reports. The architecture is in client hints.
- There is no Android profile. Pretending to be a phone inside desktop Chrome is a poor match.
- DNS identity is not tested. Hostnames are sent to the proxy (HTTP CONNECT, or SOCKS5 with a remote name). The check page marks DNS as not run instead of passing it.
- UDP support is not claimed.
- The profile password locks cookie export in Silohaus. It does not encrypt Chrome’s own profile folder. Proxy passwords and stored cookies are encrypted with the OS keychain when Electron `safeStorage` is available, and with a local AES key file otherwise.

## Develop

Node.js 22 or newer.

```bash
npm install
npm run dev
```

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

Chrome for Testing 159.0.8154.112 is pinned in `chromium-version.json`. The binary is not in git.

```bash
node scripts/download-chromium.mjs mac-arm64
node scripts/download-chromium.mjs win64
```

If that folder is missing, Silohaus uses Google Chrome or Microsoft Edge.

## Installers

Installers are unsigned. macOS Gatekeeper asks you to open the app from the Finder context menu the first time. Windows SmartScreen shows a warning. Signing needs paid certificates and is not part of this repository.

GitHub Actions:

- `.github/workflows/ci.yml` runs lint, typecheck, tests, and the production bundle on every pull request.
- `.github/workflows/build-installers.yml` runs on a push to `main`, from the Actions tab, and on pull requests. The Mac job uploads `Silohaus-Mac` (arm64 and x64 dmg and zip). The Windows job uploads `Silohaus-Windows` (NSIS exe). Each installer contains only the Chrome build for that architecture.

```bash
npm run dist:mac
npm run dist:win
```

## Local API

The API listens on `127.0.0.1:58888`. The token is in Settings. Send `Authorization: Bearer <token>` or `X-Silohaus-Token`.

```bash
curl -s http://127.0.0.1:58888/api/version \
  -H "Authorization: Bearer $TOKEN"

curl -s http://127.0.0.1:58888/api/profiles/start \
  -H "Authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"uuid":"<profile-id>"}'
```

A successful start returns `ws_endpoint`. Playwright attaches with `chromium.connectOverCDP(ws_endpoint)`.

`POST /api/profiles/one-time` creates a profile, starts it, and moves it to trash when it stops. `POST /api/proxies/check` accepts `{ "uuid" }` or `{ "proxy": "socks5://user:pass@host:1080" }`.

The in-browser check page is `GET /fingerprint/<id>?k=<launch-key>`. It does not use the API token, and it never includes your direct IP.

## Layout

Profiles, proxies, templates, extensions, trash, checks, and settings are in the left sidebar. Data lives in the app’s user-data folder (`silohaus.sqlite` plus one directory per Chrome profile).

## Third-party code

`proxy-chain` is Apache-2.0. Chrome for Testing is downloaded at package time from Google and is not part of this source tree. IBM Plex Sans is used under the SIL Open Font License.
