/* Safari Golden Gate settings. Loaded in the parent process by AutoConfig. */
(function () {
  "use strict";
  const Ci = Components.interfaces;
  const URL = "chrome://golden-gate/content/settings.xhtml";
  const PREFIX = "safari-golden-gate.";
  const APPEARANCE_PREF = "layout.css.prefers-color-scheme.content-override";

  // Apply the installer's typography choice once, not from user.js on every
  // startup. Later changes in the theme settings must remain persistent.
  try {
    const installationScope = {};
    Services.scriptloader.loadSubScript("chrome://golden-gate/content/installation.js", installationScope, "UTF-8");
    const choice = installationScope.GoldenGateInstallation;
    const applied = PREFIX + "font.installation-revision";
    if (choice && choice.revision && typeof choice.sfPro === "boolean" &&
        Services.prefs.getStringPref(applied, "") !== choice.revision) {
      Services.prefs.setBoolPref(PREFIX + "font.sf-pro", choice.sfPro);
      Services.prefs.setStringPref(applied, choice.revision);
    }
  } catch (error) {
    Components.utils.reportError(error);
  }

  // Every optional feature belongs here and is rendered by the same settings UI.
  const features = Object.freeze([
    Object.freeze({
      id: "update-notifications",
      preference: PREFIX + "updates.check-automatically",
      category: "updates",
      type: "toggle",
      title: "Avisar sobre atualizações",
      description: "Consulta o GitHub no máximo uma vez por dia e avisa quando há uma versão nova. Não instala automaticamente.",
      defaultValue: false,
      restartRequired: false,
    }),
    Object.freeze({
      id: "sf-pro",
      preference: PREFIX + "font.sf-pro",
      category: "appearance",
      type: "toggle",
      title: "Usar SF Pro",
      description: "A fonte da Apple na interface do Firefox. Desative para usar a fonte original do sistema.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "sf-sidebar",
      preference: PREFIX + "icons.sf-sidebar",
      category: "appearance",
      type: "toggle",
      title: "Ícone lateral SF Symbols",
      description: "Usa o símbolo de barra lateral da Apple. Apenas o ícone necessário faz parte do tema.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "controls-27",
      preference: PREFIX + "controls.golden-gate-27",
      category: "appearance",
      type: "toggle",
      title: "Botões de sinais",
      description: "Escolha o visual macOS ou os botões padrão do Windows para minimizar, maximizar e fechar.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "navigation-pill",
      preference: PREFIX + "navigation.pill",
      category: "appearance",
      type: "toggle",
      title: "Pílula de navegação",
      description: "Agrupa voltar e avançar em uma única pílula, com divisor central, no estilo Safari.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "round-toolbar-buttons",
      preference: PREFIX + "navigation.round-buttons",
      category: "appearance",
      type: "toggle",
      title: "Botões circulares de navegação",
      description: "Círculos individuais para recarregar e abrir a barra lateral, no mesmo acabamento da pílula de navegação.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "toolbar-action-pills",
      preference: PREFIX + "navigation.action-pills",
      category: "appearance",
      type: "toggle",
      title: "Pílulas dos atalhos da barra",
      description: "Nova aba em um círculo e downloads, perfil e extensões em uma pílula que acompanha os atalhos visíveis.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "menu-pill",
      preference: PREFIX + "navigation.menu-pill",
      category: "appearance",
      type: "toggle",
      title: "Menu discreto em pílula",
      description: "Três pontinhos em uma pílula individual. Desative para restaurar o ícone original de três linhas.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "menu-chevrons",
      preference: PREFIX + "icons.menu-chevrons",
      category: "appearance",
      type: "toggle",
      title: "Setas de menu no estilo macOS",
      description: "Chevrons arredondados nos submenus e em voltar/avançar dos menus. Desative para restaurar as setas originais.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "selection-translation-drag",
      preference: PREFIX + "translations.drag-selection-panel",
      category: "appearance",
      type: "toggle",
      title: "Mover popup de tradução",
      description: "Arraste o cabeçalho da tradução de texto selecionado para reposicionar o popup.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "follow-firefox-appearance",
      preference: PREFIX + "appearance.follow-firefox",
      category: "appearance",
      type: "toggle",
      title: "Seguir aparência do Firefox",
      description: "Acompanha Automático, Claro e Escuro nas configurações de aparência do Firefox. Desative para manter o tema claro.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "compact-tab-groups",
      preference: PREFIX + "tabs.compact-groups",
      category: "appearance",
      type: "toggle",
      title: "Recolher grupos ao sair",
      description: "Recolhe os grupos inativos. Clique no nome/ícone para expandir ou recolher; a aba ativa continua visível.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "idle-download-button",
      preference: PREFIX + "downloads.hide-when-idle",
      category: "appearance",
      type: "toggle",
      title: "Ocultar downloads após 3 minutos",
      description: "Recolhe o ícone após 3 minutos sem atividade. Downloads em andamento e o popup aberto mantêm o botão disponível.",
      defaultValue: true,
      restartRequired: false,
    }),
  ]);
  const defaults = Services.prefs.getDefaultBranch("");
  // Native XUL labels draw mnemonic underlines outside CSS. Disable their menu
  // access-key indicator before browser windows load; keep commands/ARIA intact.
  // This is a theme-scoped default, not a locked or persistent user preference.
  defaults.setIntPref("ui.key.menuAccessKey", 0);
  for (const feature of features) {
    defaults.setBoolPref(feature.preference, feature.defaultValue);
  }

  function read(id) {
    const feature = features.find(item => item.id === id);
    if (!feature) throw new Error("Unknown Golden Gate feature: " + id);
    return Services.prefs.getBoolPref(feature.preference, feature.defaultValue);
  }

  const updateScope = {};
  Services.scriptloader.loadSubScript("chrome://golden-gate/content/release.js", updateScope, "UTF-8");
  Services.scriptloader.loadSubScript("chrome://golden-gate/content/updates.js", updateScope, "UTF-8");
  const release = updateScope.GoldenGateRelease;
  function normalBrowserWindow() {
    const { PrivateBrowsingUtils } = ChromeUtils.importESModule("resource://gre/modules/PrivateBrowsingUtils.sys.mjs");
    const windows = Array.from(Services.wm.getEnumerator("navigator:browser"));
    return windows.reverse().find(window => !window.closed && window.gBrowser && !PrivateBrowsingUtils.isWindowPrivate(window)) || null;
  }
  function requestRelease(endpoint) {
    return new Promise((resolve, reject) => {
      const host = normalBrowserWindow() || Services.wm.getMostRecentWindow("navigator:browser");
      if (!host || host.closed) { reject(new Error("Abra uma janela do Firefox para verificar atualizações.")); return; }
      const xhr = new host.XMLHttpRequest({ mozAnon: true, mozSystem: true });
      xhr.mozBackgroundRequest = true;
      xhr.open("GET", endpoint, true);
      xhr.timeout = 10000;
      xhr.responseType = "text";
      xhr.channel.loadFlags |= Ci.nsIRequest.LOAD_ANONYMOUS | Ci.nsIRequest.LOAD_BYPASS_CACHE;
      xhr.setRequestHeader("Accept", "application/vnd.github+json");
      xhr.setRequestHeader("X-GitHub-Api-Version", "2026-03-10");
      let oversized = false;
      xhr.onprogress = event => {
        if (event.loaded > 1024 * 1024) { oversized = true; xhr.abort(); }
      };
      xhr.onload = () => resolve({ status: xhr.status, url: xhr.responseURL, text: xhr.responseText });
      xhr.onerror = () => reject(new Error("Falha na conexão com o GitHub. Tente novamente mais tarde."));
      xhr.ontimeout = () => reject(new Error("A consulta demorou demais. Tente novamente mais tarde."));
      xhr.onabort = () => reject(new Error(oversized ? "Resposta de atualização muito grande." : "Consulta cancelada."));
      xhr.send();
    });
  }
  function openUpdateRelease(window) {
    const url = updates.state.releaseUrl;
    if (!url || !window || window.closed) return;
    window.gBrowser.selectedTab = window.gBrowser.addTab(url, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
  }
  const updates = updateScope.GoldenGateUpdateCore.create({
    config: release,
    get: (name, fallback) => Services.prefs.getStringPref(PREFIX + "updates." + name, fallback),
    put: (name, value) => Services.prefs.setStringPref(PREFIX + "updates." + name, value),
    enabled: () => read("update-notifications"),
    online: () => !Services.io.offline,
    request: requestRelease,
    notify(info) {
      const window = normalBrowserWindow();
      if (!window?.PopupNotifications || !read("update-notifications")) return false;
      return !!window.PopupNotifications.show(window.gBrowser.selectedBrowser,
        "golden-gate-update", "Safari Golden Gate " + info.latestVersion + " está disponível.",
        "appMenu-button", { label: "Ver atualização", accessKey: "V", callback: () => openUpdateRelease(window) },
        [{ label: "Depois", accessKey: "D", callback() {} }],
        { persistent: false, removeOnDismissal: true });
    },
  });
  let automaticUpdateTimer = null;
  function scheduleUpdateChecks(reset = false) {
    if (automaticUpdateTimer && !reset) return;
    automaticUpdateTimer?.cancel();
    automaticUpdateTimer = null;
    if (!read("update-notifications")) return;
    const timer = Components.classes["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
    automaticUpdateTimer = timer;
    async function tick() {
      if (automaticUpdateTimer !== timer || !read("update-notifications")) return;
      try { if (normalBrowserWindow()) await updates.check({ automatic: true }); }
      catch (error) { Components.utils.reportError(error); }
      if (automaticUpdateTimer === timer && read("update-notifications"))
        timer.initWithCallback({ notify: tick }, 60 * 60 * 1000, Ci.nsITimer.TYPE_ONE_SHOT);
    }
    timer.initWithCallback({ notify: tick }, 30000, Ci.nsITimer.TYPE_ONE_SHOT);
  }
  const shutdownUpdates = {
    observe() {
      automaticUpdateTimer?.cancel(); automaticUpdateTimer = null;
      updates.destroy();
      Services.obs.removeObserver(shutdownUpdates, "quit-application");
    },
  };
  Services.obs.addObserver(shutdownUpdates, "quit-application");

  function isDark() {
    if (!read("follow-firefox-appearance")) return false;
    // Native Appearance picker: 0 = dark, 1 = light, 2 = automatic.
    // For automatic (and the legacy browser-theme value), let Firefox resolve
    // the system/browser theme. Do not use our own color-scheme as the input.
    const choice = Services.prefs.getIntPref(APPEARANCE_PREF, 2);
    if (choice === 0) return true;
    if (choice === 1) return false;
    return !!Services.appinfo.contentThemeDerivedColorSchemeIsDark;
  }

  function applyAppearance(window) {
    if (!window || window.closed || !window.document?.documentElement) return;
    const root = window.document.documentElement;
    if (read("sf-pro")) root.setAttribute("data-golden-gate-font", "sf-pro");
    else root.removeAttribute("data-golden-gate-font");
    if (read("sf-sidebar")) root.setAttribute("data-golden-gate-sidebar", "sf-symbols");
    else root.removeAttribute("data-golden-gate-sidebar");
    root.setAttribute("data-golden-gate-controls", read("controls-27") ? "27" : "windows");
    if (read("navigation-pill")) root.setAttribute("data-golden-gate-navigation", "pill");
    else root.removeAttribute("data-golden-gate-navigation");
    if (read("round-toolbar-buttons")) root.setAttribute("data-golden-gate-round-buttons", "true");
    else root.removeAttribute("data-golden-gate-round-buttons");
    if (read("toolbar-action-pills")) root.setAttribute("data-golden-gate-action-pills", "true");
    else root.removeAttribute("data-golden-gate-action-pills");
    if (read("menu-pill")) root.setAttribute("data-golden-gate-menu-pill", "true");
    else root.removeAttribute("data-golden-gate-menu-pill");
    if (read("menu-chevrons")) root.setAttribute("data-golden-gate-menu-chevrons", "macos");
    else root.removeAttribute("data-golden-gate-menu-chevrons");
    if (read("selection-translation-drag")) root.setAttribute("data-golden-gate-translation-drag", "true");
    else root.removeAttribute("data-golden-gate-translation-drag");
    if (isDark()) root.setAttribute("data-golden-gate-color-scheme", "dark");
    else root.removeAttribute("data-golden-gate-color-scheme");
    window.dispatchEvent(new window.Event("golden-gate-appearance-changed"));
  }

  function syncDarkContent() {
    // Register only the scoped internal-page sheet, never a global web override.
    const sheets = Components.classes["@mozilla.org/content/style-sheet-service;1"]
      .getService(Ci.nsIStyleSheetService);
    const uri = Services.io.newURI("chrome://golden-gate/content/dark-content.css");
    const registered = sheets.sheetRegistered(uri, sheets.USER_SHEET);
    if (isDark() && !registered) sheets.loadAndRegisterSheet(uri, sheets.USER_SHEET);
    else if (!isDark() && registered) sheets.unregisterSheet(uri, sheets.USER_SHEET);
  }

  function updateWindows() {
    try { syncDarkContent(); } catch (error) { Components.utils.reportError(error); }
    for (const window of Services.wm.getEnumerator(null)) applyAppearance(window);
  }

  const controller = Object.freeze({
    features,
    read,
    isDark,
    updates,
    openUpdateRelease,
    write(id, value) {
      const feature = features.find(item => item.id === id);
      if (!feature || typeof value !== "boolean") throw new Error("Invalid Golden Gate setting");
      Services.prefs.setBoolPref(feature.preference, value);
      Services.prefs.savePrefFile(null);
    },
    open(window) {
      const existing = Array.from(window.gBrowser.tabs).find(tab => tab.linkedBrowser.currentURI.spec === URL);
      window.gBrowser.selectedTab = existing || window.gBrowser.addTab(URL, {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      });
    },
  });

  function setupTranslationDragging(window) {
    const document = window.document;
    let drag = null;
    function finish() {
      if (!drag) return;
      const previous = drag;
      drag = null;
      previous.panel.removeAttribute("data-golden-gate-dragging");
      try {
        if (previous.header.hasPointerCapture?.(previous.id)) {
          previous.header.releasePointerCapture(previous.id);
        }
      } catch (_) { /* The panel may already have closed. */ }
    }
    window.addEventListener("pointerdown", event => {
      if (event.button !== 0 || !read("selection-translation-drag")) return;
      const header = event.target.closest?.("#select-translations-panel-header-row");
      if (!header || event.target.closest("button, toolbarbutton, input, textarea, menulist, select, a")) return;
      const panel = document.getElementById("select-translations-panel");
      if (!panel || panel.state !== "open" || typeof panel.moveTo !== "function") return;
      finish();
      const rect = typeof panel.getOuterScreenRect === "function"
        ? panel.getOuterScreenRect() : panel.getBoundingClientRect();
      const nativeRect = typeof panel.getOuterScreenRect === "function";
      drag = { panel, header, id: event.pointerId, pointerX: event.screenX, pointerY: event.screenY,
        x: rect.x + (nativeRect ? 0 : window.mozInnerScreenX),
        y: rect.y + (nativeRect ? 0 : window.mozInnerScreenY) };
      panel.setAttribute("data-golden-gate-dragging", "true");
      try { header.setPointerCapture?.(event.pointerId); } catch (_) { /* Native popup still receives mouse events. */ }
      event.preventDefault();
      event.stopPropagation();
    }, true);
    window.addEventListener("pointermove", event => {
      if (!drag || event.pointerId !== drag.id) return;
      if (!(event.buttons & 1) || !read("selection-translation-drag")) { finish(); return; }
      drag.panel.moveTo(Math.round(drag.x + event.screenX - drag.pointerX),
        Math.round(drag.y + event.screenY - drag.pointerY));
      event.preventDefault();
    }, true);
    window.addEventListener("pointerup", finish, true);
    window.addEventListener("pointercancel", finish, true);
    window.addEventListener("blur", finish);
    window.addEventListener("unload", finish, { once: true });
    window.addEventListener("golden-gate-appearance-changed", () => {
      if (!read("selection-translation-drag")) finish();
    });
    document.addEventListener("popuphidden", event => {
      if (event.target.id === "select-translations-panel") finish();
    }, true);
  }

  function setupCompactTabGroups(window) {
    const tabs = window.gBrowser.tabContainer;
    if (!tabs?.addEventListener) return;
    let frame = 0;
    function foldInactive() {
      if (window.closed || !read("compact-tab-groups")) return;
      const selectedGroup = window.gBrowser.selectedTab?.group;
      for (const group of tabs.querySelectorAll("tab-group")) {
        if (group !== selectedGroup && !group.hasAttribute("movingtabgroup") &&
            !group.tabs.some(tab => tab.multiselected)) group.collapsed = true;
      }
    }
    function scheduleFold() {
      if (frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; foldInactive(); });
    }
    tabs.addEventListener("TabSelect", () => {
      if (!read("compact-tab-groups")) return;
      const group = window.gBrowser.selectedTab?.group;
      if (group) group.collapsed = false;
      scheduleFold();
    });
    tabs.addEventListener("TabGroupCreate", scheduleFold);
    // Firefox toggles clicks on the label itself; extend that hit target to
    // the surrounding label padding without double-toggling native clicks.
    tabs.addEventListener("click", event => {
      if (event.button !== 0 || !read("compact-tab-groups")) return;
      const container = event.target.closest?.(".tab-group-label-container, .tab-group-overflow-count-container");
      if (!container || event.target.closest(".tab-group-label, .tab-group-overflow-count")) return;
      const group = container.closest("tab-group");
      if (!group) return;
      group.collapsed = !group.collapsed;
      event.preventDefault();
      event.stopPropagation();
    }, true);
    window.addEventListener("golden-gate-appearance-changed", scheduleFold);
    window.addEventListener("unload", () => {
      if (frame) window.cancelAnimationFrame(frame);
    }, { once: true });
    scheduleFold();
  }

  async function setupIdleDownloads(window) {
    if (!window.gBrowser?.tabContainer) return;
    const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
    const { PrivateBrowsingUtils } = ChromeUtils.importESModule("resource://gre/modules/PrivateBrowsingUtils.sys.mjs");
    const document = window.document;
    const downloads = new Set();
    const timeout = 3 * 60 * 1000;
    let timer = 0, list = null, loading = true, alive = true;
    const button = () => document.getElementById("downloads-button");
    function clearTimer() {
      if (timer) window.clearTimeout(timer);
      timer = 0;
    }
    function busy() {
      const popup = document.getElementById("downloadsPanel");
      return Array.from(downloads).some(download => !download.stopped) ||
        popup?.state === "open" || popup?.state === "showing" ||
        document.documentElement.hasAttribute("customizing") ||
        !!button()?.matches(":hover, :focus-within");
    }
    function expire() {
      timer = 0;
      if (!alive || !read("idle-download-button")) return;
      if (busy()) { reset(); return; }
      const element = button();
      if (element && !element.hidden) element.setAttribute("data-golden-gate-idle-hidden", "true");
    }
    function reset(show = false) {
      clearTimer();
      if (show || !read("idle-download-button")) button()?.removeAttribute("data-golden-gate-idle-hidden");
      if (alive && read("idle-download-button")) timer = window.setTimeout(expire, timeout);
    }
    const view = {
      onDownloadAdded(download) { downloads.add(download); if (!loading) reset(true); },
      onDownloadChanged() { if (!loading) reset(true); },
      onDownloadRemoved(download) { downloads.delete(download); reset(); },
    };
    document.addEventListener("popupshowing", event => {
      if (event.target.id === "downloadsPanel") reset(true);
    }, true);
    document.addEventListener("popuphidden", event => {
      if (event.target.id === "downloadsPanel") reset();
    }, true);
    const onInteraction = event => {
      if (event.target.closest?.("#downloads-button, #downloadsPanel")) reset();
    };
    for (const type of ["pointerover", "pointerout", "pointerdown", "keydown"]) {
      document.addEventListener(type, onInteraction, true);
    }
    window.addEventListener("golden-gate-appearance-changed", () => reset());
    window.addEventListener("beforecustomization", () => reset(true));
    window.addEventListener("aftercustomization", () => reset());
    window.addEventListener("unload", () => {
      alive = false;
      clearTimer();
      list?.removeView(view);
    }, { once: true });
    list = await Downloads.getList(PrivateBrowsingUtils.isWindowPrivate(window) ? Downloads.PRIVATE : Downloads.PUBLIC);
    if (!alive) return;
    list.addView(view);
    loading = false;
    reset();
  }

  const attachedWindows = new WeakSet();
  function addMenu(window) {
    if (window.closed || !window.gBrowser) return;
    const document = window.document;
    window.SafariGoldenGate = controller;
    applyAppearance(window);
    if (!attachedWindows.has(window)) {
      attachedWindows.add(window);
      scheduleUpdateChecks();
      setupTranslationDragging(window);
      setupCompactTabGroups(window);
      setupIdleDownloads(window).catch(error => Components.utils.reportError(error));
      const nav = document.getElementById("nav-bar");
      if (nav) {
        let pendingFrame = 0;
        const alignControls = () => {
          if (pendingFrame) return;
          pendingFrame = window.requestAnimationFrame(() => {
            pendingFrame = 0;
            const box = nav.getBoundingClientRect();
            document.documentElement.style.setProperty("--golden-gate-control-center-y", (box.y + box.height / 2) + "px");
            const root = document.documentElement;
            const toolbox = document.getElementById("navigator-toolbox");
            const url = document.getElementById("urlbar-container");
            const toolbar = document.getElementById("TabsToolbar");
            const tabs = document.getElementById("tabbrowser-tabs");
            if (toolbox && url && toolbar && tabs &&
                !root.hasAttribute("customizing") && tabs.getAttribute("orient") !== "vertical") {
              const urlBox = url.getBoundingClientRect();
              if (urlBox.width > 0) {
                const toolbarBox = toolbar.getBoundingClientRect();
                // Account for the first tab's own margin, not just the toolbar box.
                // Ignore off-screen tabs when the strip is scrolled.
                const first = Array.from(tabs.querySelectorAll(".tab-background")).find(item => {
                  const rect = item.getBoundingClientRect();
                  return rect.width > 0 && rect.left >= toolbarBox.left && rect.left - toolbarBox.left < 32;
                });
                const inset = first ? first.getBoundingClientRect().left - toolbarBox.left : 0;
                const gap = parseFloat(window.getComputedStyle(root).getPropertyValue("--gg-pill-group-gap")) || 6;
                const left = urlBox.right - toolbox.getBoundingClientRect().left + gap - inset;
                root.style.setProperty("--golden-gate-measured-tabs-left", left + "px");
              }
            } else {
              root.style.removeProperty("--golden-gate-measured-tabs-left");
            }
          });
        };
        const observer = new window.ResizeObserver(alignControls);
        observer.observe(nav);
        for (const id of ["urlbar-container", "sidebar-button", "back-button", "forward-button", "stop-reload-button"]) {
          const element = document.getElementById(id);
          if (element) observer.observe(element);
        }
        const layoutObserver = new window.MutationObserver(alignControls);
        layoutObserver.observe(nav, { childList: true, subtree: true, attributes: true,
          attributeFilter: ["hidden", "collapsed", "overflowedItem"] });
        window.addEventListener("golden-gate-appearance-changed", alignControls);
        window.addEventListener("aftercustomization", alignControls);
        window.addEventListener("resize", alignControls);
        window.addEventListener("sizemodechange", alignControls);
        window.addEventListener("unload", () => {
          observer.disconnect();
          layoutObserver.disconnect();
          if (pendingFrame) window.cancelAnimationFrame(pendingFrame);
        }, { once: true });
        alignControls();
      }
      // Firefox builds the application-menu contents on first opening.
      document.addEventListener("popupshowing", event => {
        if (event.target.id === "appMenu-popup") addMenu(window);
      }, true);
    }
    if (document.getElementById("golden-gate-settings-button")) return;
    const settings = document.getElementById("appMenu-settings-button");
    if (!settings) return;
    const button = document.createXULElement("toolbarbutton");
    button.id = "golden-gate-settings-button";
    button.className = "subviewbutton subviewbutton-nav";
    button.setAttribute("label", "Safari Golden Gate");
    button.setAttribute("tooltiptext", "Aparência e funções do tema");
    button.addEventListener("command", () => {
      window.PanelUI.hide();
      controller.open(window);
    });
    settings.before(button);
  }

  const preferenceObserver = {
    observe(subject, topic, name) {
      if (name === PREFIX + "updates.check-automatically") scheduleUpdateChecks(true);
      // Check timestamps are not appearance changes; avoid relayout on each.
      if (!name.startsWith(PREFIX + "updates.")) updateWindows();
    },
  };
  Services.prefs.addObserver(PREFIX, preferenceObserver);
  Services.prefs.addObserver(APPEARANCE_PREF, preferenceObserver);
  const systemAppearanceObserver = {
    observe() { Services.tm.dispatchToMainThread(updateWindows); },
  };
  Services.obs.addObserver(systemAppearanceObserver, "look-and-feel-changed");
  // The Library can paint before window.load. Apply the palette as soon as
  // its root exists, before its header gets its first rendered frame.
  const startupObserver = {
    observe(window) { addMenu(window); },
  };
  Services.obs.addObserver(startupObserver, "browser-delayed-startup-finished");
  const windowObserver = {
    observe(window) {
      window.addEventListener("load", () => applyAppearance(window), { once: true });
    },
  };
  Services.ww.registerNotification(windowObserver);
  for (const window of Services.wm.getEnumerator("navigator:browser")) {
    if (window.gBrowserInit?.delayedStartupFinished) addMenu(window);
  }
  updateWindows();
})();
