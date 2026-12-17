/* Privileged chrome document. Never expose this package as contentaccessible. */
document.addEventListener("DOMContentLoaded", function () {
  "use strict";
  const status = document.getElementById("status");
  const controller = Services.wm.getMostRecentWindow("navigator:browser")?.SafariGoldenGate;
  if (!controller) {
    status.textContent = "Não foi possível carregar as opções. Reinicie o Firefox e tente novamente.";
    return;
  }
  const controls = new Map();
  // Keep the approved theme features running, but expose only these choices.
  const visibleFeatures = ["interface-layout", "home-layout", "lock-clock-size", "lock-clock-style", "lock-show-profile", "lock-profile-shortcuts", "sf-pro", "follow-firefox-appearance", "controls-27", "urlbar-width", "adaptive-colors", "liquid-glass", "liquid-glass-url", "liquid-glass-buttons", "liquid-glass-tabs", "context-macos", "liquid-glass-context-menu", "liquid-glass-menus", "menu-animation", "context-pill", "context-hide-accessibility", "context-selection", "update-notifications"]
    .map(id => controller.features.find(feature => feature.id === id))
    .filter(Boolean);
  const html = "http://www.w3.org/1999/xhtml";
  function element(tag, className, text) {
    const node = document.createElementNS(html, tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  // Native vertical tabs keep all existing controls mounted and their choices
  // untouched. Navigation never writes a theme preference or changes the URL.
  const tabs = [...document.querySelectorAll(".settings-nav-item")];
  function selectSection(tab, focus = false) {
    for (const item of tabs) {
      const selected = item === tab;
      item.setAttribute("aria-selected", String(selected));
      item.tabIndex = selected ? 0 : -1;
      document.getElementById(item.getAttribute("aria-controls")).hidden = !selected;
    }
    if (focus) tab.focus();
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  for (const tab of tabs) {
    tab.setAttribute("aria-label", tab.title);
    tab.addEventListener("click", () => selectSection(tab));
    tab.addEventListener("keydown", event => {
      let index = tabs.indexOf(tab);
      if (event.key === "ArrowDown") index = (index + 1) % tabs.length;
      else if (event.key === "ArrowUp") index = (index + tabs.length - 1) % tabs.length;
      else if (event.key === "Home") index = 0;
      else if (event.key === "End") index = tabs.length - 1;
      else return;
      event.preventDefault();
      selectSection(tabs[index], true);
    });
  }
  // Open only the fixed author URL in a normal browser tab, never navigate the
  // privileged settings document or pass its principal through window.opener.
  document.getElementById("portfolio-link").addEventListener("click", event => {
    event.preventDefault();
    const browser = Services.wm.getMostRecentWindow("navigator:browser");
    browser?.openTrustedLinkIn("https://portfolio-junior-martins.netlify.app/", "tab");
  });
  function refresh() {
    for (const feature of visibleFeatures) {
      if (feature.type === "choice") {
        const value = controller.read(feature.id);
        if (feature.control === "select") controls.get(feature.id).input.value = value;
        else for (const input of controls.get(feature.id).inputs) input.checked = input.value === value;
        continue;
      }
      const { input } = controls.get(feature.id);
      if (feature.type === "range") {
        const value = controller.read(feature.id);
        input.value = value;
        input.setAttribute("aria-valuetext", value + " pixels");
        const { output, reset } = controls.get(feature.id);
        output.value = value + " px";
        reset.disabled = value === feature.defaultValue;
      } else if (feature.id === "context-macos") input.value = controller.read(feature.id) ? "macos" : "traditional";
      else input.checked = controller.read(feature.id);
      if (feature.id === "lock-profile-shortcuts") {
        input.disabled = !controller.read("lock-show-profile");
        controls.get(feature.id).row.classList.toggle("setting-disabled", input.disabled);
      }
      if (feature.id.startsWith("liquid-glass-") || (feature.id.startsWith("context-") && feature.id !== "context-macos")) {
        input.disabled = (feature.id.startsWith("liquid-glass-") && !controller.read("liquid-glass")) || ((feature.id.startsWith("context-") || feature.id === "liquid-glass-context-menu") && !controller.read("context-macos"));
        controls.get(feature.id).row.classList.toggle("setting-disabled", input.disabled);
      }
    }
    document.getElementById("lock-options").hidden = controller.read("home-layout") !== "lock-screen";
    document.documentElement.setAttribute("data-golden-gate-liquid-glass", String(controller.read("liquid-glass")));
    if (controller.read("sf-pro")) document.documentElement.setAttribute("data-golden-gate-font", "sf-pro");
    else document.documentElement.removeAttribute("data-golden-gate-font");
    if (controller.isDark()) document.documentElement.setAttribute("data-golden-gate-color-scheme", "dark");
    else document.documentElement.removeAttribute("data-golden-gate-color-scheme");
  }
  for (const feature of visibleFeatures) {
    if (feature.control === "interface-cards") {
      const group = element("fieldset", "interface-layouts");
      group.id = "setting-" + feature.id;
      group.append(element("legend", "visually-hidden", feature.title));
      const inputs = [];
      for (const option of feature.options) {
        const card = element("label", "interface-card");
        const preview = element("span", "interface-preview");
        preview.dataset.layout = option.value;
        preview.setAttribute("aria-hidden", "true");
        const bar = element("span", "interface-preview-bar");
        const navigation = element("span", "interface-preview-navigation");
        navigation.append(element("span", "interface-preview-back", "‹ ›"), element("span", "interface-preview-reload", "↻"));
        const address = element("span", "interface-preview-address", "safox.com");
        const pages = element("span", "interface-preview-tabs");
        pages.append(element("span", "interface-preview-tab selected", "Safox"), element("span", "interface-preview-tab", "Explorar"));
        const actions = element("span", "interface-preview-actions", "+  ···");
        const lights = element("span", "interface-preview-lights");
        for (const color of ["red", "yellow", "green"]) lights.append(element("span", color));
        bar.append(navigation);
        if (option.value !== "focus") bar.append(address);
        if (option.value !== "cupertino") bar.append(pages);
        bar.append(actions, lights);
        preview.append(bar);
        if (option.value === "cupertino") preview.append(pages);
        const caption = element("span", "interface-caption");
        const copy = element("span", "setting-copy");
        const title = element("span", "setting-title", option.label);
        const description = element("span", "setting-description", option.description);
        const input = element("input", "interface-radio");
        input.type = "radio";
        input.name = feature.id;
        input.value = option.value;
        input.id = "setting-" + feature.id + "-" + option.value;
        title.id = input.id + "-title";
        description.id = input.id + "-description";
        input.setAttribute("aria-labelledby", title.id);
        input.setAttribute("aria-describedby", description.id);
        input.addEventListener("change", () => {
          if (!input.checked) return;
          try {
            controller.write(feature.id, input.value);
            status.textContent = "Interface aplicada: " + option.label + ".";
          } catch (error) {
            refresh();
            status.textContent = "Não foi possível salvar a interface.";
            console.error(error);
          }
        });
        copy.append(title, description);
        caption.append(copy, input);
        card.append(preview, caption);
        group.append(card);
        inputs.push(input);
      }
      document.getElementById("interface-settings").append(group);
      controls.set(feature.id, { inputs });
      continue;
    }
    if (feature.id === "lock-clock-size" || feature.id === "lock-clock-style") {
      const fontChoice = feature.id === "lock-clock-style";
      const group = element("fieldset", "lock-size-options" + (fontChoice ? " lock-font-options" : ""));
      group.append(element("legend", "setting-title", feature.title));
      const inputs = [];
      for (const option of feature.options) {
        const card = element("label", "lock-size-card");
        const sample = element("span", "lock-size-sample " + (fontChoice ? "lock-font-sample" : "lock-size-" + option.value), "12");
        if (fontChoice) sample.setAttribute("data-gg-clock-style", option.value);
        sample.setAttribute("aria-hidden", "true");
        const input = element("input");
        input.type = "radio";
        input.name = feature.id;
        input.value = option.value;
        input.id = "setting-" + feature.id + "-" + option.value;
        const title = element("span", "lock-size-label", option.label);
        title.id = input.id + "-label";
        input.setAttribute("aria-labelledby", title.id);
        input.addEventListener("change", () => {
          if (!input.checked) return;
          try {
            controller.write(feature.id, input.value);
            status.textContent = (fontChoice ? "Fonte salva e aplicada: " : "Tamanho salvo e aplicado: ") + option.label + ".";
          } catch (error) {
            refresh();
            status.textContent = fontChoice ? "Não foi possível salvar a fonte." : "Não foi possível salvar o tamanho.";
            console.error(error);
          }
        });
        card.append(sample, title, input);
        group.append(card);
        inputs.push(input);
      }
      document.getElementById("lock-settings").append(group);
      controls.set(feature.id, { inputs });
      continue;
    }
    if (feature.type === "choice" && feature.control !== "select") {
      const group = element("fieldset", "home-layouts");
      const legend = element("legend", "visually-hidden", feature.title);
      group.append(legend);
      const inputs = [];
      for (const option of feature.options) {
        const card = element("label", "home-layout-card");
        const preview = element("img", "home-layout-preview");
        preview.src = option.preview;
        preview.alt = "Prévia da tela inicial " + option.label;
        preview.width = 536;
        preview.height = 288;
        preview.draggable = false;
        const caption = element("span", "home-layout-caption");
        const title = element("span", "home-layout-title", option.label);
        title.id = feature.id + "-" + option.value + "-title";
        const description = element("span", "visually-hidden", option.description);
        description.id = feature.id + "-" + option.value + "-description";
        const input = element("input", "home-layout-radio");
        input.type = "radio";
        input.name = feature.id;
        input.value = option.value;
        input.id = "setting-" + feature.id + "-" + option.value;
        input.setAttribute("aria-labelledby", title.id);
        input.setAttribute("aria-describedby", description.id);
        input.addEventListener("change", () => {
          if (!input.checked) return;
          try {
            controller.write(feature.id, input.value);
            status.textContent = "Tela inicial salva: " + option.label + ".";
          } catch (error) {
            refresh();
            status.textContent = "Não foi possível salvar a tela inicial. Tente novamente.";
            console.error(error);
          }
        });
        caption.append(title, input);
        card.append(preview, caption, description);
        group.append(card);
        inputs.push(input);
      }
      document.getElementById(feature.category + "-settings").append(group);
      controls.set(feature.id, { inputs });
      continue;
    }
    if (feature.type === "range") {
      const row = element("div", "setting-row range-row");
      const copy = element("span", "setting-copy");
      const title = element("label", "setting-title", feature.title);
      title.id = feature.id + "-title";
      title.setAttribute("for", "setting-" + feature.id);
      const description = element("span", "setting-description", feature.description);
      description.id = feature.id + "-description";
      copy.append(title, description);
      const field = element("div", "range-controls");
      const input = element("input", "gg-slider");
      input.type = "range";
      input.id = "setting-" + feature.id;
      input.min = feature.min;
      input.max = feature.max;
      input.step = feature.step;
      input.setAttribute("aria-labelledby", title.id);
      input.setAttribute("aria-describedby", description.id);
      const meta = element("div", "range-meta");
      const output = element("output", "range-value");
      output.setAttribute("for", input.id);
      const reset = element("button", "range-reset", "Padrão");
      reset.type = "button";
      reset.setAttribute("aria-label", "Restaurar largura padrão: " + feature.defaultValue + " pixels");
      function update(persist) {
        try {
          if (persist) controller.write(feature.id, input.valueAsNumber);
          else controller.preview(feature.id, input.valueAsNumber);
          refresh();
          if (persist) status.textContent = "Largura salva e aplicada.";
        } catch (error) {
          refresh();
          status.textContent = "Não foi possível ajustar a largura.";
          console.error(error);
        }
      }
      input.addEventListener("input", () => update(false));
      input.addEventListener("change", () => update(true));
      reset.addEventListener("click", () => {
        input.value = feature.defaultValue;
        update(true);
      });
      meta.append(output, reset);
      field.append(input, meta);
      row.append(copy, field);
      document.getElementById(feature.category + "-settings").append(row);
      controls.set(feature.id, { input, row, output, reset });
      continue;
    }
    if (feature.type !== "toggle" && feature.control !== "select") continue;
    const row = element("label", "setting-row");
    if (feature.id.startsWith("liquid-glass-") && feature.category === "glass") row.classList.add("glass-detail");
    const copy = element("span", "setting-copy");
    const title = element("span", "setting-title", feature.title);
    title.id = feature.id + "-title";
    const description = element("span", "setting-description", feature.description);
    description.id = feature.id + "-description";
    copy.append(title, description);
    const toggle = element("span", "toggle");
    const isWindowStyle = feature.control === "select" || feature.id === "context-macos";
    const input = element(isWindowStyle ? "select" : "input", isWindowStyle ? "setting-select" : "");
    if (isWindowStyle) {
      const options = feature.control === "select" ? feature.options : [{ value: "macos", label: "macOS" }, { value: "traditional", label: "Tradicional" }];
      for (const { value, label } of options) {
        const option = element("option", "", label);
        option.value = value;
        input.append(option);
      }
    } else {
      input.type = "checkbox";
      input.setAttribute("role", "switch");
    }
    input.id = "setting-" + feature.id;
    input.setAttribute("aria-labelledby", title.id);
    input.setAttribute("aria-describedby", description.id);
    input.addEventListener("change", () => {
      try {
        controller.write(feature.id, feature.control === "select" ? input.value : isWindowStyle ? input.value === "macos" : input.checked);
        status.textContent = feature.restartRequired
          ? "Escolha salva. Reinicie o Firefox para aplicar."
          : "Escolha salva e aplicada. Não é necessário reiniciar.";
      } catch (error) {
        refresh();
        status.textContent = "Não foi possível salvar a alteração. Tente novamente.";
        console.error(error);
      }
    });
    if (isWindowStyle) row.append(copy, input);
    else {
      toggle.append(input, element("span", "toggle-track"));
      row.append(copy, toggle);
    }
    document.getElementById(feature.category + "-settings").append(row);
    controls.set(feature.id, { input, row });
  }
  const observer = { observe: refresh };
  const checkUpdates = document.getElementById("check-updates");
  const openUpdate = document.getElementById("open-update");
  const updateStatus = document.getElementById("update-status");
  document.getElementById("installed-version").textContent = "Versão instalada: " + controller.updates.config.version;
  function refreshUpdates(state) {
    checkUpdates.disabled = state.phase === "checking";
    openUpdate.hidden = !state.available;
    const messages = {
      idle: "A verificação automática é opcional. A consulta é feita ao GitHub, sem enviar seu histórico de navegação.",
      checking: "Verificando novas versões…",
      available: "Safari Golden Gate " + state.latestVersion + " está disponível. Abra a versão para atualizar.",
      current: "Nenhuma versão mais recente disponível.",
      "no-release": "Ainda não há uma versão estável publicada no GitHub.",
      error: state.error,
    };
    updateStatus.textContent = messages[state.phase] || messages.idle;
    if (state.lastChecked && state.phase !== "checking")
      updateStatus.textContent += " Última verificação: " + new Date(state.lastChecked).toLocaleString("pt-BR") + ".";
  }
  const unsubscribeUpdates = controller.updates.subscribe(refreshUpdates);
  checkUpdates.addEventListener("click", () => controller.updates.check());
  openUpdate.addEventListener("click", () => controller.openUpdateRelease(Services.wm.getMostRecentWindow("navigator:browser")));
  window.addEventListener("unload", unsubscribeUpdates, { once: true });
  refreshUpdates(controller.updates.state);
  Services.prefs.addObserver("safari-golden-gate.", observer);
  Services.prefs.addObserver("layout.css.prefers-color-scheme.content-override", observer);
  const appearanceObserver = { observe() { window.setTimeout(refresh, 0); } };
  Services.obs.addObserver(appearanceObserver, "look-and-feel-changed");
  window.addEventListener("unload", () => {
    Services.prefs.removeObserver("layout.css.prefers-color-scheme.content-override", observer);
    Services.obs.removeObserver(appearanceObserver, "look-and-feel-changed");
  }, { once: true });
  window.addEventListener("unload", () => Services.prefs.removeObserver("safari-golden-gate.", observer), { once: true });
  refresh();
  status.textContent = "As alterações são aplicadas automaticamente.";
}, { once: true });
