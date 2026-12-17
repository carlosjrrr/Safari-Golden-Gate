# Changelog

All notable changes to Safari Golden Gate are documented in this file.

## 2.1.0 — 2026-12-17

- Three interface arrangements: Horizon keeps the compact URL-and-tabs row; Focus hides the fixed URL bar; Cupertino places the URL and controls above a traditional tab row.
- Native Spotlight search in Focus and Cupertino. Ctrl+K matches Ctrl+L, selects the current page address, and keeps the search-engine picker above the open search panel.
- Compatibility with Adaptive Tab Bar Color: native extension palettes colour the toolbar, tabs and controls while preserving glass and appropriate contrast. Includes an independent opt-out.
- Added jr ligths alongside macOS and Windows window controls; restored title-bar controls with vertical tabs.
- Split View tabs share one capsule with a persistent divider; long tab titles clip cleanly without ellipses. Entering or leaving Split View no longer opens Spotlight unexpectedly.
- Private windows now have coherent light/dark colours across the toolbar, tabs, menus, native private start page and Spotlight, without changing standard windows.
- Firefox 162 updates: the VPN entry is placed above History in the main menu; native buttons and saved-password confirmations use the theme's visual treatment.
- Added an independent Liquid Glass switch for menus and pop-ups, alongside the existing right-click glass control.
- New presentation with the author's glass wordmark, a 20-second motion, original light/dark interface comparisons and an installer-first guide.
- The EXE and manual ZIP are built from the same 2.1.0 runtime, with matching SHA-256 checksums. Existing theme choices remain preserved when updating.

## 2.0.0 — 2026-12-04

- New installation defaults: Lock Screen with small bold serif time, profile and one shortcut row; SF Pro, Firefox appearance matching, macOS controls and menus, all Liquid Glass options, and update notifications enabled. The URL bar remains 218 px.
- Connected Firefox account identity takes priority; signed-out users see their local Firefox profile name and avatar. Missing identity or photos use a neutral fallback.
- Three native Home layouts, configurable Lock Screen sizes and clock faces, and a glass sidebar for theme settings with the author's portfolio link.
- Media and editable context-menu arrangements are now always part of macOS mode, without redundant per-content switches.
- Uniform lining numerals for both serif clocks, hidden shortcut scrollbar, and a seamless toolbar/content edge.
- Saved user choices remain unchanged when updating. Automatic update checks notify only; they never install code.
- Release review: removed obsolete presentation images/packages and a dead content selector. All remaining runtime files are reachable; optional wallpapers and development tests remain outside installer payloads.
- Reduced idle clock work: calendar labels are cached by local day/locale, glyph masks update only when displayed text or geometry changes, and Home ignores its own section mutations.
- Account-avatar streams are bounded even without a Content-Length header. The master Liquid Glass opt-out now also covers native/default Home.
- Manual loader installation now checks for running Firefox, links/junctions and differently named AutoConfig conflicts; atomic writes, unique backups and rollback protect existing configuration.
- Aligned the Windows manifest with 2.0.0 and strengthened module/version validation and reproducible manual packaging.

## 1.1.0 — 2026-11-28

- Added manual GitHub release checks and optional daily update notifications in the theme menu. Checks are anonymous, skip prereleases, and never execute or install remote code.
- Single-file offline Windows installer with a welcome screen, automatic profile discovery, backups, and optional profile-local SF Pro fonts.
- Redesigned README with an animated preview, current feature overview, and concise installation instructions.
- Light/dark appearance synchronized with Firefox, including menus and internal panels.
- A simplified theme settings page with SF Pro, Firefox appearance, and macOS/Windows window controls.
- Shared toolbar pills, consistent spacing, and native window-control alignment.
- Refined translation, bookmark, permissions, downloads, and profile menus.
- Downloads button hidden after three idle minutes while active downloads remain visible.
- Compact native tab groups and improved pinned-tab spacing.
- Theme styling for the Firefox Home customization panel.
- Release cleanup: removed inactive variants, obsolete shell installers, unused assets, old XBL scrollbar code, and local design/session artifacts from the distributable tree.
- Added a read-only dependency and source validator. Preserved the original license and attribution.

## 1.0.0 — 2026-10-14

The first public release of Safari Golden Gate.

### Highlights

- Compact, single-row navigation and tab layout.
- Reduced address bar with more room for visible tabs.
- Adaptive toolbar controls that reorganize when buttons are removed.
- macOS-inspired window controls aligned with the Firefox toolbar.
- Clear active-tab treatment, rounded tabs, and refined spacing.
- Consistent menus, context menus, pop-ups, and action buttons.
- Refined download, password, translation, Library, and Settings panels.
- Subtle icon animations with reduced-motion support.
- Liquid Glass styling for Firefox Home search, shortcuts, and widgets.
- Three optional wallpapers available through Firefox's native picker.

### Compatibility

- Firefox 158 or newer.
- Windows 10 and Windows 11.
- Firefox light theme only in this release.
