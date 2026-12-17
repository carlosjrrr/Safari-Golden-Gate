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
      id: "adaptive-colors",
      preference: PREFIX + "appearance.adaptive-colors",
      category: "appearance",
      type: "toggle",
      title: "Cores adaptativas (ATBC)",
      description: "Permite que a Adaptive Tab Bar Colour pinte a barra, as abas e os controles, mantendo o Liquid Glass.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "interface-layout",
      preference: PREFIX + "interface.layout",
      category: "interface",
      type: "choice",
      control: "interface-cards",
      title: "Estilo da interface",
      description: "Escolha entre uma barra compacta ou a disposição tradicional do Safari.",
      defaultValue: "horizon",
      options: Object.freeze([
        Object.freeze({ value: "horizon", label: "Horizon", description: "Compacta: controles, endereço e guias na mesma linha." }),
        Object.freeze({ value: "focus", label: "Focus", description: "Compacta sem URL fixa. Pesquise pelo Spotlight com Ctrl+K." }),
        Object.freeze({ value: "cupertino", label: "Cupertino", description: "Safari tradicional: controles e URL em cima, guias embaixo. Spotlight pelos atalhos." }),
      ]),
      restartRequired: false,
    }),
    Object.freeze({
      id: "home-layout",
      preference: PREFIX + "home.layout",
      category: "home",
      type: "choice",
      title: "Tipo de tela inicial",
      description: "Escolha o visual da sua tela inicial.",
      defaultValue: "lock-screen",
      options: Object.freeze([
        Object.freeze({
          value: "default",
          label: "Padrão",
          description: "A tela atual do Firefox, com o visual do Golden Gate.",
          preview: "chrome://golden-gate/content/previews/home-default.png",
        }),
        Object.freeze({
          value: "safari",
          label: "Safari",
          description: "Atalhos no topo, sites vistos recentemente e widgets do Firefox abaixo.",
          preview: "chrome://golden-gate/content/previews/home-safari.svg",
        }),
        Object.freeze({
          value: "lock-screen",
          label: "Lock Screen",
          description: "Data e hora do computador, perfil do Firefox e seus sites ao rolar.",
          preview: "chrome://golden-gate/content/previews/home-lock-screen.svg",
        }),
      ]),
      restartRequired: false,
    }),
    Object.freeze({
      id: "lock-clock-size",
      preference: PREFIX + "home.lock-screen.clock-size",
      category: "lock",
      type: "choice",
      title: "Tamanho da hora e da data",
      defaultValue: "small",
      options: Object.freeze([
        Object.freeze({ value: "small", label: "Pequeno" }),
        Object.freeze({ value: "medium", label: "Médio" }),
        Object.freeze({ value: "large", label: "Grande" }),
      ]),
      restartRequired: false,
    }),
    Object.freeze({
      id: "lock-clock-style",
      preference: PREFIX + "home.lock-screen.clock-style",
      category: "lock",
      type: "choice",
      title: "Fonte do relógio",
      defaultValue: "serif-bold",
      options: Object.freeze([
        Object.freeze({ value: "light", label: "Leve" }),
        Object.freeze({ value: "bold", label: "SF Pro Bold" }),
        Object.freeze({ value: "rounded", label: "Arredondada" }),
        Object.freeze({ value: "serif", label: "Serifada" }),
        Object.freeze({ value: "serif-bold", label: "Serifada Bold" }),
      ]),
      restartRequired: false,
    }),
    Object.freeze({
      id: "lock-show-profile",
      preference: PREFIX + "home.lock-screen.show-profile",
      category: "lock",
      type: "toggle",
      title: "Mostrar perfil",
      description: "Sem o perfil, os atalhos e os recentes ficam logo abaixo do relógio.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "lock-profile-shortcuts",
      preference: PREFIX + "home.lock-screen.profile-shortcuts",
      category: "lock",
      type: "toggle",
      title: "Mostrar perfil e atalhos",
      description: "Uma linha de atalhos entre o relógio e o perfil. Recentes e widgets ficam abaixo.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "urlbar-width",
      preference: PREFIX + "appearance.urlbar-width",
      category: "appearance",
      type: "range",
      title: "Largura da barra de URL",
      description: "Ajuste o espaço da pesquisa. Padrão: 218 px.",
      defaultValue: 218,
      min: 160,
      max: 420,
      step: 2,
      restartRequired: false,
    }),
    Object.freeze({
      id: "liquid-glass",
      preference: PREFIX + "appearance.liquid-glass",
      category: "glass",
      type: "toggle",
      title: "Usar Liquid Glass",
      description: "Ativa o vidro nas áreas escolhidas abaixo, nos modos claro e escuro.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "liquid-glass-url",
      preference: PREFIX + "appearance.liquid-glass.url",
      category: "glass",
      type: "toggle",
      title: "Barra de pesquisa e URL",
      description: "Aplica o vidro ao campo de endereço e pesquisa.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "liquid-glass-buttons",
      preference: PREFIX + "appearance.liquid-glass.buttons",
      category: "glass",
      type: "toggle",
      title: "Botões da barra",
      description: "Aplica o vidro aos botões de navegação, nova aba, atalhos e menu.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "liquid-glass-tabs",
      preference: PREFIX + "appearance.liquid-glass.tabs",
      category: "glass",
      type: "toggle",
      title: "Barras das janelas e abas",
      description: "Aplica o vidro aos cards das abas abertas na barra superior.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "liquid-glass-context-menu",
      preference: PREFIX + "appearance.liquid-glass.context-menu",
      category: "context",
      type: "toggle",
      title: "Liquid Glass no clique direito",
      description: "Vidro e transparência no menu e nos atalhos. Desativar mantém o estilo macOS.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "liquid-glass-menus",
      preference: PREFIX + "appearance.liquid-glass.menus",
      category: "context",
      type: "toggle",
      title: "Liquid Glass nos menus e pop-ups",
      description: "Vidro nos menus e painéis do tema. Desative para usar fundos opacos, sem mudar o clique direito.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "context-macos",
      preference: PREFIX + "context.macos",
      category: "context",
      type: "toggle",
      title: "Estilo do clique direito",
      description: "Tradicional mantém as opções originais. macOS permite personalizar abaixo.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "context-pill",
      preference: PREFIX + "context.page.pill",
      category: "context-page",
      type: "toggle",
      title: "Pílula de opções",
      description: "Mostra os atalhos de voltar, avançar, recarregar e favoritar.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "context-hide-accessibility",
      preference: PREFIX + "context.page.hide-accessibility",
      category: "context-page",
      type: "toggle",
      title: "Ocultar inspeção de acessibilidade",
      description: "Remove “Inspecionar propriedades de acessibilidade” da área vazia.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "context-selection",
      preference: PREFIX + "context.selection.simplify",
      category: "context-selection",
      type: "toggle",
      title: "Simplificar o menu de texto selecionado",
      description: "Agrupa ações de links e mantém copiar, selecionar tudo, pesquisar e traduzir, quando disponíveis.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "menu-animation",
      preference: PREFIX + "navigation.menu-animation",
      category: "context",
      type: "toggle",
      title: "Animação do menu de três pontinhos",
      description: "Expande o menu a partir do botão, no estilo Glisse. Respeita movimento reduzido.",
      defaultValue: true,
      restartRequired: false,
    }),
    Object.freeze({
      id: "update-notifications",
      preference: PREFIX + "updates.check-automatically",
      category: "updates",
      type: "toggle",
      title: "Avisar sobre atualizações",
      description: "Consulta o GitHub no máximo uma vez por dia e avisa quando há uma versão nova. Não instala automaticamente.",
      defaultValue: true,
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
      preference: PREFIX + "controls.style",
      legacyBooleanPreference: PREFIX + "controls.golden-gate-27",
      category: "appearance",
      type: "choice",
      control: "select",
      title: "Botões de sinais",
      description: "Escolha macOS, Windows ou jr ligths para minimizar, maximizar e fechar.",
      defaultValue: "macos",
      options: Object.freeze([
        Object.freeze({ value: "macos", label: "macOS" }),
        Object.freeze({ value: "windows", label: "Windows" }),
        Object.freeze({ value: "jr-ligths", label: "jr ligths" }),
      ]),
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
  // Firefox owns URL trimming/copy semantics: hide the protocol visually,
  // without rewriting the address or its canonical value.
  defaults.setBoolPref("browser.urlbar.trimURLs", true);
  defaults.setBoolPref("browser.urlbar.trimHttps", true);
  for (const feature of features) {
    if (feature.type === "range") defaults.setIntPref(feature.preference, feature.defaultValue);
    else if (feature.type === "choice") defaults.setStringPref(feature.preference, feature.defaultValue);
    else defaults.setBoolPref(feature.preference, feature.defaultValue);
  }

  function read(id) {
    const feature = features.find(item => item.id === id);
    if (!feature) throw new Error("Unknown Golden Gate feature: " + id);
    if (feature.type === "choice") {
      try {
        // Preserve the old two-way selection until a new style is chosen.
        if (feature.legacyBooleanPreference && !Services.prefs.prefHasUserValue(feature.preference)) {
          return Services.prefs.getBoolPref(feature.legacyBooleanPreference, true) ? "macos" : "windows";
        }
        const value = Services.prefs.getStringPref(feature.preference, feature.defaultValue);
        return feature.options.some(option => option.value === value) ? value : feature.defaultValue;
      } catch (_) { return feature.defaultValue; }
    }
    if (feature.type === "range") {
      try { return rangeValue(feature, Services.prefs.getIntPref(feature.preference, feature.defaultValue)); }
      catch (_) { return feature.defaultValue; }
    }
    return Services.prefs.getBoolPref(feature.preference, feature.defaultValue);
  }

  function rangeValue(feature, value) {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("Invalid Golden Gate range value");
    const stepped = feature.min + Math.round((value - feature.min) / feature.step) * feature.step;
    return Math.max(feature.min, Math.min(feature.max, stepped));
  }

  function setSetting(id, value, persist) {
    const feature = features.find(item => item.id === id);
    if (!feature) throw new Error("Invalid Golden Gate setting");
    if (feature.type === "range") Services.prefs.setIntPref(feature.preference, rangeValue(feature, value));
    else if (feature.type === "choice") {
      if (typeof value !== "string" || !feature.options.some(option => option.value === value))
        throw new Error("Invalid Golden Gate choice");
      // Firefox may discard an explicit value equal to the default. Keep the
      // legacy fallback consistent so selecting macOS cannot revert to Windows.
      if (feature.legacyBooleanPreference) Services.prefs.setBoolPref(feature.legacyBooleanPreference, value !== "windows");
      Services.prefs.setStringPref(feature.preference, value);
    }
    else {
      if (typeof value !== "boolean") throw new Error("Invalid Golden Gate setting");
      Services.prefs.setBoolPref(feature.preference, value);
    }
    if (persist) Services.prefs.savePrefFile(null);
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
    if (!root.style) return; // Non-UI XML documents can also notify window load.
    root.setAttribute("data-golden-gate-interface", read("interface-layout"));
    root.toggleAttribute("data-golden-gate-adaptive-colors", read("adaptive-colors"));
    root.style.setProperty("--personal-compact-urlbar-width", read("urlbar-width") + "px");
    if (read("liquid-glass")) root.setAttribute("data-golden-gate-liquid-glass", "true");
    else root.removeAttribute("data-golden-gate-liquid-glass");
    for (const area of ["url", "buttons", "tabs", "context-menu", "menus"]) {
      const attribute = "data-golden-gate-glass-" + area;
      if (read("liquid-glass") && read("liquid-glass-" + area) && (area !== "context-menu" || read("context-macos"))) root.setAttribute(attribute, "true");
      else root.removeAttribute(attribute);
    }
    root.setAttribute("data-golden-gate-context-style", read("context-macos") ? "macos" : "traditional");
    root.setAttribute("data-golden-gate-context-pill", read("context-pill") ? "true" : "false");
    if (read("sf-pro")) root.setAttribute("data-golden-gate-font", "sf-pro");
    else root.removeAttribute("data-golden-gate-font");
    if (read("sf-sidebar")) root.setAttribute("data-golden-gate-sidebar", "sf-symbols");
    else root.removeAttribute("data-golden-gate-sidebar");
    const controlStyle = read("controls-27");
    root.setAttribute("data-golden-gate-controls", controlStyle === "windows" ? "windows" : "27");
    root.setAttribute("data-golden-gate-controls-variant", controlStyle);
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

  // Internal close confirmations need theme attributes in their own document.
  // Keep their native prompt, labels, warning preferences and actions intact.
  const closeDialogs = new Map();
  function applyCloseDialogAppearance(window, owner) {
    applyAppearance(window);
    if (!owner || owner.closed) return;
    const style = owner.getComputedStyle(owner.document.documentElement);
    for (const name of ["surface", "ink", "muted", "edge", "field", "hover", "check", "accent"]) {
      const property = "--gg-dialog-" + name;
      window.document.documentElement.style.setProperty(property, style.getPropertyValue(property));
    }
  }
  const closeDialogObserver = {
    observe(window) {
      try {
        const document = window.document;
        const root = document.documentElement;
        if (document.documentURI !== "chrome://global/content/commonDialog.xhtml" ||
            window.args?.promptType !== "confirmEx" || window.args.text ||
            root.hasAttribute("neediconheader")) return;
        const owner = window.frameElement?.ownerGlobal || window.opener;
        if (!owner?.gBrowser) return;
        // Compare Firefox's own localized close labels, never English/Portuguese
        // strings. Other native confirmations and website prompts stay untouched.
        const labels = owner.gBrowser.tabLocalization.formatMessagesSync([
          "tabbrowser-confirm-close-tabs-button",
          "tabbrowser-confirm-close-windows-button",
          "tabbrowser-confirm-close-tabs-with-key-button",
          "tabbrowser-confirm-close-windows-warn-shortcut-button",
        ]);
        if (!labels.some(label => label?.value === window.args.button0Label)) return;
        root.setAttribute("data-golden-gate-close-dialog", "true");
        // Firefox exposes dialog buttons through shadow parts. Load this same
        // narrowly scoped sheet as an author sheet so those parts are styled.
        const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
        file.append("chrome");
        file.append("golden-gate-close-dialog.css");
        const link = document.createElementNS("http://www.w3.org/1999/xhtml", "link");
        link.setAttribute("rel", "stylesheet");
        link.setAttribute("href", Services.io.newFileURI(file).spec);
        root.appendChild(link);
        const button = document.getElementById("commonDialog").getButton("accept");
        button.part.add("golden-gate-close-primary");
        const box = window.frameElement?.closest(".dialogBox");
        box?.setAttribute("data-golden-gate-close-dialog", "true");
        closeDialogs.set(window, owner);
        applyCloseDialogAppearance(window, owner);
        window.addEventListener("unload", () => {
          closeDialogs.delete(window);
          box?.removeAttribute("data-golden-gate-close-dialog");
        }, { once: true });
      } catch (error) { Components.utils.reportError(error); }
    },
  };
  Services.obs.addObserver(closeDialogObserver, "common-dialog-loaded");
  function updateWindows() {
    try { syncDarkContent(); } catch (error) { Components.utils.reportError(error); }
    try { homeActor.GoldenGateHomeParent.refreshAll(); } catch (error) { Components.utils.reportError(error); }
    for (const window of Services.wm.getEnumerator(null)) applyAppearance(window);
    for (const [window, owner] of closeDialogs) {
      if (window.closed) closeDialogs.delete(window);
      else applyCloseDialogAppearance(window, owner);
    }
  }

  const controller = Object.freeze({
    features,
    read,
    isDark,
    updates,
    openUpdateRelease,
    write(id, value) {
      setSetting(id, value, true);
    },
    preview(id, value) {
      if (features.find(item => item.id === id)?.type !== "range") throw new Error("Only numeric settings support preview");
      setSetting(id, value, false);
    },
    open(window) {
      const existing = Array.from(window.gBrowser.tabs).find(tab => tab.linkedBrowser.currentURI.spec === URL);
      window.gBrowser.selectedTab = existing || window.gBrowser.addTab(URL, {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      });
    },
  });

  function setupUrlOrigin(window) {
    const bar = window.gURLBar;
    const input = bar?.inputField;
    if (!input) return;
    let frame = 0;
    function schedule() {
      if (frame || window.closed) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        // Leave editing, selection and native RTL-domain handling untouched.
        if (bar.focused || window.document.activeElement === input ||
            bar.getAttribute("pageproxystate") !== "valid" ||
            bar.getAttribute("domaindir") === "rtl" ||
            !/^https?:\/\//i.test(bar.untrimmedValue || "")) return;
        if (input.scrollLeft !== 0) input.scrollLeft = 0;
      });
    }
    input.addEventListener("scroll", schedule);
    input.addEventListener("blur", schedule);
    bar.addEventListener("tabswitch", schedule);
    window.gBrowser.tabContainer.addEventListener("TabSelect", schedule);
    window.addEventListener("golden-gate-appearance-changed", schedule);
    const resize = new window.ResizeObserver(schedule);
    resize.observe(input);
    const progress = { onLocationChange: schedule };
    window.gBrowser.addProgressListener(progress);
    window.addEventListener("unload", () => {
      resize.disconnect();
      window.gBrowser.removeProgressListener(progress);
      if (frame) window.cancelAnimationFrame(frame);
    }, { once: true });
    schedule();
  }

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
      setupUrlOrigin(window);
      const contextScope = {};
      Services.scriptloader.loadSubScript("chrome://golden-gate/content/context-menus.js", contextScope, "UTF-8");
      contextScope.GoldenGateContextMenus.setup(window, read);
      const motionScope = {};
      Services.scriptloader.loadSubScript("chrome://golden-gate/content/menu-motion.js", motionScope, "UTF-8");
      motionScope.GoldenGateMenuMotion.setup(window, read);
      const vpnScope = {};
      Services.scriptloader.loadSubScript("chrome://golden-gate/content/vpn-menu.js", vpnScope, "UTF-8");
      vpnScope.GoldenGateVPNMenu.setup(window);
      const interfaceScope = {};
      Services.scriptloader.loadSubScript("chrome://golden-gate/content/interface.js", interfaceScope, "UTF-8");
      interfaceScope.GoldenGateInterface.setup(window, read);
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
            if (read("interface-layout") === "cupertino" && !root.hasAttribute("customizing")) {
              const target = document.getElementById("nav-bar-customization-target");
              const gap = 6;
              const rects = ids => ids.map(id => document.getElementById(id)?.getBoundingClientRect()).filter(r => r?.width > 0);
              const left = Math.max(box.left + gap, ...rects(["sidebar-button", "back-button", "forward-button", "stop-reload-button"]).map(r => r.right + gap));
              const right = Math.min(box.right - gap, ...rects(["new-tab-button", "downloads-button", "fxa-toolbar-menu-button", "unified-extensions-button", "PanelUI-menu-button", "nav-bar-overflow-button"]).map(r => r.left - gap));
              const available = Math.max(0, right - left);
              const center = box.left + box.width / 2;
              const symmetric = Math.max(0, 2 * Math.min(center - left, right - center));
              const width = Math.min(680, available, Math.max(Math.min(112, available), symmetric));
              const x = Math.max(left, Math.min(center - width / 2, right - width));
              root.style.setProperty("--gg-cupertino-url-left", (x - target.getBoundingClientRect().left) + "px");
              root.style.setProperty("--gg-cupertino-url-width", width + "px");
            } else {
              root.style.removeProperty("--gg-cupertino-url-left");
              root.style.removeProperty("--gg-cupertino-url-width");
            }
            if (toolbox && url && toolbar && tabs &&
                !root.hasAttribute("customizing") && tabs.getAttribute("orient") !== "vertical" && read("interface-layout") !== "cupertino") {
              const focusLayout = read("interface-layout") === "focus";
              const urlBox = focusLayout ? {
                width: 1,
                right: Math.max(box.left, ...["sidebar-button", "back-button", "forward-button", "stop-reload-button"].map(id => {
                  const rect = document.getElementById(id)?.getBoundingClientRect();
                  return rect?.width > 0 ? rect.right : box.left;
                })),
              } : url.getBoundingClientRect();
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

  // Native Home stays in its existing process; never redirect the homepage or
  // install a New Tab extension. The actor only runs in these two internal URLs.
  const homeActor = ChromeUtils.importESModule("chrome://golden-gate/content/GoldenGateHomeParent.sys.mjs");
  ChromeUtils.registerWindowActor("GoldenGateHome", {
    parent: { esModuleURI: "chrome://golden-gate/content/GoldenGateHomeParent.sys.mjs" },
    child: {
      esModuleURI: "chrome://golden-gate/content/GoldenGateHomeChild.sys.mjs",
      events: { DOMContentLoaded: {}, pageshow: {}, pagehide: {}, visibilitychange: {}, focus: { capture: true } },
    },
    matches: ["about:newtab", "about:home"],
    remoteTypes: ["privilegedabout", "parent"],
    allFrames: false,
  });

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
