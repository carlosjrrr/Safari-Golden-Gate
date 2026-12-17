/* Rearrange native menu nodes, never duplicate commands or invent link targets. */
var GoldenGateContextMenus = Object.freeze({
  setup(window, read) {
    const doc = window.document;
    const popup = doc.getElementById("contentAreaContextMenu");
    if (!popup) return;
    // Chrome UI context menus use different native popups. Mark only the
    // requested surfaces and their submenus; do not theme dialog select lists.
    const surfaceIds = new Set(["tabContextMenu", "toolbar-context-menu", "textbox-contextmenu",
      "new-tab-button-popup", "pageActionContextMenu", "sidebar-context-menu", "sidebarMenu-popup", "backForwardMenu",
      "downloadsContextMenu", "unified-extensions-context-menu", "open-tab-group-context-menu", "saved-tab-group-context-menu",
      "sidebar-history-menu", "sidebar-history-context-menu", "sidebar-opentabs-menu", "sidebar-opentabs-context-menu",
      "sidebar-bookmarks-context-menu", "sidebar-synced-tabs-context-menu", "SyncedTabsSidebarContext",
      "SyncedTabsSidebarTabsFilterContext", "split-view-menu", "pictureInPictureToggleContextMenu", "fill-login-popup"]);
    const surfaces = new Set();
    const menuSurfaceIds = new Set(["sidebarMenu-popup", "backForwardMenu", "sidebar-history-menu",
      "sidebar-opentabs-menu", "split-view-menu", "fill-login-popup"]);
    function markSurface(node) {
      if (node?.localName !== "menupopup") return;
      let owner = node;
      while (owner && !surfaceIds.has(owner.id)) owner = owner.parentElement;
      // Firefox clones the history popup without its ID for click-and-hold.
      const historyClone = node.parentElement?.matches("#back-button, #forward-button");
      const menubar = node.closest("#main-menubar");
      if (!owner && !historyClone && !menubar && !node.classList.contains("textbox-contextmenu")) return;
      if (historyClone || menubar || menuSurfaceIds.has(owner?.id)) node.setAttribute("data-gg-menu-surface", "true");
      else node.removeAttribute("data-gg-menu-surface");
      surfaces.add(node);
      if (read("context-macos")) node.setAttribute("data-gg-context-surface", "macos");
      else node.removeAttribute("data-gg-context-surface");
    }
    function syncSurfaces() {
      for (const id of surfaceIds) {
        const node = doc.getElementById(id);
        if (!node) continue;
        markSurface(node); node.querySelectorAll("menupopup").forEach(markSurface);
      }
      doc.querySelectorAll("#back-button > menupopup, #forward-button > menupopup").forEach(markSurface);
      doc.querySelectorAll("#main-menubar menupopup").forEach(markSurface);
      for (const node of surfaces) {
        if (read("context-macos")) node.setAttribute("data-gg-context-surface", "macos");
        else node.removeAttribute("data-gg-context-surface");
      }
    }
    syncSurfaces();
    let moved = [], menus = [];
    const hidden = new Set();
    function restore() {
      for (const [node, marker] of moved) {
        if (marker.parentNode) marker.replaceWith(node);
      }
      moved = [];
      for (const menu of menus) menu.remove();
      menus = [];
      for (const node of hidden) node.removeAttribute("data-gg-context-hidden");
      hidden.clear();
    }
    function hide(id) {
      const node = doc.getElementById(id);
      if (!node) return;
      node.setAttribute("data-gg-context-hidden", "true"); hidden.add(node);
    }
    function move(node, parent, before = null) {
      if (!node || node.parentNode !== popup) return;
      const marker = doc.createComment("Golden Gate: original menu position");
      node.before(marker); moved.push([node, marker]); parent.insertBefore(node, before);
    }
    function visible(node) {
      return node && !node.hidden && node.getAttribute("hidden") !== "true";
    }
    function hideInspection() {
      hide("context-inspect"); hide("context-inspect-a11y");
    }
    function group(id, label, ids, extra = []) {
      const nodes = [...new Set([...ids.map(key => doc.getElementById(key)), ...extra])]
        .filter(node => node && node.parentNode === popup);
      if (!nodes.some(visible)) return;
      const menu = doc.createXULElement("menu");
      menu.id = "golden-gate-" + id;
      menu.setAttribute("label", label);
      const sub = doc.createXULElement("menupopup");
      sub.id = menu.id + "-popup";
      menu.append(sub);
      popup.insertBefore(menu, nodes.find(visible));
      menus.push(menu);
      // Move the hidden nodes too: Firefox may update media/translation state
      // asynchronously. Their visibility, disabled states and listeners stay native.
      for (const node of nodes) move(node, sub);
    }
    function imageOthers(linked) {
      const lens = [...popup.children].filter(node => /google\s*lens/i.test(node.getAttribute("label") || ""));
      group("image-others", "Outros", ["context-sendimage", "context-visual-search", "context-setDesktopBackground",
        ...(linked ? ["context-translate-selection"] : [])], lens);
    }
    function arrange() {
      if (!read("context-macos")) return;
      const context = window.gContextMenu;
      if (!context) return;
      // Media and editable organization is now part of macOS mode itself.
      // Retired per-content preferences cannot disable these arrangements.
      if (context.onImage || context.onCanvas) {
        hideInspection();
        if (context.onLink) group("image-links", "Links", ["context-openlinkinsplitview",
          "context-openlinkinusercontext-menu", "context-openlink", "context-openlinkprivate", "context-openlinksmartwindow",
          "context-previewlink", "context-bookmarklink", "context-savelink", "context-copyemail", "context-copyphone",
          "context-copylink", "context-stripOnShareLink", "context-sendlinktodevice"]);
        imageOthers(!!context.onLink);
        return;
      }
      if (context.onVideo) {
        hideInspection();
        group("video-controls", "Controles", ["context-media-playbackrate", "context-media-loop",
          "context-media-mute", "context-media-unmute", "context-viewvideo", "context-video-saveimage"]);
        group("video-sharing", "Compartilhar", ["context-savevideo", "context-copyvideourl", "context-sendvideo", "frame"]);
        return;
      }
      if (context.onTextInput || context.onEditable) {
        hideInspection();
        group("editable-controls", "Controles", ["context-undo", "context-redo", "context-cut", "context-copy",
          "context-paste", "context-paste-no-formatting", "context-delete", "context-selectall"]);
        return;
      }
      const selection = (context.isTextSelected || context.isContentSelected) && !context.onTextInput && !context.onEditable;
      const empty = !selection && !["onLink", "onImage", "onCanvas", "onVideo", "onAudio", "onTextInput", "onEditable"].some(key => context[key]);
      if (empty && read("context-hide-accessibility")) hide("context-inspect-a11y");
      if (!selection || !read("context-selection")) return;
      for (const id of ["context-bookmarklink", "context-savelink", "context-stripOnShareLink",
        "context-copy-link-to-highlight", "context-copy-clean-link-to-highlight", "context-inspect",
        "context-inspect-a11y", "context-viewsource", "context-viewpartialsource-selection",
        "context-print-selection", "context-take-screenshot", "context-use-mini-window",
        "context-ask-chat", "context-create-aitab", "context-turn-on-highlight-menu"]) hide(id);
      const linkIds = ["context-openlinkinsplitview", "context-openlinkinusercontext-menu", "context-openlink",
        "context-openlinkprivate", "context-openlinksmartwindow", "context-copylink", "context-copyemail",
        "context-copyphone", "context-sendlinktodevice", "context-previewlink"];
      const items = linkIds.map(id => doc.getElementById(id)).filter(visible);
      // Keep the leading actions, then a single Links submenu, then text actions.
      const anchor = doc.createComment("Golden Gate: selection actions");
      popup.prepend(anchor);
      for (const id of ["context-openlinkincurrent", "context-openlinkintab", "context-openlinkincontainertab"]) {
        const node = doc.getElementById(id); if (visible(node)) move(node, popup, anchor);
      }
      if (items.length) {
        const linksMenu = doc.createXULElement("menu");
        linksMenu.id = "golden-gate-selection-links";
        linksMenu.setAttribute("label", "Links");
        const sub = doc.createXULElement("menupopup");
        sub.id = "golden-gate-selection-links-popup";
        linksMenu.append(sub); popup.insertBefore(linksMenu, anchor);
        menus.push(linksMenu);
        for (const node of items) move(node, sub);
      }
      for (const id of ["context-copy", "context-selectall", "context-searchselect", "context-searchselect-private", "context-translate-selection"]) {
        const node = doc.getElementById(id); if (visible(node)) move(node, popup, anchor);
      }
      anchor.remove();
    }
    // Restore before Firefox computes context-dependent visibility. Arrange only
    // after its own popupshowing handler has prepared all native menu commands.
    const before = event => {
      markSurface(event.composedPath()[0]);
      if (event.target === popup) restore();
    };
    const after = event => { if (event.target === popup && !event.defaultPrevented) arrange(); };
    const closed = event => { if (event.target === popup) restore(); };
    const changed = () => { syncSurfaces(); restore(); if (popup.state === "open") arrange(); };
    doc.addEventListener("popupshowing", before, true);
    doc.addEventListener("popupshowing", after);
    doc.addEventListener("popuphidden", closed);
    window.addEventListener("golden-gate-appearance-changed", changed);
    window.addEventListener("unload", () => {
      restore(); doc.removeEventListener("popupshowing", before, true);
      doc.removeEventListener("popupshowing", after); doc.removeEventListener("popuphidden", closed);
      window.removeEventListener("golden-gate-appearance-changed", changed);
      for (const node of surfaces) {
        node.removeAttribute("data-gg-context-surface");
        node.removeAttribute("data-gg-menu-surface");
      }
      surfaces.clear();
    }, { once: true });
  },
});
