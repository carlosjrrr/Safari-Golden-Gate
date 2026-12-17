# Safox Golden Gate 2.1.0 — manual installation

This package contains the theme's `chrome` folder, required loader configuration, and project license. It does not include profiles, passwords, wallpapers, or SF Pro font files.

1. In Firefox, open `about:support`, then **Profile Folder > Open Folder**. Close Firefox completely.
2. Back up any existing `chrome` folder and `user.js`. Copy this package's `chrome` folder into your profile. The final path must be `chrome/userChrome.css`, not `chrome/chrome/userChrome.css`.
3. Copy `configuration/user.js` into your profile. If it already exists, merge only the supplied preferences instead of replacing your file. These enable CSS support and the theme layout.
4. From this extracted package, run the following in **Windows PowerShell as administrator** to enable the theme menu and scripted features:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\configuration\install-settings-windows.ps1
```

For a custom desktop Firefox installation, append `-FirefoxRoot "D:\Apps\Mozilla Firefox"`, replacing that example with your actual directory. The helper requires Firefox to be closed, rejects links/junctions and foreign AutoConfig loaders, and backs up existing loader files before applying changes. A failed write triggers rollback.

5. Reopen Firefox. Open **Firefox menu > Safari Golden Gate** for appearance, window controls, fonts, and optional update notifications. Manual SF Pro support uses fonts already installed on your computer.

To remove the theme, close Firefox, remove its `chrome` folder and restore your previous `chrome` and `user.js` backups. Never delete the entire profile. The AutoConfig loader is shared: keep it while another profile still uses Golden Gate.

Target: Firefox 161+, desktop Firefox on Windows 10/11. Release verification uses Firefox 162.0.1 on Windows 11. Other releases require verification. The Microsoft Store Firefox installer is not supported by the automatic EXE.

Project and support: https://github.com/carlosjrrr/Safari-Golden-Gate
