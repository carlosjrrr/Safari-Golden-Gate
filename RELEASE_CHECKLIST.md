# Release checklist

Publication and verification history. Automated checks do not prove every target platform or future Firefox release.

## Version 2.1.0 — 2026-12-17

- [x] Align runtime, Windows installer assembly/manifest, manual guide and README package links to 2.1.0.
- [x] Validate 206 reachable files, including all 190 runtime chrome files, JS/module syntax, references and absence of personal paths in distributable sources. Video-authoring dependencies are excluded from theme validation and packages.
- [x] Pass 61 update-core checks, local/account profile identity, clock/timezone/visibility checks, optional font selection and all eight supplied font faces.
- [x] Rebuild the EXE with all 146 isolated installer checks, including upgrades, rollback and profile-local optional fonts. Test the manual loader's fresh/repeat installs, conflict detection, running-browser guard and rollback.
- [x] Recheck the real Firefox 162.0.1 interface on Windows 11: Horizon/Focus/Cupertino and Spotlight, 48 Split View cases, 12 private-window cases, all window-control styles/vertical tabs, native buttons, menu glass, panels/Library/PiP, Home/Lock Screen, context menus, close confirmations and the text-only VPN menu entry.
- [x] Exercise the native update UI with matching 2.1.0 and simulated newer metadata, enabled default and anonymous request options in a disposable profile.
- [x] Generate the matching manual ZIP and checksum manifest; compare every runtime payload file against the source and the publication worktree.
- [x] Pass 24 native adaptive-colour cases and an end-to-end run with signed ATBC 4.4.1, including light/dark page colours, opt-out, reset and extension removal.
- [x] Push the approved presentation and current runtime to the official main/presentation branches and publish stable v2.1.0 as latest.
- [x] Download the GitHub-hosted EXE, ZIP and manifest and verify their SHA-256 hashes and installer version 2.1.0.0. Verify that the unchanged 2.0.0 checker discovers actual published 2.1.0 metadata, respects opt-outs and notifies once per version; legacy transport was mocked.
- [x] Make a successful anonymous live GitHub request from isolated Firefox 162.0.1 and verify the native UI reports current version 2.1.0; also exercise its simulated newer-release notification.

Prepared artifacts: `Safari-Golden-Gate-Setup.exe` (37,072,384 bytes, SHA-256 `80f465ac55e595fc36619ac62b92b989b4adf883f32cca5aeac3f1dd2c4279bf`) and `Safari-Golden-Gate-v2.1.0-chrome.zip` (490,678 bytes, SHA-256 `9fd4c07d6d0358aa8c70937ba7f84365d4c5c2b5810165f07a7d150a843506ea`). Both contain runtime 2.1.0; media and authoring dependencies are not installer payloads. Personal profiles and Windows fonts were not modified.

Published on 2026-12-17: https://github.com/carlosjrrr/Safari-Golden-Gate/releases/tag/v2.1.0. The tag points to runtime source commit `518d30ffd12d5756b58e0b1ea75359c7b524767e`. The approved README, images and motion are now on main as well as the presentation branch linked from the store. Existing notifications discover the release at the next allowed daily/manual check; publication does not force a remote installation or override user opt-outs.

## Version 2.0.0 — release verification

- [x] Align runtime and installer source version metadata to 2.0.0; document the new defaults and signed-out profile fallback.
- [x] Test fresh-profile defaults, saved-choice preservation, native settings navigation, local identity fallback and clock behavior using isolated fixtures.
- [x] Rebuild the final 2.0.0 EXE; all 130 isolated installer transaction/UI checks passed, including upgrade, font opt-out, conflicts and failure recovery.
- [x] Generate the matching 2.0.0 manual ZIP and SHA-256 checksums; confirm embedded EXE runtime sources match the project.
- [x] Recheck native Home/Lock Screen, all clock faces and responsive modes, settings, toolbar, context menus, bookmarks, translation, native panels/Library/PiP and close confirmations in light/dark Firefox 161.0.1 on Windows 11.
- [x] Test the manual loader helper in temporary browser folders: fresh/repeat installs, foreign AutoConfig, running-browser rejection and partial-write rollback.
- [x] Validate references, JS/ES-module syntax, version consistency, update core (61 checks), optional font metadata, identity privacy and bounded idle-clock/avatar work.
- [x] Exercise the native update UI and newer-release notification with offline fixtures. The live GitHub request returned a rate-limit/error response; it is not counted as a successful live check.
- [ ] Repeat a successful live GitHub release check when the anonymous API limit permits it.
- [ ] Review final README previews, installer/UAC behavior and Windows compatibility before publication.
- [x] Owner authorized publishing version 2.0.0 to the official GitHub repository on 2026-12-04.
- [x] Published the stable v2.0.0 GitHub release on 2026-12-04, marked it latest, and downloaded/verified the EXE, manual ZIP and checksum manifest against their SHA-256 hashes.
- [x] Confirmed the unmodified 1.1.0 update core recognizes actual published 2.0.0 release metadata, notifies enabled users once and respects saved opt-outs. Metadata was fetched with the publishing CLI; the legacy client's transport was mocked, not a successful anonymous API test.
- [ ] Submit the updated store entry separately after approval; it is not part of this GitHub-only publication request.

### Cleanup and remaining release cautions

Published release: https://github.com/carlosjrrr/Safari-Golden-Gate/releases/tag/v2.0.0 (runtime source commit `e2d4a44c851c50282c4df75b9cd62489fcadc487`). Publication does not remotely activate notifications for existing installations: version 1.1 had them disabled by default. Enabled clients discover stable releases at their next daily check or via the manual check button; updates are not installed automatically. No FirefoxCSS store submission was made in this GitHub-only publication.

Six unreferenced presentation images and three obsolete 1.1.0 release artifacts were removed from the project (8,996,978 bytes), with recovery copies kept outside it. All 182 remaining chrome files are reachable. Optional wallpapers, tests, licenses and source files are intentional; screenshots, wallpaper libraries and test fixtures are not included in the EXE or manual ZIP. A dead cross-document CSS selector was also removed.

Calendar labels no longer create an Intl formatter every second; unchanged clock text no longer forces glyph geometry reads. Home skips its own content mutations, avatar streaming stops at 8 MiB, and native/default Home now honors the master glass switch. No personal Firefox theme files were modified during review, and no global Windows fonts, services, telemetry/debloat settings or personal browsing data were changed.

The EXE is unsigned. SF Pro is the main contributor to its download size and remains an optional extraction into the chosen profile, not a Windows font installation. Verify font redistribution authorization before public release. Windows 10, a clean-machine UAC run (including alternate-admin credentials), the full Home customizer, and future Firefox private-API compatibility are not proven by these automated checks. The Bold/Rounded clock presets prefer locally installed SF Pro Display/Rounded; the installer bundles Text only, so missing families use system fallbacks. The default serif clock uses Windows Georgia.

## Previous 1.1.0 release checks

- [x] Prepare v1.1.0 dated 2026-11-28 and align the changelog and version metadata.
- [ ] Refresh the current README GIF/feature image if they no longer represent the 2.0 interface. Unreferenced older previews were retired during the 2.0 review.
- [x] Add the supplied portfolio URL to the settings sidebar footer. No placeholder links remain in the settings header.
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
node .\scripts\test-home-profile.mjs
node .\scripts\test-lock-clock.mjs
node .\scripts\test-installer-font-choice.mjs
node .\scripts\test-font-assets.mjs
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\test-manual-loader.ps1
```

The validator reads the project only. It checks dependencies and source syntax; it cannot prove that Firefox's private interface remains compatible after a browser update.

Optional native updater QA: `node scripts/test-updates-firefox.mjs "<Firefox installation>/firefox.exe"`. This creates a disposable profile outside the project, makes one anonymous request to the official GitHub releases endpoint, and tests the real settings UI and a simulated newer-release notification. It needs the Golden Gate AutoConfig loader already installed and a free localhost port 2831. All screenshots and profile files remain in the printed QA directory; no personal profile is changed.

Append `--offline-fixture` to test that native UI without a live GitHub query. This does not prove API availability. Native interface regression modes are available in `test-toolbar-glass-firefox.mjs`; run them sequentially because they share localhost port 2832.

## Manual smoke test

Check light/dark/automatic appearance, SF Pro on/off, both window-control styles in restored/maximized windows, toolbar customization, native Back/Forward, downloads and the idle timer, profiles, bookmark folders/editor, permissions, passwords, selection/full-page translation, collapsed tab groups, and Firefox Home customization.

Cleanup did not change the personal Firefox profile. Local cleanup backups are stored outside this repository and must not be included in a release.

## Next feature requested by the owner

- [x] Implement manual update checks and daily GitHub release notifications in the Golden Gate menu. Version 2.0 enables checks by default; users can opt out. Checks do not run in private-only sessions and never install code.
- [x] Align `chrome/golden-gate/content/release.js`, the installer version and changelog for the v1.1.0 GitHub Release.
- [ ] Redesign the Firefox sidebar experience.
- [ ] Refresh the private browsing interface.
- [ ] Explore additional macOS-inspired features for Firefox.
