// Native Firefox VPN-menu regression test. Uses only an unregistered temporary
// profile, never a personal profile or a live VPN connection.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const firefox = process.argv[2];
if (!firefox || !fs.existsSync(firefox)) throw new Error("Pass firefox.exe as the first argument.");
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tempRoot = fs.realpathSync(os.tmpdir());
const qa = fs.mkdtempSync(path.join(tempRoot, "golden-gate-vpn-qa-"));
const profile = path.join(qa, "profile");
fs.mkdirSync(profile);
fs.cpSync(path.join(project, "chrome"), path.join(profile, "chrome"), { recursive: true });
const port = await new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const chosen = probe.address().port;
    probe.close(() => resolve(chosen));
  });
});
fs.writeFileSync(path.join(profile, "user.js"), fs.readFileSync(path.join(project, "configuration/user.js"), "utf8") +
  `\nuser_pref("marionette.port", ${port});\n` +
  'user_pref("browser.shell.checkDefaultBrowser", false);\n' +
  'user_pref("browser.aboutwelcome.enabled", false);\n' +
  'user_pref("browser.startup.homepage_override.mstone", "ignore");\n' +
  `user_pref("safari-golden-gate.updates.last-success", "${Date.now()}");\n` +
  `user_pref("safari-golden-gate.updates.last-attempt", "${Date.now()}");\n`);
const child = spawn(firefox, ["-headless", "-no-remote", "--marionette", "-profile", profile, "about:blank"], {
  windowsHide: true, stdio: "ignore", env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
});
let exited = false, launchError;
child.on("exit", () => { exited = true; });
child.on("error", error => { launchError = error; });
let socket, owned = false, id = 0, buffer = Buffer.alloc(0);
const pending = new Map();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function command(name, params = {}) {
  return new Promise((resolve, reject) => {
    const key = ++id;
    const timer = setTimeout(() => { pending.delete(key); reject(new Error("Timed out: " + name)); }, 20000);
    pending.set(key, { resolve, reject, timer });
    const message = Buffer.from(JSON.stringify([0, key, name, params]));
    socket.write(Buffer.concat([Buffer.from(message.length + ":"), message]));
  });
}
try {
  for (let attempt = 0; attempt < 80 && !exited && !launchError; attempt++) {
    socket = await new Promise(resolve => {
      const connection = net.createConnection(port, "127.0.0.1");
      connection.once("connect", () => resolve(connection));
      connection.once("error", () => { connection.destroy(); resolve(null); });
    });
    if (socket) break;
    await sleep(250);
  }
  if (!socket) throw launchError || new Error("Disposable Firefox did not start.");
  socket.on("data", bytes => {
    buffer = Buffer.concat([buffer, bytes]);
    while (true) {
      const colon = buffer.indexOf(58);
      if (colon < 0) break;
      const size = Number(buffer.subarray(0, colon).toString());
      if (buffer.length < colon + 1 + size) break;
      const reply = JSON.parse(buffer.subarray(colon + 1, colon + 1 + size).toString());
      buffer = buffer.subarray(colon + 1 + size);
      if (!Array.isArray(reply) || reply[0] !== 1) continue;
      const waiter = pending.get(reply[1]);
      if (!waiter) continue;
      pending.delete(reply[1]); clearTimeout(waiter.timer);
      if (reply[2]) waiter.reject(new Error(JSON.stringify(reply[2])));
      else waiter.resolve(reply[3]);
    }
  });
  await command("WebDriver:NewSession", { capabilities: { alwaysMatch: {} } });
  await command("Marionette:SetContext", { value: "chrome" });
  const execute = async script => (await command("WebDriver:ExecuteScript", { script, args: [], newSandbox: true })).value;
  const until = async (script, label) => {
    for (let attempt = 0; attempt < 60; attempt++) {
      if (await execute(script)) return;
      await sleep(100);
    }
    console.error("Native UI diagnostic", await execute(`return {
      label:${JSON.stringify(label)},controller:!!window.SafariGoldenGate,
      anchor:typeof window.PanelUI?._getPanelAnchor,ready:typeof window.PanelUI?.ensureReady,
      anchorName:window.PanelUI?._getPanelAnchor?.name,delayed:window.gBrowserInit?.delayedStartupFinished,
      main:window.PanelMultiView.getViewNode(document,"appMenu-mainView")?.outerHTML.slice(0,450),
      widget:document.getElementById("ipprotection-button")?.outerHTML.slice(0,900),
      settings:document.getElementById("appMenu-settings-button")?.outerHTML.slice(0,400),
      row:document.getElementById("golden-gate-vpn-button")?.outerHTML.slice(0,500),
      errors:Services.console.getMessageArray().map(m=>String(m)).filter(m=>/golden-gate|vpn-menu|TypeError/.test(m)).slice(-12)
    };`));
    throw new Error("Timed out waiting for " + label);
  };
  assert.equal(path.resolve(await execute('return Services.dirsvc.get("ProfD", Components.interfaces.nsIFile).path;')).toLowerCase(), profile.toLowerCase());
  owned = true;
  await until("return !!window.SafariGoldenGate;", "theme controller");
  await execute(`
    window.SafariGoldenGate.write("menu-animation", false);
    window.__ggVPNQA = {
      native: ChromeUtils.importESModule("moz-src:///browser/components/ipprotection/IPProtection.sys.mjs").IPProtection,
      cui: ChromeUtils.importESModule("moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs").CustomizableUI,
      proxy: ChromeUtils.importESModule("moz-src:///toolkit/components/ipprotection/IPPProxyManager.sys.mjs").IPPProxyManager,
      calls: {start:0,stop:0}
    };
    window.__ggVPNQA.native.init();
    window.__ggVPNQA.placement = JSON.stringify(window.__ggVPNQA.cui.getPlacementOfWidget("ipprotection-button"));
    for(const method of ["start", "stop"]) {
      const original = window.__ggVPNQA.proxy[method];
      if(typeof original === "function") {
        window.__ggVPNQA[method] = original;
        window.__ggVPNQA.proxy[method] = function(...args) {
          window.__ggVPNQA.calls[method]++;
          return original.apply(this,args);
        };
      }
    }
    return true;
  `);
  await until('return document.documentElement.hasAttribute("data-golden-gate-vpn-menu");', "VPN menu relocation");
  for (const scheme of [1, 0]) {
    await execute(`Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", ${scheme}); window.PanelUI.show(); return true;`);
    await until('return document.getElementById("appMenu-popup").state === "open";', "application menu");
    const paint = await execute(`
      const native = document.getElementById("ipprotection-button"), row = document.getElementById("golden-gate-vpn-button");
      const anchor = window.PanelUI._getPanelAnchor(native);
      return {nativeDisplay:getComputedStyle(native).display, nativeWidth:native.getBoundingClientRect().width,
        rows:document.querySelectorAll("#golden-gate-vpn-button").length,
        inMenu:!!row.closest("#appMenu-popup"),label:row.label,visible:row.getBoundingClientRect().width>0,
        height:row.getBoundingClientRect().height,settingsHeight:document.getElementById("appMenu-settings-button").getBoundingClientRect().height,
        anchor:!!anchor.closest("#PanelUI-menu-button"),
        next:row.nextElementSibling?.id,icon:getComputedStyle(row).listStyleImage,
        iconWidth:row.querySelector(".toolbarbutton-icon")?.getBoundingClientRect().width || 0,
        textX:row.querySelector(".toolbarbutton-text").getBoundingClientRect().x,
        historyTextX:document.querySelector("#appMenu-history-button .toolbarbutton-text").getBoundingClientRect().x,
        unchanged:JSON.stringify(window.__ggVPNQA.cui.getPlacementOfWidget("ipprotection-button"))===window.__ggVPNQA.placement};
    `);
    console.log("VPN menu", scheme === 1 ? "light" : "dark", paint);
    assert.equal(paint.nativeDisplay, "none"); assert.equal(paint.nativeWidth, 0);
    assert.equal(paint.rows, 1); assert.equal(paint.inMenu, true); assert.equal(paint.visible, true);
    assert.match(paint.label, /VPN/); assert.equal(paint.anchor, true); assert.equal(paint.unchanged, true);
    assert.equal(paint.next, "appMenu-history-button", "VPN is immediately above History");
    assert.equal(paint.icon, "none"); assert.equal(paint.iconWidth, 0, "VPN item has no leading icon");
    assert.ok(Math.abs(paint.textX - paint.historyTextX) <= 1, "VPN label aligns with History");
    assert.ok(Math.abs(paint.height - paint.settingsHeight) <= 2, "VPN row follows the other menu rows");
    await execute('document.getElementById("golden-gate-vpn-button").doCommand(); return true;');
    await until('return document.getElementById("PanelUI-ipprotection")?.closest("panel")?.state === "open";', "native VPN panel");
    assert.equal(await execute('return !!document.getElementById("PanelUI-ipprotection-content").querySelector("ipprotection-content");'), true, "Native VPN controller initializes its real content");
    assert.equal(await execute('return document.getElementById("appMenu-popup").state;'), "closed");
    await execute('document.getElementById("PanelUI-ipprotection").closest("panel").hidePopup(); return true;');
    await until('return !document.getElementById("PanelUI-ipprotection")?.closest("panel") || document.getElementById("PanelUI-ipprotection").closest("panel").state === "closed";', "VPN dismissal");
  }
  await execute('document.documentElement.setAttribute("customizing","true"); return true;');
  assert.notEqual(await execute('return getComputedStyle(document.getElementById("ipprotection-button")).display;'), "none", "Native widget stays available in toolbar customization");
  await execute('document.documentElement.removeAttribute("customizing"); document.getElementById("ipprotection-button").hidden=true;return true;');
  await until('return !document.documentElement.hasAttribute("data-golden-gate-vpn-menu") && document.getElementById("golden-gate-vpn-button").hidden;', "unavailable VPN fallback");
  await execute('document.getElementById("ipprotection-button").hidden=false;return true;');
  await until('return document.documentElement.hasAttribute("data-golden-gate-vpn-menu");', "VPN restored");
  const summary = await execute(`
    const qa=window.__ggVPNQA;
    for(const method of ["start","stop"]) if(qa[method]) qa.proxy[method]=qa[method];
    return {calls:qa.calls,unchanged:JSON.stringify(qa.cui.getPlacementOfWidget("ipprotection-button"))===qa.placement,
      version:Services.appinfo.version,profile:Services.dirsvc.get("ProfD",Components.interfaces.nsIFile).path};
  `);
  assert.deepEqual(summary.calls, {start:0,stop:0}, "Opening and relocating VPN never starts or stops the connection");
  assert.equal(summary.unchanged, true);
  console.log("PASS: text-only VPN above History in both palettes, label alignment, real panel commands, customization, availability, and no connection/placement changes.", summary);
} finally {
  if (socket && owned) { try { await command("Marionette:Quit", { flags: ["eAttemptQuit"] }); } catch {} }
  socket?.destroy();
  for (const waiter of pending.values()) clearTimeout(waiter.timer);
  if (!owned && !exited) child.kill();
  for (let attempt = 0; attempt < 30 && !exited; attempt++) await sleep(100);
  child.unref();
  // Delete only this runner's validated, newly-created task directory.
  const resolvedQA = fs.realpathSync(qa);
  if (path.dirname(resolvedQA).toLowerCase() !== tempRoot.toLowerCase() ||
      !path.basename(resolvedQA).startsWith("golden-gate-vpn-qa-")) throw new Error("Unsafe QA cleanup path.");
  if (exited) fs.rmSync(resolvedQA, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  else console.log("Temporary test profile retained because Firefox has not exited:", resolvedQA);
}
