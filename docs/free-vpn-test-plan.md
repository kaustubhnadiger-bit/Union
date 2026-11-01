# Free VPN test on the Windows PC (wireproxy + Proton Free)

**For Claude on the Windows PC.** Written by Claude on the Mac, 1 Nov 2026.

## Step 0: read this first, then take this file off GitHub

This file is a one-time brief. As soon as you have read it:

1. Copy it somewhere outside the repo so you can still refer to it, e.g. your scratchpad, or `%TEMP%\union-vpn-test\plan.md`.
2. Remove it from the repo and push:
   ```bash
   git pull
   git rm docs/free-vpn-test-plan.md
   git commit -m "Remove the free VPN test brief (read on the PC)"
   git push
   ```
   Do this on the `windows` branch. Tell the owner it's done. (It stays in git history; it holds no secrets.)

Then run the test below. **Do not change the Union code or the installed Union app for this test.**

---

## Why

The owner's friends don't pay for NordVPN. Today a free user has to run the separate Proton VPN app, which covers the whole PC. The idea: ship **wireproxy** inside Union and feed it a free **Proton VPN** WireGuard config, so Union's own VPN switch works for free users. Like the NordVPN bridge, only Union's player would use the VPN.

This test answers one question before any code is written: **does it work, and do the streaming services play through it?**

## Rules

- **Keep it completely separate.** Work only in `%TEMP%\union-vpn-test\`. Don't touch the Union repo code, the installed Union, or Union's profile.
- **Never read out, paste or commit the WireGuard config.** It contains a private key, like a password. Refer to it only by path. The owner creates it.
- **Don't handle passwords.** The owner signs in to Proton, Netflix, Prime and JioHotstar themselves.
- **If Windows Defender flags wireproxy:** this is a known false positive (wireproxy issue #209). **Stop and tell the owner.** Don't add exclusions or change any security setting yourself.
- No tricks to get around VPN detection. If a service blocks the VPN, write that down as the result.

## Background (from research on the Mac)

- **wireproxy:** github.com/windtf/wireproxy, ISC licence, latest v1.1.3. It runs WireGuard in normal user mode (no admin, no network adapter) and offers a SOCKS5 and an HTTP proxy on 127.0.0.1.
  - Known issues: #209 (Defender false positive), #135 (DNS leak on Windows), #182 (slow upload on Windows), #55 (slow single connection).
- **Proton Free:**
  - Account: account.protonvpn.com/signup?plan=free
  - Config: account.protonvpn.com → **Downloads** → **WireGuard configuration**. Proton allows third-party WireGuard clients.
  - Plan limits: "10 countries (randomly selected)", 1 device at a time, no data cap. Streaming is only guaranteed on paid plans.
  - Proton doesn't publish which 10 countries; the config page should show them.

---

## Steps

### 1. The owner makes the config

Ask the owner to:
1. Create a free Proton account, or sign in.
2. Go to Downloads → WireGuard configuration and choose Platform **Windows**.
3. Look at which servers and countries a free account is offered, and tell you which they are and whether a country can be chosen.
4. Create a config and save it as `%USERPROFILE%\Downloads\proton-test.conf`.

Write down the countries offered and whether one can be picked. **This answers "which 10 countries".**

### 2. Get wireproxy

1. Ask the owner before downloading. Download `wireproxy_windows_amd64.tar.gz` (about 4 MB) from the v1.1.3 release on github.com/windtf/wireproxy into a new, empty folder `%TEMP%\union-vpn-test\bin\`.
2. Check it against the release's checksums file if there is one (`certutil -hashfile <file> SHA256`). If it doesn't match, stop.
3. Extract it with `tar -xf`.

### 3. Run it

Create `%TEMP%\union-vpn-test\wireproxy.conf`:

```ini
WGConfig = C:\Users\<you>\Downloads\proton-test.conf

[Socks5]
BindAddress = 127.0.0.1:25344

[http]
BindAddress = 127.0.0.1:25345
```

Run it:
1. Check the config first: `wireproxy.exe -c wireproxy.conf -n`.
2. Then start it: `wireproxy.exe -c wireproxy.conf -i 127.0.0.1:9080`. Run it in the background; `-i` adds a health page.
3. Ready check: `curl http://127.0.0.1:9080/readyz`.

If it fails, check `wireproxy.exe --help` for this version's flags.

### 4. Basic checks (curl)

| Check | Command | Pass when |
|---|---|---|
| Country through the VPN | `curl -x socks5h://127.0.0.1:25344 https://ipinfo.io/json` | Shows a Proton country, not India |
| Normal internet untouched | `curl https://ipinfo.io/json` | Still shows India / Jio |
| HTTP proxy works | `curl -x http://127.0.0.1:25345 https://ipinfo.io/json` | Same country as the SOCKS check |
| Speed (download) | `curl -x socks5h://127.0.0.1:25344 -o NUL -w "%{speed_download}\n" "https://speed.cloudflare.com/__down?bytes=50000000"` | Note the MB/s. HD streaming needs about 5 Mbit/s (0.6 MB/s); 4K needs 25 |
| Speed without VPN, for comparison | Same command without `-x` | Note it |
| DNS through the VPN (#135) | Compare `socks5h://` (DNS done by the proxy) with `socks5://` (DNS done by the PC). Union would use the proxy for DNS, like Chromium does with a SOCKS proxy | `socks5h` works |

### 5. Streaming check (separate Chrome profile)

Use a throwaway Chrome profile so neither Union nor the owner's normal Chrome is touched:

```bat
"C:\Program Files\Google\Chrome\Application\chrome.exe" --user-data-dir=%TEMP%\union-vpn-test\chrome --proxy-server="socks5://127.0.0.1:25344" --host-resolver-rules="MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"
```

The resolver rule makes Chrome send DNS through the proxy too.

1. Open `https://ipinfo.io` first to confirm the VPN country.
2. The owner signs in to each service in that window.
3. Try to play one title on each service. Note "plays", "blocked (error text)" or "plays but different catalog":

| Service | What to try | Block looks like |
|---|---|---|
| Netflix | Any title | "You seem to be using an unblocker or proxy" (M7111-5059) |
| Prime Video | Any title | "Your device is connected to the internet using a VPN or proxy service" |
| JioHotstar | Any title | "not available in your region" or a VPN message |
| Apple TV / FanCode | Optional | |

If the config offers more than one country, try a second one: make a new config, restart wireproxy, run the checks again.

### 6. Stability

Leave a Netflix (or whichever plays) title running for 15 minutes. Note any buffering, stalls, or wireproxy errors in its output.

### 7. Clean up

1. Stop wireproxy and close the test Chrome.
2. Delete `%TEMP%\union-vpn-test\`.
3. Ask the owner whether to keep `proton-test.conf` (Downloads). If not, they can delete it and also revoke the config on Proton's Downloads page.

---

## Report back

Give the owner a short report with:

- **Countries:** which countries a free account was offered, and whether one could be chosen.
- **Works?** Did wireproxy connect, and did Defender complain?
- **Speed:** with and without the VPN.
- **Streaming:** results for each service (plays / blocked + message).
- **Stability:** the 15-minute result.
- **Verdict:** is it worth building "Free (Proton) built in" into Union, yes or no, and why.

If it's a yes, also write the results into `docs/HANDOFF.md` under a short "Free VPN test (Windows)" section, commit and push, so the Mac side can read it. **Don't add wireproxy to Union yet;** the owner decides that next.
