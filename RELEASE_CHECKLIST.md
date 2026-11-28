# Release checklist

The project tree has been cleaned for the next release. This is a publication checklist, not a claim that every target platform has been tested.

## Before publishing

- [x] Prepare v1.1.0 dated 2026-11-28 and align the changelog and version metadata.
- [ ] Refresh the four README previews if they no longer represent the current interface. Existing preview images were preserved.
- [ ] Add the author's portfolio and GitHub URLs when provided. The settings header currently contains intentionally disabled placeholders.
- [ ] Verify a clean manual installation following the README, including the elevated settings-loader helper. Never use a personal profile for installer tests.
- [x] Build a single-file offline Windows installer and test installation, upgrades, conflicts, and rollback using isolated temporary profiles and browser directories.
- [x] Test optional profile-local SF Pro installation, opt-out, font backups, font-component rollback, and one-time preference initialization. Validate all eight original font faces and render them in an isolated Firefox profile without installing Windows fonts.
- [ ] Verify the complete installer/UAC workflow on a clean Windows machine, including alternate administrator credentials and reopening Firefox. Automated transaction tests do not replace this check.
- [ ] Sign the installer if a trusted code-signing certificate is available; the current executable is unsigned.
- [ ] Verify Windows 10 before advertising it as tested. Local automation has used Windows 11 and Firefox 161.
- [ ] Open the actual Home customization panel and its wallpaper/widget subpanels in both appearances. Its colors and component tokens were checked in isolation, but the complete panel did not render in the isolated QA profile.
- [ ] Review rights and notices for bundled visual assets before public distribution. Preserve `LICENSE` and upstream attribution.
- [ ] Verify the owner's stated authorization covers redistribution of the supplied SF Pro files in the public Windows installer. Preserve Apple's original font license; the project MIT license does not relicense these fonts.
- [ ] Publish only runtime folders (`chrome`, `configuration`, optional `wallpapers`) and project documentation/previews. Never include Firefox profiles, design archives, backups, or local session state.

## Repeatable source checks

```powershell
node .\scripts\validate-project.mjs
node .\scripts\test-updates.mjs
node .\scripts\test-installer-font-choice.mjs
node .\scripts\test-font-assets.mjs
```

The validator reads the project only. It checks dependencies and source syntax; it cannot prove that Firefox's private interface remains compatible after a browser update.

Optional native updater QA: `node scripts/test-updates-firefox.mjs "<Firefox installation>/firefox.exe"`. This creates a disposable profile outside the project, makes one anonymous request to the official GitHub releases endpoint, and tests the real settings UI and a simulated newer-release notification. It needs the Golden Gate AutoConfig loader already installed and a free localhost port 2831. All screenshots and profile files remain in the printed QA directory; no personal profile is changed.

## Manual smoke test

Check light/dark/automatic appearance, SF Pro on/off, both window-control styles in restored/maximized windows, toolbar customization, native Back/Forward, downloads and the idle timer, profiles, bookmark folders/editor, permissions, passwords, selection/full-page translation, collapsed tab groups, and Firefox Home customization.

Cleanup did not change the personal Firefox profile. Local cleanup backups are stored outside this repository and must not be included in a release.

## Next feature requested by the owner

- [x] Implement manual update checks and optional daily GitHub release notifications in the Golden Gate menu. Automatic checks are opt-in, do not run in private-only sessions, and never install code.
- [x] Align `chrome/golden-gate/content/release.js`, the installer version and changelog for the v1.1.0 GitHub Release.
- [ ] Redesign the Firefox sidebar experience.
- [ ] Refresh the private browsing interface.
- [ ] Explore additional macOS-inspired features for Firefox.
