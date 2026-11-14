; First screen of the Windows installer for test builds (npm run dist:friends on the windows
; branch adds -c.nsis.include=build/installer-welcome.nsh): how to install and set up Union.
; The one-click installer shows a "licensePage" if one is defined; we use that slot for a welcome
; page instead (electron-builder skips it when updating an installed Union). Keep the text under
; ~900 characters (NSIS string limit).
!macro licensePage
  !define MUI_WELCOMEPAGE_TITLE "Welcome to Union"
  !define MUI_WELCOMEPAGE_TEXT "Union puts Netflix, Prime Video, JioHotstar, Apple TV, SonyLIV and FanCode in one app.$\r$\n$\r$\nHow to set it up:$\r$\n$\r$\n1.  Click Next. Union installs by itself, adds a desktop shortcut and opens.$\r$\n$\r$\n2.  In Union's setup, pick the services you pay for and your country.$\r$\n$\r$\n3.  Log in to each service once, on its own official page inside Union. Union remembers it.$\r$\n$\r$\n4.  Optional: choose a VPN on the VPN page to watch titles from other countries.$\r$\n$\r$\nThis is a test version. If anything breaks, tell the person who sent it to you."
  !insertmacro MUI_PAGE_WELCOME
!macroend
