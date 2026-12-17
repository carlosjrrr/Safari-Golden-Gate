/* Keep Firefox's VPN controller and widget placement intact. Removing the
 * native widget through CustomizableUI can stop an active VPN connection. */
var GoldenGateVPNMenu = Object.freeze({
  setup(window) {
    const doc = window.document;
    const panelUI = window.PanelUI;
    const toolbox = doc.getElementById("navigator-toolbox");
    if (!toolbox || !panelUI || typeof panelUI._getPanelAnchor !== "function" ||
        typeof window.PanelMultiView?.getViewNode !== "function") return;

    const widgetID = "ipprotection-button";
    const rowID = "golden-gate-vpn-button";
    const rootAttribute = "data-golden-gate-vpn-menu";
    const originalAnchor = panelUI._getPanelAnchor;
    let nativeButton = null, row = null, frame = 0, alive = true, opening = false;
    let finishClosing = null;

    // Native sign-in and automatic panel reopening also need a visible anchor.
    // Route only the hidden VPN widget; every other panel keeps its own anchor.
    function vpnAnchor(anchor, ...args) {
      if (anchor?.id === widgetID && doc.documentElement.hasAttribute(rootAttribute) &&
          !doc.documentElement.hasAttribute("customizing")) {
        anchor = doc.getElementById("PanelUI-menu-button") || anchor;
      }
      return originalAnchor.call(this, anchor, ...args);
    }
    panelUI._getPanelAnchor = vpnAnchor;

    async function openVPN() {
      if (opening || !alive || !nativeButton || nativeButton.disabled) return;
      opening = true;
      try {
        const popup = doc.getElementById("appMenu-popup");
        if (popup && popup.state !== "closed") {
          await new Promise(resolve => {
            const hidden = event => {
              if (event && event.target !== popup) return;
              popup.removeEventListener("popuphidden", hidden);
              finishClosing = null;
              resolve();
            };
            finishClosing = () => hidden(null);
            popup.addEventListener("popuphidden", hidden);
            panelUI.hide();
          });
        }
        // The original click handler creates and initializes Firefox's panel.
        if (alive && nativeButton?.isConnected && !nativeButton.disabled) nativeButton.click();
      } catch (error) {
        Components.utils.reportError(error);
      } finally {
        opening = false;
      }
    }

    function sync() {
      frame = 0;
      if (!alive) return;
      const button = doc.getElementById(widgetID);
      if (button !== nativeButton) {
        buttonObserver.disconnect();
        nativeButton = button;
        if (button) buttonObserver.observe(button, { attributes: true, attributeFilter:
          ["label", "tooltiptext", "aria-label", "data-l10n-id", "disabled", "hidden", "collapsed"] });
      }
      // Firefox keeps the unopened main view in a template. Prepare the row in
      // that same native view without opening or eagerly initializing the menu.
      const mainView = window.PanelMultiView.getViewNode(doc, "appMenu-mainView");
      const target = mainView?.querySelector("#appMenu-history-button") ||
        mainView?.querySelector("#appMenu-settings-button");
      const available = !!(button?.isConnected && !button.hidden &&
        button.getAttribute("collapsed") !== "true" && target);
      if (available && !row) {
        row = doc.createXULElement("toolbarbutton");
        row.id = rowID;
        row.className = "subviewbutton subviewbutton-nav";
        row.setAttribute("label", "VPN");
        row.addEventListener("command", openVPN);
      }
      if (row) {
        if (available && target.previousElementSibling !== row) target.before(row);
        row.hidden = !available;
        row.disabled = !!button?.disabled;
        for (const attribute of ["label", "tooltiptext", "aria-label"]) {
          const value = button?.getAttribute(attribute);
          if (value) row.setAttribute(attribute, value);
          else if (attribute !== "label") row.removeAttribute(attribute);
        }
        const l10nID = button?.getAttribute("data-l10n-id");
        if (l10nID && row.getAttribute("data-l10n-id") !== l10nID) {
          doc.l10n.setAttributes(row, l10nID);
        }
      }
      doc.documentElement.toggleAttribute(rootAttribute, !!(available && row?.parentNode === target.parentNode));
    }
    function schedule() {
      if (alive && !frame) frame = window.requestAnimationFrame(sync);
    }
    const buttonObserver = new window.MutationObserver(schedule);
    const toolbarObserver = new window.MutationObserver(schedule);
    toolbarObserver.observe(toolbox, { childList: true, subtree: true });
    const showing = event => { if (event.target.id === "appMenu-popup") sync(); };
    doc.addEventListener("popupshowing", showing, true);
    window.addEventListener("aftercustomization", schedule);
    window.addEventListener("unload", () => {
      alive = false;
      finishClosing?.();
      buttonObserver.disconnect();
      toolbarObserver.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      doc.removeEventListener("popupshowing", showing, true);
      window.removeEventListener("aftercustomization", schedule);
      if (panelUI._getPanelAnchor === vpnAnchor) panelUI._getPanelAnchor = originalAnchor;
      row?.remove();
      doc.documentElement.removeAttribute(rootAttribute);
    }, { once: true });
    sync();
  },
});
