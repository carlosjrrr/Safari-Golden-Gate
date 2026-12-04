<!-- ==================== INTRODUCTION: OFFICIAL LOGO ==================== -->
<p align="center">
  <img src="assets/branding/safari-golden-gate-fox-v1.png" width="128" alt="Golden Gate fox logo with sunglasses and a laptop">
</p>

<!-- ==================== INTRODUCTION: THEME NAME ==================== -->
<h3 align="center">Safari Golden Gate</h3>

<!-- ==================== INTRODUCTION: MAIN TAGLINES ==================== -->

<h1 align="center">
  More room to explore.<br>
  More beauty in every detail.
</h1>

<br>

<!-- ==================== IMAGE 01: ANIMATED THEME DEMONSTRATION ==================== -->
<!-- 20px rounded corners are embedded in every GIF frame for GitHub compatibility. -->

<p align="center">
  <img
    src="assets/images/safari-golden-gate-home-demo-rounded-20.gif"
    alt="Animated demonstration of Safari Golden Gate in Firefox"
    width="100%">
</p>

<br>

<!-- ==================== INTRODUCTION: MAIN DESCRIPTION ==================== -->

<p align="left">
  A highly refined, premium CSS theme that transforms Firefox into an experience inspired by modern macOS Safari—preserving everything that makes Firefox powerful while bringing together functionality, beauty, and speed.
</p>

<br>

<!-- ==================== IMAGE 02: LIQUID GLASS, NAVIGATION AND THEME SETTINGS ==================== -->

<p align="center">
  <img
    src="assets/images/safari-golden-gate-features-v2.png"
    alt="Safari Golden Gate features: Liquid Glass, compact navigation, SF Pro, Firefox appearance, and macOS or Windows window controls"
    width="100%">
</p>

<br>

<!-- ==================== ABOUT THE PROJECT: ORIGIN AND INSPIRATION ==================== -->

<p align="left">
  This project was created to improve the look and feel of the Firefox interface.<br>
  It was inspired by the <a href="https://github.com/vinceliuice/WhiteSur-firefox-theme">WhiteSur Firefox Theme</a>.
</p>

<br>

<!-- ==================== HIGHLIGHT: DESIRE AND ADDITIONAL FEATURES ==================== -->

<h1 align="left">After this, the default just won't feel like enough.</h1>

<!-- ==================== LIST: ADDITIONAL FEATURES ==================== -->

- Consistent buttons throughout the interface.
- Cleaner Bookmarks, Library, and Settings views.
- Subtle animations that respect reduced-motion preferences.
- A stable, organized layout from the very first launch.

<br>

<!-- ==================== SECTION: COMPATIBILITY ==================== -->

<h1 align="left">Compatibility</h1>

<!-- ==================== CARD: COMPATIBILITY AT A GLANCE ==================== -->

| Firefox | Windows | Appearance |
|---|---|---|
| 161 and later | 10 and 11 | Light and dark |

Local checks use Firefox 161 on Windows 11. Windows 10 and future Firefox releases still need verification.

Have a feature in mind? [Share your suggestion](../../issues/new). More improvements are on the way.

<br>

<!-- ==================== SECTION: INSTALLATION ==================== -->
<h1 align="left">Installation</h1>

<!-- ==================== OPTION 01: AUTOMATIC INSTALLER ==================== -->
<h2 align="left">Your new Firefox. One installer.</h2>

[Download the Windows installer](https://github.com/carlosjrrr/Safari-Golden-Gate/releases/latest/download/Safari-Golden-Gate-Setup.exe) and let it install Safari Golden Gate automatically.

Close Firefox, open `Safari-Golden-Gate-Setup.exe`, click **Continuar**, choose your profile, and click **Instalar**. Approve the administrator prompt, then reopen Firefox. Your previous theme is backed up automatically.

<!-- ==================== OPTION 02: MANUAL INSTALLATION ==================== -->
<h2 align="left">Prefer to install manually?</h2>

1. Download and extract the [manual installation ZIP](https://github.com/carlosjrrr/Safari-Golden-Gate/releases/latest/download/Safari-Golden-Gate-v2.0.0-chrome.zip). In Firefox, open `about:support` → **Profile Folder** → **Open Folder**, then close Firefox.
2. Back up any existing `chrome` folder and `user.js`. Drag the project's `chrome` folder into your profile; the final path must be `chrome/userChrome.css`.
3. Copy `configuration/user.js` into the profile. If `user.js` already exists, merge the supplied preferences instead of replacing it.
4. For the theme menu and scripted features, run this command as administrator from the extracted project folder, then reopen Firefox:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\configuration\install-settings-windows.ps1
```

For manual installs, SF Pro is optional and must already be installed on your computer.

<!-- ==================== MANUAL SETUP: FIREFOX PREFERENCES ==================== -->
<h3 align="left">Enable theme support</h3>

For manual setup, open `about:config`, accept the warning, and set these values. The installer and supplied `user.js` already apply them.

| Preference | Value |
|---|---|
| `toolkit.legacyUserProfileCustomizations.stylesheets` | `true` |
| `browser.tabs.drawInTitlebar` | `true` |
| `browser.uidensity` | `0` |
| `browser.newtabpage.activity-stream.newtabWallpapers.enabled` | `true` |
| `browser.newtabpage.activity-stream.newtabWallpapers.customWallpaper.enabled` | `true` |
| `browser.newtabpage.activity-stream.newtabWallpapers.customWallpaper.library.enabled` | `true` |

The last three enable wallpaper options. Restart Firefox after changing preferences. Use `about:support` only to locate your profile folder.

<br>

<!-- ==================== SECTION: THEME MENU ==================== -->
<h1 align="left">Make it yours.</h1>

Open **Firefox menu → Safari Golden Gate** to customize your theme:

- **Use SF Pro:** switch between SF Pro and your original interface font.
- **Follow Firefox appearance:** match Firefox's light, dark, or automatic appearance.
- **Window controls:** choose macOS or Windows minimize, maximize, and close buttons.
- **Update notifications:** daily GitHub release checks are enabled by default. Turn them off or check manually whenever you prefer.

Version 2.0 starts with Lock Screen, a small bold serif clock, your profile and one row of shortcuts. SF Pro, Firefox appearance matching, macOS controls, Liquid Glass and macOS menus are enabled; the URL bar starts at 218 px. Without a Firefox account, Lock Screen uses your local profile name and avatar, or a neutral placeholder when unavailable. Existing saved choices are preserved.

Settings apply immediately and are saved for your profile. Updates are never installed automatically; **Check for updates** lets you open the new release and choose when to install it.

<br>

<!-- SUBHEADING: UNINSTALLING -->
<h2 align="left">How to uninstall</h2>

Close Firefox, remove the theme's `chrome` folder, and restore your previous `chrome` and `user.js` backups. Never delete your profile. For installer backups, follow `RESTORE.txt`; keep the shared loader if another profile uses Golden Gate. Reopen Firefox.

<br>

<!-- ==================== SECTION: SUGGESTIONS AND BUGS ==================== -->
<h1 align="left">Suggestions and bug reports</h1>

Found a bug or have an idea? [Open an Issue](../../issues/new). Your feedback helps shape our next updates.

<!-- ==================== ROADMAP: PLANNED IMPROVEMENTS ==================== -->
<h3 align="left">More to look forward to.</h3>

- A redesigned sidebar for those who browse with it.
- A refreshed private browsing experience.
- More macOS-inspired features for Firefox.

<br>

<!-- ==================== SECTION: SUPPORT THE PROJECT ==================== -->
<h1 align="left">Support the project</h1>

Enjoying Golden Gate? Give this repository a <img src="assets/icons/star.svg" width="18" height="18" alt=""> **Star**. A little support goes a long way.
