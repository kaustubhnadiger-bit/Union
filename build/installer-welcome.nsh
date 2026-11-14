; First screen of the Windows installer for test builds (-c.nsis.include=build/installer-welcome.nsh):
; what to do if Union won't open, like the "If Union won't open" note in the Mac DMG.
; The one-click installer shows a "licensePage" if one is defined; we use that slot for a welcome
; page instead (electron-builder skips it when updating an installed Union). Keep the text under
; ~900 characters (NSIS string limit).
!macro licensePage
  !define MUI_WELCOMEPAGE_TITLE "Installing Union"
  !define MUI_WELCOMEPAGE_TEXT "Click Next to install. Union adds a desktop shortcut and opens by itself.$\r$\n$\r$\nIf Union won't open:$\r$\n$\r$\n1.  Windows says $\"Windows protected your PC$\": click More info, then Run anyway. Windows shows this for new apps that aren't from the Microsoft Store.$\r$\n$\r$\n2.  Nothing happens: open the Start menu, type Union and open it from there.$\r$\n$\r$\n3.  Windows Security removed it: open Windows Security > Virus & threat protection > Protection history, pick Union and choose Allow (only because you know who sent it).$\r$\n$\r$\n4.  Still stuck: tell the person who sent it to you."
  !insertmacro MUI_PAGE_WELCOME
!macroend
