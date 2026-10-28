# Demo script: Thu 30 Oct 2026, 1:45 PM, LHC Seminar Hall

Total: about 4 minutes. Titles are from [DEMO-TITLES.md](DEMO-TITLES.md).

## Before you walk in (morning of the 30th)
- [ ] Mac charged, phone hotspot ready as a Wi-Fi backup
- [ ] Open the **signed** app: `dist/mac-arm64/The Union.app` (or `npm start` if signing isn't done)
- [ ] Logged into Netflix, JioHotstar, Apple TV, FanCode (and Prime, if your friend approved it). Do this in Settings → Log in.
- [ ] Quick test: Play **Severance** (Apple TV) and **House** (JioHotstar), then press Esc
- [ ] VPN **off**, region pill says 🇮🇳 India
- [ ] Demo time **off** (so you can show the real countdown first)
- [ ] Backup screen recording on the desktop (QuickTime → New Screen Recording)

## The story
1. **Problem (20s):** "Five streaming apps, and no idea which one has a show, or which country does."
2. **What we reverse-engineered (30s):** Settings → About, which lists every project we used. Say:
   *"We reverse-engineered how aka-browser plays DRM video in Electron, how Watcharoo and JustWatch find regional availability (JustWatch's private GraphQL API), and how auto-skip extensions find Netflix's buttons. Then we merged them and went beyond the original."*
3. **Home (30s):** the hero shows Severance, then House. Point at the ✓ badges and the service logos. Scroll through the rows: On Your Services, Needs VPN, Popular on Netflix…
4. **Search (20s):** type `house`, open **House** → Where to Watch: Netflix ✓ and JioHotstar ✓, streams in 137 countries.
5. **Seasons and episodes (40s):** on House, pick **Season 2**, click an episode thumbnail. The player opens, picks profile *fouzan*, and starts, with no clicks on the streaming site. Press **Esc** → back in The Union.
   - Safer alternative: **Severance → Season 1 → Episode 2** on Apple TV (JustWatch gives the exact episode link).
6. **VPN awareness (40s):** search `the social network` → 🌍 *Needs VPN*: Prime Video in AU/DE/JP, Apple TV in GB/CA. Press Play to show the "Switch to…" prompt. Say: *"It only switches on your own VPN. It never hides it, and if a service blocks it we say so."*
7. **Filters (30s):** Filters → **Needs VPN** + **Only my services** → Show results. Then **Kids** type, then **Documentaries** → Drive to Survive.
8. **Live (30s):** Live tab → *"Nothing's live right now: Mexico GP Practice 1 is in about 10 hours."* Then Settings → Demo time → **Turn on** → Live → **● LIVE** card → Play → FanCode opens. *"Demo time is clearly labelled; Play still opens the real FanCode."*
9. **Light/dark (10s):** click ◐.
10. **Close (10s):** *"One app, region intelligence, and episode-level play with no clicks: beyond the original."*

## If something fails
| Problem | Do this |
|---|---|
| Netflix/Prime show an error | Expected without EVS signing. Switch to Severance (Apple TV) or House (JioHotstar). |
| A service doesn't auto-start | Click Play on its page, then say "the automation is best-effort, since their sites change". |
| No internet | Hotspot. If it's still down, play the backup recording. |
| Everything fails | Backup recording + walk through `CREDITS.md` and the code. |
