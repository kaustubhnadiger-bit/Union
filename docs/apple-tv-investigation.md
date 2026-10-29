# Why Apple TV won't play inside The Union (investigation, 29 Oct 2026)

**Short answer:** Apple's key server refuses to give our app the decryption keys (`status: -1002`), even though our app is a correctly castLabs-signed Widevine client. Netflix accepts the same client. The decision is made on Apple's server, so The Union opens Apple TV titles in Apple's own TV app instead. Bypassing Apple's check would be DRM circumvention, which this project does not do.

## What we observed, step by step

| # | Test | Result |
|---|---|---|
| 1 | Widevine available in the player page? `navigator.requestMediaKeySystemAccess('com.widevine.alpha', …)` | ✅ Yes (CDM 4.10.3112.0) |
| 2 | Logged in to Apple TV? Page shows "Subscribed" / "Resume"; `media-user-token` cookie present | ✅ Yes |
| 3 | Press Play with a script click | ❌ Apple's player ignores script clicks, so we send **real mouse input** (`webContents.sendInputEvent`) |
| 4 | Dev build (development VMP signature) | ❌ "An Error Occurred" |
| 5 | **EVS-signed build** (production VMP, streaming) | ✅ Netflix plays. ❌ Apple TV still shows "An Error Occurred" |
| 6 | Chromium media log (CDP `Media` domain) | `Cannot select DecryptingVideoDecoder … kUnsupportedEncryptionMode`, then `CdmContextRef cannot be obtained` (Apple streams use **cbcs** encryption; Netflix uses cenc) |
| 7 | Other castLabs engines: **v45.0.0-alpha.14**, **v43.8.3** (each re-signed with EVS) | ❌ Identical failure, so it's not tied to one engine version |
| 8 | `--disable-accelerated-video-decode` (decode in the renderer, `FFmpegVideoDecoder`) | `CdmContextRef` error **gone**, but Apple still errors, so something else is failing too |
| 9 | Hooked EME calls on the page (MediaKeys / MediaKeySession) | Widevine access OK → `setServerCertificate` OK → `generateRequest cenc` → **license request sent (5062 B)** → **no license ever returned** (`update()` never called, key statuses empty) |
| 10 | Captured Apple's key-server reply: `POST play-edge.itunes.apple.com/…/MZPlayLocal.woa/wa/fpsRequest` | HTTP 200 with `{"streaming-keys":[{"id":1,"status":-1002}]}`: **Apple refused the key** |

## Conclusion
- Our side works: Widevine, sign-in, real-click Play, the EME handshake, and a well-formed license request.
- **Apple's server returns `-1002` instead of a key.** Netflix accepts castLabs-signed clients; Apple evidently only licenses mainstream browsers (Chrome, Edge, Safari).
- Making the app pretend to be Chrome to Apple's DRM would be **evading a DRM check**, which is out of bounds for this project.

## What The Union does instead
Apple TV titles open in **Apple's TV app** using its `videos://` URL scheme (found in `/System/Applications/TV.app/Contents/Info.plist`), with `action=play` so the episode starts by itself. The exact episode link comes from JustWatch. Settings → *Play Apple TV titles in Apple's TV app* switches the in-app attempt back on.

## Tools used (all reproducible)
- Chrome DevTools Protocol against the running app (`--remote-debugging-port`): `Media`, `Runtime`, `Network`, `Page.addScriptToEvaluateOnNewDocument` (to hook EME before Apple's code runs)
- castLabs `castlabs_evs.vmp sign-pkg` / `verify-pkg`
- Release checksums verified against castLabs' `checksums.json` for every engine we tried
