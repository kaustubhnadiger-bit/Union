# The Union: Universal Streaming Platform

A macOS desktop app prototype (Electron + castLabs Widevine). It puts your streaming services in one interface inspired by the Apple TV app: search, where-to-watch by country, "needs VPN" badges, seasons and episodes, Play with no clicks inside the app, and a Live Now section for sports.

Built for "Reverse Engineering: Beyond the Original" (ACE, Dept. of CSE, Ramaiah Institute of Technology, 30 Oct 2026).

**Status:** planning done; the app isn't built yet.

- Full plan: [streaming-hub-project-plan.md](streaming-hub-project-plan.md)
- Demo titles (checked against TMDB): [DEMO-TITLES.md](DEMO-TITLES.md)

## Secrets
API keys go in a local `.env` file, which is git-ignored and never committed. Copy `.env.example` to `.env` and fill it in.

This product uses the TMDB API but is not endorsed or certified by TMDB.
