# Silohaus

Silohaus is a local-first desktop app for running many Chrome profiles. Each profile is a separate Chrome window with its own cookies, proxy, and fingerprint settings. There is no account and no limit on profiles or proxies.

The manager is Electron. Profile windows are fingerprint-chromium. Silohaus does not open the Chrome or Edge installed on the computer. They are not Electron windows, so the TLS stack is Chromium’s.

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

Profiles launch [fingerprint-chromium 148.0.7778.215](https://github.com/adryfish/fingerprint-chromium/releases/tag/148.0.7778.215), a C++-patched Chromium build (BSD-3-Clause). Each profile has a 32-bit seed. Silohaus passes that seed, platform, brand, hardware concurrency, screen size, timezone, language, and the local proxy to the engine. Canvas, WebGL, audio, fonts, and ClientRects are spoofed by the engine unless you turn a surface off, which adds `--disable-spoofing`.

With a proxy, fingerprint-chromium is started with `--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1`, `--disable-quic`, DNS-over-HTTPS off, and `--webrtc-ip-handling-policy=disable_non_proxied_udp`. The local forwarder requires a per-session token. SOCKS upstreams use `socks5h://` and `socks4a://`.

The check page and the proxy checker query `https://edns.ip-api.com/json` through the proxy, and fall back to bash.ws, reading every resolver row. A resolver that matches this computer’s direct address is a leak and blocks launch. A public resolver such as Google, Cloudflare, Quad9, OpenDNS, or NextDNS is reported as info and the launch is allowed. A different-country resolver that is not public is a caution and still allowed. If the endpoint cannot be reached, the result is unreachable: launch is allowed only when the structural locks passed.

The engine does not emulate a phone. A profile password locks cookie export in Silohaus. It does not encrypt the Chromium profile folder. Proxy passwords and stored cookies are encrypted with the OS keychain when Electron `safeStorage` is available, and with a local AES key file otherwise. See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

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

fingerprint-chromium 148.0.7778.215 is pinned in `chromium-version.json`. The binary is not in git.

```bash
node scripts/download-chromium.mjs win64
node scripts/download-chromium.mjs linux64
node scripts/download-chromium.mjs macos
```

The macOS package is a DMG and is downloaded on a Mac. If that folder is missing, set the fingerprint-chromium path in Settings. Silohaus does not open Google Chrome or Microsoft Edge.

## Installers

Installer builds pass `--publish never`, so a push to `main` does not wait for `GH_TOKEN`. Signing and notarization are described in [docs/OPERATOR-GUIDE.md](docs/OPERATOR-GUIDE.md). Unsigned builds still ask Gatekeeper and SmartScreen to confirm the app the first time.

GitHub Actions:

- `.github/workflows/ci.yml` runs lint, typecheck, tests, and the production bundle on every pull request.
- `.github/workflows/build-installers.yml` runs on a push to `main`, from the Actions tab, and on pull requests. The Mac job reads the DMG binary with `file` and uploads `Silohaus-Mac` for that architecture. The Windows job uploads `Silohaus-Windows`.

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

The in-browser check page is `GET /fingerprint/<id>?k=<launch-key>`. It does not use the API token. It compares DNS resolvers with the direct IP measured on this computer.

## Layout

Profiles, proxies, templates, extensions, trash, checks, and settings are in the left sidebar. Data lives in the app’s user-data folder (`silohaus.sqlite` plus one directory per Chrome profile).

## Third-party code

`proxy-chain` is Apache-2.0. fingerprint-chromium is downloaded at package time and checked against the SHA-256 pins in `chromium-version.json`. It is not part of this source tree. IBM Plex Sans is used under the SIL Open Font License. See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
