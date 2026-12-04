/* Privileged bridge for optional native Firefox Home layouts.
 * History/icons stay local. Only the connected account's own cached avatar
 * URL can be loaded for Lock Screen; never accept URLs from content.
 */
import { PlacesUtils } from "resource://gre/modules/PlacesUtils.sys.mjs";
import { PrivateBrowsingUtils } from "resource://gre/modules/PrivateBrowsingUtils.sys.mjs";
import { UIState } from "resource://services-sync/UIState.sys.mjs";

const actors = new Set();
const events = ["page-visited", "history-cleared", "page-removed", "page-title-changed", "favicon-changed"];
let watching = false, timer = null;
let appearanceKey = null;
const accountObserver = {
  observe() {
    for (const actor of actors) {
      try {
        if (actor.allowed() && homeLayout() === "lock-screen" && Services.prefs.getBoolPref("safari-golden-gate.home.lock-screen.show-profile", true)) actor.sendAsyncMessage("GoldenGateHome:ProfileChanged");
      } catch (_) { /* A document can disappear during account updates. */ }
    }
  },
};

function accountKey(state) {
  return JSON.stringify([state.status, state.uid || "", state.email || "", state.avatarURL || "", !!state.avatarIsDefault]);
}

async function readPortraitBlob(response) {
  // Content-Length can be absent or inaccurate. Stop streaming at the cap,
  // before allocating a potentially unbounded blob in the parent process.
  if (!response.body) return null;
  const reader = response.body.getReader(), chunks = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 8 * 1024 * 1024) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    return new Blob(chunks, { type: response.headers.get("content-type") || "" });
  } finally { reader.releaseLock(); }
}

async function portrait(blob, window) {
  if (!blob || blob.size > 8 * 1024 * 1024 || (blob.type && !/^image\/(png|jpeg|gif|webp)$/.test(blob.type))) return "";
  const bitmap = await window.createImageBitmap(blob);
  try {
    const canvas = window.document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
    canvas.width = canvas.height = 144;
    const edge = Math.min(bitmap.width, bitmap.height);
    canvas.getContext("2d").drawImage(bitmap, (bitmap.width - edge) / 2, (bitmap.height - edge) / 2, edge, edge, 0, 0, 144, 144);
    return canvas.toDataURL("image/png");
  } finally { bitmap.close(); }
}

function homeLayout() {
  const value = Services.prefs.getStringPref("safari-golden-gate.home.layout", "lock-screen");
  return ["default", "safari", "lock-screen"].includes(value) ? value : "lock-screen";
}

function encodedImage(rawData, mimeType) {
  if (!/^image\/(png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon|svg\+xml)$/.test(mimeType) ||
      !rawData?.length || rawData.length > 262144) return "";
  let binary = "";
  for (let offset = 0; offset < rawData.length; offset += 8192) {
    binary += String.fromCharCode(...rawData.slice(offset, offset + 8192));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

async function cachedIcon(url) {
  try {
    // Read Places' existing bytes only. Never fetch /favicon.ico or contact
    // third-party favicon services when rendering the start page.
    const { rawData, mimeType } = await PlacesUtils.favicons.getFaviconForPage(Services.io.newURI(url), 32);
    if (!/^image\/(png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon|svg\+xml)$/.test(mimeType) ||
        !rawData?.length || rawData.length > 65536) return null;
    return { url, src: encodedImage(rawData, mimeType) };
  } catch (_) { return null; } // Missing/expired icons keep their letter fallback.
}

function recentPages() {
  if (!Services.prefs.getBoolPref("places.history.enabled", true)) return [];
  const query = PlacesUtils.history.getNewQuery();
  const options = PlacesUtils.history.getNewQueryOptions();
  options.sortingMode = Ci.nsINavHistoryQueryOptions.SORT_BY_DATE_DESCENDING;
  options.resultType = Ci.nsINavHistoryQueryOptions.RESULTS_AS_URI;
  options.maxResults = 24;
  const root = PlacesUtils.history.executeQuery(query, options).root;
  const items = [];
  try {
    root.containerOpen = true;
    for (let index = 0; index < root.childCount && items.length < 8; index++) {
      const entry = root.getChild(index);
      if (!/^https?:\/\//i.test(entry.uri || "")) continue;
      const url = new URL(entry.uri);
      items.push({ url: url.href, host: url.hostname.replace(/^www\./, ""), title: entry.title || url.hostname });
    }
  } finally { root.containerOpen = false; }
  return items;
}

function changed() {
  // Batch visits/title changes, but history clearing/removal is still refreshed
  // promptly in every open Home page; no stale cached history is retained.
  if (timer) return;
  timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
  timer.initWithCallback(() => { timer = null; GoldenGateHomeParent.refreshAll(true); }, 100, Ci.nsITimer.TYPE_ONE_SHOT);
}

function syncHistoryListener() {
  const enabled = actors.size > 0 && homeLayout() !== "default";
  if (enabled === watching) return;
  if (enabled) {
    PlacesUtils.observers.addListener(events, changed);
    Services.obs.addObserver(accountObserver, UIState.ON_UPDATE);
  } else {
    PlacesUtils.observers.removeListener(events, changed);
    Services.obs.removeObserver(accountObserver, UIState.ON_UPDATE);
  }
  watching = enabled;
  if (!enabled) { timer?.cancel(); timer = null; }
}

export class GoldenGateHomeParent extends JSWindowActorParent {
  static refreshAll(force = false) {
    // URL-width drags and unrelated toolbar switches must not query history.
    const prefs = Services.prefs;
    const key = JSON.stringify([
      prefs.getStringPref("safari-golden-gate.home.layout", "lock-screen"),
      prefs.getStringPref("safari-golden-gate.home.lock-screen.clock-size", "small"),
      prefs.getStringPref("safari-golden-gate.home.lock-screen.clock-style", "serif-bold"),
      prefs.getBoolPref("safari-golden-gate.home.lock-screen.show-profile", true),
      prefs.getBoolPref("safari-golden-gate.home.lock-screen.profile-shortcuts", true),
      prefs.getBoolPref("safari-golden-gate.font.sf-pro", true),
      prefs.getBoolPref("safari-golden-gate.appearance.liquid-glass", true),
      prefs.getBoolPref("safari-golden-gate.appearance.follow-firefox", true),
      prefs.getIntPref("layout.css.prefers-color-scheme.content-override", 2),
      Services.appinfo.contentThemeDerivedColorSchemeIsDark,
    ]);
    if (!force && key === appearanceKey) return;
    appearanceKey = key;
    syncHistoryListener();
    let items;
    for (const actor of actors) {
      try {
        if (actor.allowed() && homeLayout() !== "default") items ??= recentPages();
        actor.sendAsyncMessage("GoldenGateHome:State", actor.state(items));
      }
      catch (_) { /* A tab can disappear between the enumeration and send. */ }
    }
  }

  allowed() {
    const browser = this.browsingContext.top.embedderElement;
    return this.browsingContext === this.browsingContext.top &&
      ["about:newtab", "about:home"].includes(this.manager.documentURI.spec) &&
      browser && !PrivateBrowsingUtils.isBrowserPrivate(browser);
  }

  state(recent) {
    if (!this.allowed()) { this.recentURLs = new Set(); return { layout: "default", items: [] }; }
    const prefs = Services.prefs;
    const layout = homeLayout();
    const choice = prefs.getIntPref("layout.css.prefers-color-scheme.content-override", 2);
    const dark = prefs.getBoolPref("safari-golden-gate.appearance.follow-firefox", true) &&
      (choice === 0 || (choice !== 1 && Services.appinfo.contentThemeDerivedColorSchemeIsDark));
    const items = layout !== "default" ? (recent ?? recentPages()) : [];
    this.recentURLs = new Set(items.map(item => item.url));
    return {
      layout, dark,
      clockStyle: ["light", "bold", "rounded", "serif", "serif-bold"].includes(prefs.getStringPref("safari-golden-gate.home.lock-screen.clock-style", "serif-bold"))
        ? prefs.getStringPref("safari-golden-gate.home.lock-screen.clock-style", "serif-bold") : "serif-bold",
      clockSize: ["small", "medium", "large"].includes(prefs.getStringPref("safari-golden-gate.home.lock-screen.clock-size", "small"))
        ? prefs.getStringPref("safari-golden-gate.home.lock-screen.clock-size", "small") : "small",
      showProfile: prefs.getBoolPref("safari-golden-gate.home.lock-screen.show-profile", true),
      profileShortcuts: prefs.getBoolPref("safari-golden-gate.home.lock-screen.profile-shortcuts", true),
      sfPro: prefs.getBoolPref("safari-golden-gate.font.sf-pro", true),
      glass: prefs.getBoolPref("safari-golden-gate.appearance.liquid-glass", true),
      items,
    };
  }

  async icons() {
    const enabled = () => this.allowed() && homeLayout() !== "default";
    if (!enabled()) return [];
    // Content cannot request arbitrary URLs: only the bounded list that this
    // actor has just issued to its own, non-private Home document is eligible.
    const icons = await Promise.all([...this.recentURLs || []].map(cachedIcon));
    if (!enabled()) return [];
    return icons.filter(icon => icon && this.recentURLs?.has(icon.url));
  }

  async profile() {
    const enabled = () => this.allowed() && homeLayout() === "lock-screen" && Services.prefs.getBoolPref("safari-golden-gate.home.lock-screen.show-profile", true);
    if (!enabled()) return null;
    let name = "Seu Firefox", src = "";
    // Same cached source and label preference as Firefox's account menu.
    // No token reads, sign-in attempts, account refreshes or uploads.
    let account;
    try { account = UIState.get(); } catch (_) { /* Account UI can be unavailable at startup. */ }
    account ||= { status: UIState.STATUS_NOT_CONFIGURED };
    if (account.status !== UIState.STATUS_NOT_CONFIGURED && (account.displayName || account.email)) {
      const key = accountKey(account);
      name = String(account.displayName || account.email).trim().slice(0, 160) || name;
      if (account.avatarURL && !account.avatarIsDefault) {
        if (this.accountPortrait?.key !== key) this.accountPortrait = { key, promise: this.loadAccountPortrait(account.avatarURL) };
        src = await this.accountPortrait.promise;
        if (!src && this.accountPortrait?.key === key) this.accountPortrait = null;
      } else this.accountPortrait = null;
      return enabled() && accountKey(UIState.get()) === key ? { name, src } : null;
    }
    this.accountPortrait = null;
    // Legacy profiles have no SelectableProfile/photo, but still have a native
    // profile name. Read only the running profile, never the OS account name,
    // another profile, or an internal directory name.
    try {
      const service = Cc["@mozilla.org/toolkit/profile-service;1"].getService(Ci.nsIToolkitProfileService);
      const running = Services.dirsvc.get("ProfD", Ci.nsIFile);
      const current = service.currentProfile;
      if (current?.rootDir?.equals(running) && current.name?.trim()) name = current.name.trim().slice(0, 80);
      else for (const profile of service.profiles) {
        if (profile.rootDir.equals(running)) {
          if (profile.name?.trim()) name = profile.name.trim().slice(0, 80);
          break;
        }
      }
    } catch (_) { /* An unregistered/manual -profile launch keeps the neutral name. */ }
    try {
      // Read only an already-initialized native profile. Never create a
      // profiles datastore, sign in, or download a Firefox Account avatar.
      const { SelectableProfileService } = ChromeUtils.importESModule("resource:///modules/profiles/SelectableProfileService.sys.mjs");
      const profile = SelectableProfileService.currentProfile;
      if (profile?.name?.trim()) name = profile.name.trim().slice(0, 80);
      if (profile?.hasCustomAvatar) {
        const file = await profile.getAvatarFile();
        src = await portrait(file, this.browsingContext.top.embedderElement.ownerDocument.defaultView);
      } else if (profile) {
        const uri = profile.getAvatarPath(80);
        if (/^chrome:\/\/browser\/content\/profiles\/assets\/[\w-]+\.svg$/.test(uri)) {
          const response = await fetch(uri);
          const svg = await response.text();
          // Native SVG avatars use context paint supplied by Firefox's UI.
          // Resolve those two colors before making a self-contained image,
          // otherwise both shapes can turn black outside the profile menu.
          const safeColor = (value, fallback) => /^(#[\da-f]{3,8}|rgba?\([\d.,% ]+\))$/i.test(value || "") ? value : fallback;
          const palette = profile.theme || {};
          const painted = svg.replaceAll("context-fill", safeColor(palette.themeBg, "#007aff"))
            .replaceAll("context-stroke", safeColor(palette.themeFg, "#fff"));
          src = encodedImage(new TextEncoder().encode(painted), "image/svg+xml");
        }
      }
    } catch (_) { /* A Firefox without selectable profiles keeps the placeholder. */ }
    return enabled() ? { name, src } : null;
  }

  async loadAccountPortrait(url) {
    const window = this.browsingContext.top.embedderElement.ownerDocument.defaultView;
    this.accountAbort?.abort();
    const abort = new AbortController();
    this.accountAbort = abort;
    const timeout = window.setTimeout(() => abort.abort(), 4000);
    try {
      // URL originates only from UIState, never an actor request or web page.
      // Inline cached images are also supported; file:/chrome:/javascript: are not.
      if (!/^https:\/\//i.test(url) && !/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+=*$/.test(url)) return "";
      const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", cache: "force-cache", signal: abort.signal });
      if (!response.ok || Number(response.headers.get("content-length")) > 8 * 1024 * 1024) return "";
      return await portrait(await readPortraitBlob(response), window);
    } catch (_) { return ""; } // Offline or invalid photos keep the account name.
    finally {
      window.clearTimeout(timeout);
      if (this.accountAbort === abort) this.accountAbort = null;
    }
  }

  receiveMessage(message) {
    if (!this.allowed()) return { layout: "default", items: [] };
    if (message.name === "GoldenGateHome:GetState") {
      actors.add(this);
      syncHistoryListener();
      return this.state();
    }
    if (message.name === "GoldenGateHome:GetIcons") return this.icons();
    if (message.name === "GoldenGateHome:GetProfile") return this.profile();
    if (message.name === "GoldenGateHome:History" && homeLayout() !== "default") {
      this.browsingContext.top.embedderElement.ownerDocument.defaultView.PlacesCommandHook.showPlacesOrganizer("History");
    }
    return null;
  }

  didDestroy() {
    this.accountAbort?.abort();
    actors.delete(this);
    syncHistoryListener();
  }
}
