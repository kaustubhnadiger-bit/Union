# Demo script: Thu 30 Oct 2026, 1:45 PM, LHC Seminar Hall

Total: about 5 minutes. Titles are from [DEMO-TITLES.md](DEMO-TITLES.md).

## Before you walk in (morning of the 30th)
- [ ] Mac charged, phone hotspot ready as a Wi-Fi backup
- [ ] Open the **signed** app: `dist/mac-arm64/Union.app` (Netflix and Prime only play in this one)
- [ ] Logged into Netflix, JioHotstar, Apple TV, FanCode (and Prime, if approved). Settings → Services shows each as signed in.
- [ ] NordVPN service login saved (Settings → Region & VPN says “Login saved”)
- [ ] VPN **off**, so no country pill shows next to the switch
- [ ] VPN menu (˅ next to the switch) set to **Automatic**
- [ ] Demo time **off** (so you can show the real countdown first)
- [ ] Add 3–4 titles to **My List** (House, Severance, Lupin, The Social Network) so the tab isn't empty
- [ ] Quick test: Play **House** (Netflix) and **Severance** (Apple TV app), then press Esc / come back
- [ ] Backup screen recording on the desktop (QuickTime → New Screen Recording)

## The story
1. **Problem (20s):** "Five streaming apps, and no idea which one has a show, or which country does."
2. **What we reverse-engineered (30s):** Settings → About, which lists every project we used. Say:
   *"We reverse-engineered how aka-browser plays DRM video in Electron, how Watcharoo and JustWatch find regional availability (JustWatch's private GraphQL API), and how auto-skip extensions find Netflix's buttons. Then we merged them and went beyond the original."*
3. **Home (30s):** the hero shows Severance, then House. The service logos say where it plays; no tag means you can watch it now. Point at **Continue Watching**: exact episode and minutes left. Scroll: Trending, Coming Soon (with dates), Needs VPN…
4. **Details + reviews (40s):** open **House** → Where to Watch (Netflix and JioHotstar) → scroll to **Ratings & Reviews**: IMDb, Rotten Tomatoes. Then open **The Social Network** to show Letterboxd's score and its popular reviews.
5. **Play an episode (40s):** on House, pick **Season 2**, click an episode. The player opens, picks your profile and starts, with no clicks on Netflix. Press **Esc** → back in Union, Continue Watching updated.
6. **Automatic VPN (50s):** The Social Network shows 🌍 *Needs VPN*. Press **Play**: "Connecting to NordVPN" with the country Union picked, plus the white **Cancel** button. The country pill pops out of the VPN switch. Close the player → the VPN turns itself off and the pill tucks back in. Say: *"It only uses your own VPN. It never hides it, and if a service blocks it we say so."*
7. **My List (30s):** hover any card → **＋** in the corner adds it. Open the **My List** tab and switch the grouping: Platform → Region → Genre.
8. **Search + filters (20s):** type `lupin` in the search box, then the **☰** inside it → Needs VPN + Only my services → Show results.
9. **Live (30s):** Live tab → *"Nothing's live right now: next F1 session is in …"*. Then Settings → Demo time → **Turn on** → Live → **● LIVE** card → Play → FanCode opens. *"Demo time is clearly labelled; Play still opens the real FanCode."*
10. **Close (10s):** *"One app, region intelligence, automatic VPN, and episode-level play with no clicks: beyond the original."*

Tip: pressing the tab you're already on (Home, Movies…) scrolls back to the top.

## If something fails
| Problem | Do this |
|---|---|
| A service shows a playback error | Make sure you opened the **signed** app in `dist/`. Otherwise switch to House on JioHotstar or Severance on Apple TV. |
| A service doesn't auto-start | Click Play on its page, then say "the automation is best-effort, since their sites change". |
| VPN won't connect | Press Cancel, show the Manual switch and the country menu instead. Services may also block VPNs; that's expected and the app says so. |
| No internet | Hotspot. If it's still down, play the backup recording. |
| Everything fails | Backup recording + walk through `CREDITS.md` and the code. |
