/* Focus uses the real Firefox URL bar: no alternate search engine, URI
 * parser, history store, privileged text loader or command replacement. */
var GoldenGateInterface = Object.freeze({
  setup(window, read) {
    const document = window.document;
    const root = document.documentElement;
    const url = document.getElementById("urlbar");
    if (!url) return;
    const scrim = document.createElementNS("http://www.w3.org/1999/xhtml", "button");
    scrim.id = "golden-gate-spotlight-scrim";
    scrim.type = "button";
    scrim.tabIndex = -1;
    scrim.setAttribute("aria-label", "Fechar pesquisa");
    document.body.append(scrim);
    // A non-editable address keeps the toolbar visually intact while its one
    // real native input is being used by Spotlight. Never mirror typed queries.
    const address = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
    address.id = "golden-gate-cupertino-address";
    address.setAttribute("aria-hidden", "true");
    address.inert = true;
    document.getElementById("urlbar-container").append(address);
    let blurTimer = 0;
    const engineList = () => url.querySelector(".searchmode-switcher-panel-list");
    const choosingEngine = () => {
      const list = engineList();
      return !!list?.open || ["showing", "open"].includes(list?.parentElement?.state);
    };
    const enabled = () => ["focus", "cupertino"].includes(read("interface-layout")) && !root.hasAttribute("customizing");
    const show = () => {
      if (!enabled()) return;
      if (read("interface-layout") === "cupertino") {
        const uri = window.gBrowser.selectedBrowser.currentURI;
        let display = "";
        try {
          // As with Firefox's own field, do not display URL credentials.
          const safe = ["http", "https", "ftp"].includes(uri.scheme)
            ? uri.mutate().setUserPass("").finalize() : uri;
          display = safe.displaySpec.replace(/^https?:\/\//i, "").slice(0, 2048);
        } catch { /* Unsupported schemes get a neutral address placeholder. */ }
        address.textContent = !display || ["about:blank", "about:newtab", "about:home"].includes(display)
          ? "Pesquisar ou digitar endereço" : display;
      }
      root.setAttribute("data-golden-gate-spotlight", "open");
    };
    const close = (restoreFocus = true, revert = false) => {
      if (!root.hasAttribute("data-golden-gate-spotlight")) return;
      root.removeAttribute("data-golden-gate-spotlight");
      address.textContent = "";
      if (choosingEngine()) engineList()?.hide(null, { force: true });
      window.gURLBar.view.close();
      if (revert && read("interface-layout") === "cupertino") window.gURLBar.handleRevert();
      if (restoreFocus) window.gBrowser.selectedBrowser.focus();
    };
    const keydown = event => {
      if (!enabled() || event.isComposing) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && key === "k") {
        // Use the exact Browser:OpenLocation action behind Ctrl+L, including
        // its native selection and autocomplete behavior. Do not clear drafts,
        // reset search mode or emulate the command with separate input calls.
        event.preventDefault();
        event.stopPropagation();
        show();
        window.openLocation(event);
      } else if (event.key === "Escape" && root.hasAttribute("data-golden-gate-spotlight")) {
        // First Escape belongs to the native engine selector, not Spotlight.
        if (choosingEngine()) return;
        event.preventDefault();
        event.stopPropagation();
        close(true, true);
      }
    };
    const input = event => {
      // Native search handoff/typing is a search request; restored focus after
      // a tab or Split View change is not. Keep those two cases separate.
      if (read("interface-layout") === "focus" && event.target === window.gURLBar.inputField) show();
    };
    const addressCommand = event => {
      // Preserve native Ctrl+L/Alt+D and menu access to Focus's hidden field,
      // without opening Spotlight on every programmatic focusin notification.
      if (read("interface-layout") === "focus" &&
          ["Browser:OpenLocation", "Tools:Search"].includes(event.target.id)) show();
    };
    const focusout = () => {
      if (!enabled()) return;
      window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(() => {
        blurTimer = 0;
        // A XUL popup can own focus without being document.activeElement.
        if (!choosingEngine() && !url.contains(document.activeElement)) close(false);
      }, 0);
    };
    const popupShowing = event => {
      if (url.contains(event.target) && event.target.matches?.(".searchmode-switcher-panel")) {
        window.clearTimeout(blurTimer);
        if (root.hasAttribute("data-golden-gate-spotlight")) show();
      }
    };
    const changed = () => {
      // Switching to Focus starts with just the tabs/icons, not an old edit.
      close();
    };
    const clicked = () => close(true, true);
    const tabSelected = () => close();
    const beforeCustomization = () => close();
    const progress = {
      onLocationChange(browser, webProgress) {
        if (browser === window.gBrowser.selectedBrowser && webProgress?.isTopLevel) close();
      },
    };
    window.addEventListener("keydown", keydown, true);
    url.addEventListener("input", input);
    document.addEventListener("command", addressCommand, true);
    url.addEventListener("focusout", focusout);
    document.addEventListener("popupshowing", popupShowing, true);
    scrim.addEventListener("click", clicked);
    window.gBrowser.tabContainer.addEventListener("TabSelect", tabSelected);
    window.addEventListener("golden-gate-appearance-changed", changed);
    window.addEventListener("beforecustomization", beforeCustomization);
    window.gBrowser.addTabsProgressListener(progress);
    window.addEventListener("unload", () => {
      window.clearTimeout(blurTimer);
      window.removeEventListener("keydown", keydown, true);
      url.removeEventListener("input", input);
      document.removeEventListener("command", addressCommand, true);
      url.removeEventListener("focusout", focusout);
      document.removeEventListener("popupshowing", popupShowing, true);
      window.gBrowser.tabContainer.removeEventListener("TabSelect", tabSelected);
      window.removeEventListener("golden-gate-appearance-changed", changed);
      window.removeEventListener("beforecustomization", beforeCustomization);
      window.gBrowser.removeTabsProgressListener(progress);
      root.removeAttribute("data-golden-gate-spotlight");
      scrim.remove();
      address.remove();
    }, { once: true });
  },
});
