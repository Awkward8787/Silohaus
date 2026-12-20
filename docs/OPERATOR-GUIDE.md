# Silohaus operator guide

This guide is for the person running the desktop app and for the person shipping a signed build. It does not replace the license text in `LICENSE`.

## Desktop troubleshooting

Silohaus keeps one window. A second launch focuses the window that is already open. If the window does not appear, quit every Silohaus process and start it again.

Profile windows are fingerprint-chromium, not the Chrome or Edge installed on the computer. If launch says the patched browser is missing, download the build named in `chromium-version.json` with `node scripts/download-chromium.mjs` or set that binary’s path in Settings. A hash mismatch means the file on disk is not the pinned build. Replace it. Do not point Settings at stock Chrome.

A profile that will not start because “this profile is already running” has a lock file whose process is still alive. Quit that Chromium window. Locks whose process has exited are removed the next time Silohaus starts.

Closing the Chromium window from its own close button ends the session, stops the local forwarder, and clears the row. If the row stays on Live, quit Silohaus so the startup sweep can drop the stale lock.

## Proxy verification

A proxied launch is allowed only when the structural locks match: the browser talks to `127.0.0.1` on the forwarder port, hostnames are not resolved on this computer, QUIC and DNS-over-HTTPS are off, unproxied UDP is disabled, SOCKS upstreams use `socks5h://` or `socks4a://`, and Preferences agree. The forwarder asks for a per-session token.

DNS results:

- **Leak** blocks launch. The exit or a resolver matches this computer.
- **Pass** allows launch. The resolver matches the proxy exit or the proxy network.
- **Info** allows launch. The resolver is a public service (Google, Cloudflare, Quad9, OpenDNS, NextDNS) or is in the proxy country and is not this computer’s resolver.
- **Caution** allows launch. The resolver is in another country and is not a public service.
- **Unreachable** allows launch only when the locks passed. It is not a pass.

If the direct IP cannot be read and a proxy is required, launch stays closed until you confirm launch anyway and the locks passed.

## Release signing and notarization

`electron-builder` is configured with `publish: null`. Package commands pass `--publish never`, so a GitHub Actions run does not wait for `GH_TOKEN` and does not upload a release by itself.

Updates are checked in the app from `https://api.silohaus.online/v1/updates` only in a packaged build. Development and test runs skip that call.

To ship a signed Mac build, set `CSC_LINK` and `CSC_KEY_PASSWORD` for the Developer ID certificate, set `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID` for notarization, and remove `identity: null` from `electron-builder.yml` for that build. Notarization is `electron-builder`’s after-sign step. Do not commit the certificate or the password.

To ship a signed Windows build, set `CSC_LINK` and `CSC_KEY_PASSWORD` for the Authenticode certificate. Without them, SmartScreen shows the unsigned-app prompt.

License tokens are Ed25519. The app verifies them with the public key in `src/main/license/client.ts` or `SILOHAUS_LICENSE_PUBLIC_KEY`. The private key stays with the operator and is not in this repository. `SILOHAUS_LICENSE_DEV=1` skips the network so local tests stay offline. After the token expires, the app keeps working for seven days from the last successful check. After that it is read-only. It does not delete profiles.
