<!-- Presentation draft. The published README is intentionally unchanged.
     Original screenshots are preserved without edits; the new motion leads the video content.
     Feature and installation copy is being reviewed in this draft.
     This draft describes the current project, not a newly published release. -->

<br>

<p align="center">
  <img src="assets/readtest/safox-liquid-glass-lockup.png" width="760" alt="Safox em vidro líquido premium — imagem original fornecida pelo autor do projeto">
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readtest/hero-dark.svg">
  <img src="assets/readtest/hero-light.svg" width="100%" alt="Still Firefox. Nothing like before.">
</picture>

<p align="center">
  A macOS-inspired Firefox theme. Liquid Glass, thoughtful controls,<br>
  and a browser that feels a little more like you.
</p>

<p align="center">
  <a href="https://github.com/carlosjrrr/Safari-Golden-Gate/releases/latest/download/Safari-Golden-Gate-Setup.exe"><strong>Get Safox for Windows ↗</strong></a>
</p>

<br><br>

<!-- First video: the approved 20-second Safox motion.
     Local preview plays this MP4 inline. On publication, replace this linked
     poster with its GitHub-hosted attachment URL to enable GitHub's inline player. -->

[![Watch the Safox Golden Gate film — Liquid Glass, interfaces, Spotlight and home layouts](assets/readtest/safox-motion-poster.jpg)](assets/videos/safox-golden-gate-motion.mp4)

<br><br>

<p align="center"><sub>YOUR INTERFACE</sub></p>

<h2 align="center">One theme.<br>Three ways to see it.</h2>

<h3 align="center">Focus · Safari</h3>

<p align="center">
  <img src="assets/readtest/interface-focus-safari-light-dark.png" width="100%" alt="Focus interface without a fixed URL bar, with the Safari home layout. Original screenshots combined: light on the left, dark on the right.">
</p>

<br>

<h3 align="center">Horizon · Lock Screen</h3>

<p align="center">
  <img src="assets/readtest/interface-horizon-lock-light-dark.png" width="100%" alt="Horizon compact interface with its URL bar, with the Lock Screen clock and profile. Original screenshots combined: light on the left, dark on the right.">
</p>

<br>

<h3 align="center">Cupertino · Lock Screen &amp; Shortcuts</h3>

<p align="center">
  <img src="assets/readtest/interface-cupertino-lock-shortcuts-light-dark.png" width="100%" alt="Cupertino interface with the URL above the tabs, with the Lock Screen clock, shortcuts and profile. Original screenshots combined: light on the left, dark on the right.">
</p>

<br><br>

- SF Pro interface font.
- Three window control styles: macOS, Windows and jr ligths.
- Reorganized right-click menus with clearer actions and grouping.
- macOS-style menus and pop-ups.

<br><br>

<h2 align="center">Colour follows your curiosity.</h2>

<p align="center">
  Your toolbar takes on the colours of the page, while keeping the Golden Gate glass.<br>
  Works with <a href="https://addons.mozilla.org/en-US/firefox/addon/adaptive-tab-bar-colour/"><strong>Adaptive Tab Bar Color ↗</strong></a>.
</p>

<!-- Real toolbar crops from the project's end-to-end test with the signed
     ATBC extension installed in a disposable profile. No simulated palette. -->
<p align="center">
  <img src="assets/readtest/adaptive-colors-atbc.png" width="100%" alt="Actual Safox toolbars with Adaptive Tab Bar Color enabled: pale green from a light demo page, and deep blue from a dark demo page.">
</p>

<p align="center"><sub>Actual Firefox captures with ATBC on two local demo pages.</sub></p>

<p align="center">
  Install the extension, then enable <strong>Cores adaptativas (ATBC)</strong><br>
  in <strong>Safari Golden Gate → Aparência</strong>.
</p>

<br><br>

<h1 align="center">Make your everyday browser<br>feel extraordinary.</h1>

<p align="center">
  Keep the Firefox you love. Change the way it feels.
</p>

<h2 align="center">One app. Your new Firefox.</h2>

<p align="center">
  <a href="https://github.com/carlosjrrr/Safari-Golden-Gate/releases/latest/download/Safari-Golden-Gate-Setup.exe"><strong>Download the Windows installer (.exe) ↗</strong></a>
</p>

<p align="center">
  <strong>The recommended way to install or update Golden Gate.</strong><br>
  The app handles the theme files and required configuration for you.
</p>

1. Close Firefox and open the installer. Click **Continuar**.
2. Choose your Firefox profile and the optional SF Pro font. Click **Instalar** and approve the setup prompt.
3. Reopen Firefox. Customize everything in **Firefox menu → Safari Golden Gate**.

<br>

<details>
<summary>Prefer to install manually? Use the ZIP.</summary>

1. Download and extract the [manual package](https://github.com/carlosjrrr/Safari-Golden-Gate/releases/latest/download/Safari-Golden-Gate-v2.1.0-chrome.zip).
2. Open `about:support` → **Profile Folder → Open Folder**, then close Firefox.
3. Copy `chrome` into that profile. Copy `configuration/user.js`, or merge its preferences if your profile already has a `user.js`. The result must be `chrome/userChrome.css`.
4. From the extracted package, open **Windows PowerShell as administrator** and run the included setup for the theme menu and scripted features:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\configuration\install-settings-windows.ps1
```

Reopen Firefox. For SF Pro, manual installation uses fonts already installed on your computer.

[Full manual guide](installer/MANUAL-INSTALL.md)

</details>

<br><br>

<p align="center">
  Enjoying Safox? Give us a <img src="assets/icons/star.svg" width="18" height="18" alt="star"> <strong>Star</strong> on GitHub.<br>
  Found a bug? <a href="https://github.com/carlosjrrr/Safari-Golden-Gate/issues/new">Report it in Issues.</a>
</p>
