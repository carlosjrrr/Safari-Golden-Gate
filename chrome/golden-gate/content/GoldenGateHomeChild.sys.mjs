/* Reflow Firefox's own shortcut/widget controls; never move React-owned nodes
 * or access history directly from content. Only our added nodes are removed.
 */
import { clockSnapshot } from "chrome://golden-gate/content/GoldenGateLockClock.sys.mjs";

export class GoldenGateHomeChild extends JSWindowActorChild {
  handleEvent(event) {
    if (event.type === "pagehide") { this.stopClock(); return; }
    if (event.type === "visibilitychange" || event.type === "focus") { this.updateClock(); return; }
    this.refresh();
  }

  async refresh() {
    const revision = this.revision = (this.revision || 0) + 1;
    try {
      const state = await this.sendQuery("GoldenGateHome:GetState");
      if (this.revision === revision) this.apply(state);
    } catch (_) { /* The document may have navigated or been discarded. */ }
  }

  receiveMessage(message) {
    if (message.name === "GoldenGateHome:ProfileChanged") {
      const hero = this.document.getElementById("gg-home-lock-screen");
      if (hero && this.state?.layout === "lock-screen" && this.state.showProfile !== false) this.loadLockProfile(hero);
      return;
    }
    if (message.name !== "GoldenGateHome:State") return;
    this.revision = (this.revision || 0) + 1;
    this.apply(message.data);
  }

  apply(state) {
    this.state = state;
    const root = this.document.documentElement;
    if (!root) return;
    // The master glass switch applies to native/default Home too, without
    // mounting custom sections, a clock or history observers for that layout.
    root.setAttribute("data-gg-home-scheme", state.dark ? "dark" : "light");
    root.setAttribute("data-gg-home-glass", state.glass ? "true" : "false");
    if (!["safari", "lock-screen"].includes(state.layout)) {
      this.stopClock();
      this.clockResize?.disconnect();
      this.clockResize = null;
      root.removeAttribute("data-golden-gate-home-layout");
      for (const name of ["data-gg-lock-size", "data-gg-lock-profile", "data-gg-lock-inline-shortcuts"]) root.removeAttribute(name);
      this.observer?.disconnect();
      this.observer = null;
      for (const node of this.document.querySelectorAll("[data-gg-home-added]")) node.remove();
      for (const node of this.document.querySelectorAll("[data-gg-home-shortcuts]")) node.removeAttribute("data-gg-home-shortcuts");
      for (const node of this.document.querySelectorAll("[data-gg-lock-shortcuts-path]")) node.removeAttribute("data-gg-lock-shortcuts-path");
      return;
    }
    root.setAttribute("data-golden-gate-home-layout", state.layout);
    root.setAttribute("data-gg-home-font", state.sfPro ? "sf-pro" : "system");
    root.setAttribute("data-gg-lock-size", ["small", "medium", "large"].includes(state.clockSize) ? state.clockSize : "small");
    root.setAttribute("data-gg-lock-profile", state.showProfile === false ? "false" : "true");
    root.setAttribute("data-gg-lock-inline-shortcuts", state.showProfile !== false && state.profileShortcuts ? "true" : "false");
    this.ensureSections(true);
    this.paintClockMasks();
    if (!this.observer) {
      this.observer = new this.contentWindow.MutationObserver(records => {
        // Clock/profile/recent-card updates cannot change Firefox's native
        // section structure. Do not rescan Home for our own text/image writes.
        if (records.every(record => record.target.closest?.("[data-gg-home-added]"))) return;
        if (this.frame) return;
        this.frame = this.contentWindow.requestAnimationFrame(() => { this.frame = 0; this.ensureSections(false); });
      });
      this.observer.observe(this.document.body || root, { childList: true, subtree: true });
    }
  }

  node(tag, className, text) {
    const node = this.document.createElementNS("http://www.w3.org/1999/xhtml", tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  ensureSections(update) {
    if (!["safari", "lock-screen"].includes(this.state?.layout)) return;
    const doc = this.document;
    const host = doc.querySelector("main.content-main, main.newtab-main");
    if (!host) return; // Firefox may still be mounting its native Home UI.
    this.ensureLockScreen(host, update);
    const list = doc.querySelector(".top-sites-list");
    if (list) {
      const shortcuts = list.closest(".top-sites, .ds-top-sites, section") || list.parentElement;
      shortcuts.setAttribute("data-gg-home-shortcuts", "true");
      // Flatten layout boxes only in the inline mode. React keeps ownership,
      // element identity, drag/drop and context-menu handlers of every shortcut.
      for (let parent = shortcuts.parentElement; parent && parent !== host && host.contains(parent); parent = parent.parentElement) {
        parent.setAttribute("data-gg-lock-shortcuts-path", "true");
      }
      if (!shortcuts.querySelector("h2, h3, .section-title")) {
        const heading = this.node("h2", "gg-home-heading", "Atalhos");
        heading.setAttribute("data-gg-home-added", "true");
        shortcuts.prepend(heading);
      }
    }
    let recent = doc.getElementById("gg-home-recent");
    if (!recent) {
      recent = this.node("section", "gg-home-recent");
      recent.id = "gg-home-recent";
      recent.setAttribute("data-gg-home-added", "true");
      recent.setAttribute("aria-labelledby", "gg-home-recent-title");
      const header = this.node("div", "gg-home-section-header");
      const title = this.node("h2", "gg-home-heading", "Vistos recentemente");
      title.id = "gg-home-recent-title";
      const history = this.node("button", "gg-home-history", "Ver histórico");
      history.type = "button";
      history.addEventListener("click", () => this.sendAsyncMessage("GoldenGateHome:History"));
      header.append(title, history);
      recent.append(header, this.node("div", "gg-home-recent-content"));
      host.append(recent);
      update = true;
    }
    // Respect Firefox's own widget switches instead of enabling them behind
    // the user's back. Explain an empty section using the native customizer.
    const hasWidgets = doc.querySelector(".widgets-container > *, .widgets-sidebar .widget-wrapper");
    let emptyWidgets = doc.getElementById("gg-home-widgets-empty");
    if (hasWidgets) emptyWidgets?.remove();
    else if (!emptyWidgets) {
      emptyWidgets = this.node("section", "gg-home-widgets-empty");
      emptyWidgets.id = "gg-home-widgets-empty";
      emptyWidgets.setAttribute("data-gg-home-added", "true");
      emptyWidgets.setAttribute("aria-labelledby", "gg-home-widgets-title");
      const title = this.node("h2", "gg-home-heading", "Widgets");
      title.id = "gg-home-widgets-title";
      const message = this.node("div", "gg-home-widgets-message");
      message.append(this.node("p", "", "Ative os widgets do Firefox em Personalizar para vê-los aqui."));
      const customize = this.node("button", "gg-home-customize", "Personalizar");
      customize.type = "button";
      customize.addEventListener("click", () => doc.querySelector(".open-customization-button, .prefs-button button")?.click());
      message.append(customize);
      emptyWidgets.append(title, message);
      host.append(emptyWidgets);
    }
    if (!update) return;
    const content = recent.querySelector(".gg-home-recent-content");
    content.replaceChildren();
    if (!this.state.items?.length) {
      content.append(this.node("p", "gg-home-empty", "Os sites que você visitar aparecerão aqui."));
      return;
    }
    const grid = this.node("ul", "gg-home-recent-grid");
    for (const item of this.state.items) {
      if (!/^https?:\/\//i.test(item.url)) continue;
      const li = this.node("li");
      const link = this.node("a", "gg-home-recent-link");
      link.href = item.url;
      link.title = item.title;
      const icon = this.node("span", "gg-home-recent-icon", item.host.charAt(0).toUpperCase());
      icon.setAttribute("aria-hidden", "true");
      const copy = this.node("span", "gg-home-recent-copy");
      copy.append(this.node("span", "gg-home-recent-title", item.title), this.node("span", "gg-home-recent-host", item.host));
      link.append(icon, copy);
      li.append(link);
      grid.append(li);
    }
    content.append(grid);
    this.loadRecentIcons(grid);
  }

  async loadRecentIcons(grid) {
    try {
      const icons = await this.sendQuery("GoldenGateHome:GetIcons");
      if (!grid.isConnected || !["safari", "lock-screen"].includes(this.state?.layout) || !Array.isArray(icons)) return;
      const sources = new Map(icons.map(icon => [icon.url, icon.src]));
      for (const link of grid.querySelectorAll(".gg-home-recent-link")) {
        const src = sources.get(link.href);
        if (!/^data:image\/(png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon|svg\+xml);base64,[A-Za-z0-9+/]+=*$/.test(src || "")) continue;
        const icon = link.querySelector(".gg-home-recent-icon");
        const image = this.node("img", "gg-home-recent-image");
        image.alt = "";
        image.width = image.height = 28;
        image.decoding = "async";
        image.referrerPolicy = "no-referrer";
        // Replace the letter only after successful decoding. A missing or
        // corrupt cached icon never exposes a broken-image placeholder.
        image.addEventListener("load", () => {
          if (grid.isConnected && icon.isConnected) icon.replaceChildren(image);
        }, { once: true });
        image.src = src;
      }
    } catch (_) { /* Navigation or missing cached icons leave the letters intact. */ }
  }

  ensureLockScreen(host, refreshProfile) {
    let hero = this.document.getElementById("gg-home-lock-screen");
    if (this.state.layout !== "lock-screen") {
      hero?.remove();
      this.stopClock();
      this.clockResize?.disconnect();
      this.clockResize = null;
      return;
    }
    if (!hero) {
      hero = this.node("section", "gg-lock-hero");
      hero.id = "gg-home-lock-screen";
      hero.setAttribute("data-gg-home-added", "true");
      hero.setAttribute("aria-label", "Relógio e perfil");
      const clock = this.node("div", "gg-lock-clock");
      const date = this.node("time", "gg-lock-date gg-lock-glass-text");
      date.id = "gg-lock-date";
      const time = this.node("time", "gg-lock-time gg-lock-glass-text");
      time.id = "gg-lock-time";
      time.setAttribute("role", "timer");
      time.setAttribute("aria-live", "off");
      clock.append(date, time);
      const profile = this.node("button", "gg-lock-profile");
      profile.type = "button";
      profile.setAttribute("aria-label", "Explorar seus atalhos, sites recentes e widgets");
      const avatar = this.node("span", "gg-lock-avatar");
      avatar.setAttribute("aria-hidden", "true");
      avatar.append(this.node("span", "gg-lock-avatar-placeholder"));
      const name = this.node("span", "gg-lock-name", "Seu Firefox");
      const hint = this.node("span", "gg-lock-hint", "Role para explorar");
      profile.append(avatar, name, hint);
      profile.addEventListener("click", () => {
        const target = (this.state.profileShortcuts ? null : this.document.querySelector("[data-gg-home-shortcuts]")) || this.document.getElementById("gg-home-recent");
        target?.scrollIntoView({ block: "start", behavior: this.contentWindow.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
      });
      hero.append(clock, profile);
      host.prepend(hero);
      this.clockResize?.disconnect();
      this.clockResize = new this.contentWindow.ResizeObserver(() => this.paintClockMasks());
      this.clockResize.observe(time);
      this.clockResize.observe(date);
      this.document.fonts.ready.then(() => { if (hero.isConnected) this.paintClockMasks(); });
      if (this.state.showProfile !== false) this.loadLockProfile(hero);
    } else if (refreshProfile && this.state.showProfile !== false) this.loadLockProfile(hero);
    hero.querySelector(".gg-lock-time").setAttribute("data-gg-clock-style", ["light", "bold", "rounded", "serif", "serif-bold"].includes(this.state.clockStyle) ? this.state.clockStyle : "serif-bold");
    hero.querySelector(".gg-lock-profile").hidden = this.state.showProfile === false;
    if (this.state.showProfile === false) this.profileRevision = (this.profileRevision || 0) + 1;
    if (!this.clockTimer) this.updateClock();
  }

  async loadLockProfile(hero) {
    if (this.state?.showProfile === false) return;
    const revision = this.profileRevision = (this.profileRevision || 0) + 1;
    try {
      const profile = await this.sendQuery("GoldenGateHome:GetProfile");
      if (this.profileRevision !== revision || !hero.isConnected || this.state?.layout !== "lock-screen" || this.state.showProfile === false || !profile) return;
      hero.querySelector(".gg-lock-name").textContent = profile.name || "Seu Firefox";
      const avatar = hero.querySelector(".gg-lock-avatar");
      avatar.replaceChildren(this.node("span", "gg-lock-avatar-placeholder"));
      if (!/^data:image\/(png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon|svg\+xml);base64,[A-Za-z0-9+/]+=*$/.test(profile.src || "")) return;
      const image = this.node("img", "gg-lock-avatar-image");
      image.alt = "";
      image.width = image.height = 72;
      image.referrerPolicy = "no-referrer";
      image.addEventListener("load", () => {
        if (this.profileRevision === revision && hero.isConnected) avatar.replaceChildren(image);
      }, { once: true });
      image.src = profile.src;
    } catch (_) { /* An unavailable local avatar keeps the neutral silhouette. */ }
  }

  updateClock() {
    this.stopClock();
    const time = this.document.getElementById("gg-lock-time");
    const date = this.document.getElementById("gg-lock-date");
    if (this.state?.layout !== "lock-screen" || !time || !date || this.document.hidden) return;
    const snapshot = clockSnapshot();
    const changed = time.textContent !== snapshot.time || date.textContent !== snapshot.date;
    if (time.textContent !== snapshot.time) time.textContent = snapshot.time;
    if (date.textContent !== snapshot.date) date.textContent = snapshot.date;
    time.dateTime = snapshot.time;
    date.dateTime = snapshot.day;
    time.dataset.epoch = String(snapshot.epoch);
    // Geometry/font/appearance changes have their own repaint hooks. The
    // seconds-only polling tick must not force layout or read computed styles.
    if (changed) this.paintClockMasks();
    // Read the computer's clock every tick, rather than incrementing an
    // internal counter. Clock edits, midnight and wake-up cannot accumulate drift.
    this.clockTimer = this.contentWindow.setTimeout(() => { this.clockTimer = 0; this.updateClock(); }, 1000);
  }

  paintClockMasks() {
    if (this.state?.layout !== "lock-screen" || !this.state.glass || this.document.hidden) return;
    const window = this.contentWindow;
    for (const id of ["gg-lock-time", "gg-lock-date"]) {
      const node = this.document.getElementById(id);
      if (!node?.firstChild || !node.textContent) continue;
      const style = window.getComputedStyle(node), rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      const key = [node.textContent, style.fontFamily, style.fontSize, style.fontWeight, style.letterSpacing, rect.width, rect.height, scale].join("|");
      if (node.ggMaskKey === key) continue;
      const canvas = this.node("canvas");
      canvas.width = Math.ceil(rect.width * scale);
      canvas.height = Math.ceil(rect.height * scale);
      const context = canvas.getContext("2d");
      context.scale(scale, scale);
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      context.fillStyle = "white";
      context.textBaseline = "alphabetic";
      const metrics = context.measureText(node.textContent);
      const ascent = metrics.fontBoundingBoxAscent ?? parseFloat(style.fontSize) * .8;
      const descent = metrics.fontBoundingBoxDescent ?? parseFloat(style.fontSize) * .2;
      // Range positions retain native tabular-number spacing and line breaks.
      // Rendering the glyphs once per text/font/size change keeps the glass
      // aligned without a new canvas/filter runtime on every clock tick.
      const range = this.document.createRange();
      const text = node.firstChild;
      for (let index = 0; index < text.length; index++) {
        range.setStart(text, index);range.setEnd(text, index + 1);
        const box = range.getBoundingClientRect(), character = text.data[index];
        // SF Pro's tabular-clock colon is a raised alternate unavailable to
        // Canvas 2D's font API. Keep the native colon instead of doubling it
        // with a lower punctuation glyph; the number masks stay unchanged.
        if (id === "gg-lock-time" && character === ":") continue;
        const width = context.measureText(character).width;
        const tracking = parseFloat(style.letterSpacing) || 0;
        const x = box.x - rect.x + (box.width - tracking - width) / 2;
        const y = box.y - rect.y + (box.height - ascent - descent) / 2 + ascent;
        context.fillText(character, x, y);
      }
      node.style.setProperty("--gg-lock-glyph-mask", `url("${canvas.toDataURL("image/png")}")`);
      node.setAttribute("data-gg-glyph-mask", "true");
      node.ggMaskKey = key;
    }
  }

  stopClock() {
    if (this.clockTimer) this.contentWindow.clearTimeout(this.clockTimer);
    this.clockTimer = 0;
  }

  didDestroy() {
    this.stopClock();
    this.clockResize?.disconnect();
    this.observer?.disconnect();
    if (this.frame) this.contentWindow.cancelAnimationFrame(this.frame);
  }
}
