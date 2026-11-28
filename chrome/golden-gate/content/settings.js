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
  const visibleFeatures = ["sf-pro", "follow-firefox-appearance", "controls-27", "update-notifications"]
    .map(id => controller.features.find(feature => feature.id === id))
    .filter(Boolean);
  const html = "http://www.w3.org/1999/xhtml";
  function element(tag, className, text) {
    const node = document.createElementNS(html, tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  function refresh() {
    for (const feature of visibleFeatures) {
      const { input } = controls.get(feature.id);
      if (feature.id === "controls-27") input.value = controller.read(feature.id) ? "macos" : "windows";
      else input.checked = controller.read(feature.id);
    }
    if (controller.read("sf-pro")) document.documentElement.setAttribute("data-golden-gate-font", "sf-pro");
    else document.documentElement.removeAttribute("data-golden-gate-font");
    if (controller.isDark()) document.documentElement.setAttribute("data-golden-gate-color-scheme", "dark");
    else document.documentElement.removeAttribute("data-golden-gate-color-scheme");
  }
  for (const feature of visibleFeatures) {
    if (feature.type !== "toggle") continue;
    const row = element("label", "setting-row");
    const copy = element("span", "setting-copy");
    const title = element("span", "setting-title", feature.title);
    title.id = feature.id + "-title";
    const description = element("span", "setting-description", feature.description);
    description.id = feature.id + "-description";
    copy.append(title, description);
    const toggle = element("span", "toggle");
    const isWindowStyle = feature.id === "controls-27";
    const input = element(isWindowStyle ? "select" : "input", isWindowStyle ? "setting-select" : "");
    if (isWindowStyle) {
      for (const [value, label] of [["macos", "macOS"], ["windows", "Windows"]]) {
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
        controller.write(feature.id, isWindowStyle ? input.value === "macos" : input.checked);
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
    controls.set(feature.id, { input });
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
