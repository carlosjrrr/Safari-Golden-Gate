// Native CSS regression test, restricted to a new disposable Firefox profile.
// Requires the installed AutoConfig loader; never attaches to a personal profile.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const firefox = process.argv[2];
const adaptiveOnly = process.argv.includes('--adaptive-only');
const splitPillOnly = process.argv.includes('--split-pill-only');
const privateOnly = process.argv.includes('--private-only');
if (!firefox || !fs.existsSync(firefox)) throw new Error("Pass firefox.exe as the first argument.");
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const qa = fs.mkdtempSync(path.join(os.tmpdir(), "golden-gate-toolbar-glass-qa-"));
const profile = path.join(qa, "profile");
fs.mkdirSync(profile);
fs.cpSync(path.join(project, "chrome"), path.join(profile, "chrome"), { recursive: true });
// Capture the old appearance first, then load the new user sheet explicitly.
const qaChrome = path.join(profile, "chrome/userChrome.css");
let qaChromeContent = fs.readFileSync(qaChrome, "utf8").replace('@import "golden-gate-toolbar-glass.css";', "");
if(privateOnly)qaChromeContent=fs.readFileSync(qaChrome,'utf8');
if(process.argv.includes('--bookmark-baseline')) qaChromeContent=qaChromeContent.replace('@import "golden-gate-bookmark-dialog.css";', '');
fs.writeFileSync(qaChrome, qaChromeContent);
fs.writeFileSync(path.join(profile, "user.js"), fs.readFileSync(path.join(project, "configuration/user.js"), "utf8") +
  '\nuser_pref("marionette.port", 2832);\nuser_pref("browser.shell.checkDefaultBrowser", false);\nuser_pref("browser.aboutwelcome.enabled", false);\nuser_pref("browser.startup.homepage_override.mstone", "ignore");\n' +
  // Keep automatic checks enabled for default coverage, but within the normal
  // daily cooldown so disposable UI tests never contact GitHub automatically.
  'user_pref("safari-golden-gate.updates.last-success", "' + Date.now() + '");\n' +
  'user_pref("safari-golden-gate.updates.last-attempt", "' + Date.now() + '");\n');
await new Promise((resolve, reject) => {
  const probe = net.createServer(); probe.once("error", reject);
  probe.listen(2832, "127.0.0.1", () => probe.close(resolve));
});
const child = spawn(firefox, ["-headless", "-no-remote", "--marionette", "-profile", profile, "about:blank"], {
  windowsHide: true, stdio: "ignore", env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
});
child.on("error", error => console.error(error));
let exited = false;
child.on("exit", () => { exited = true; });
let socket, owned = false, id = 0, buffer = Buffer.alloc(0);
let fixtureServer;
const pending = new Map();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function command(name, params = {}) {
  return new Promise((resolve, reject) => {
    const key = ++id;
    const timer = setTimeout(() => { pending.delete(key); reject(new Error("Timed out: " + name)); }, 25000);
    pending.set(key, { resolve, reject, timer });
    const message = Buffer.from(JSON.stringify([0, key, name, params]));
    socket.write(Buffer.concat([Buffer.from(message.length + ":"), message]));
  });
}
try {
  for (let attempt = 0; attempt < 80; attempt++) {
    socket = await new Promise(resolve => {
      const connection = net.createConnection(2832, "127.0.0.1");
      connection.once("connect", () => resolve(connection));
      connection.once("error", () => { connection.destroy(); resolve(null); });
    });
    if (socket) break;
    await sleep(250);
  }
  if (!socket) throw new Error("Firefox automation did not start.");
  socket.on("data", bytes => {
    buffer = Buffer.concat([buffer, bytes]);
    while (true) {
      const colon = buffer.indexOf(58); if (colon < 0) break;
      const size = Number(buffer.subarray(0, colon).toString());
      if (buffer.length < colon + 1 + size) break;
      const reply = JSON.parse(buffer.subarray(colon + 1, colon + 1 + size).toString());
      buffer = buffer.subarray(colon + 1 + size);
      if (!Array.isArray(reply) || reply[0] !== 1) continue;
      const waiter = pending.get(reply[1]); if (!waiter) continue;
      pending.delete(reply[1]); clearTimeout(waiter.timer);
      if (reply[2]) waiter.reject(new Error(JSON.stringify(reply[2]))); else waiter.resolve(reply[3]);
    }
  });
  await command("WebDriver:NewSession", { capabilities: { alwaysMatch: process.argv.includes('--close-dialog-only') ? {unhandledPromptBehavior:'ignore'} : {} } });
  await command("Marionette:SetContext", { value: "chrome" });
  const execute = async script => (await command("WebDriver:ExecuteScript", { script, args: [], newSandbox: true })).value;
  assert.equal(path.resolve(await execute('return Services.dirsvc.get("ProfD", Components.interfaces.nsIFile).path;')).toLowerCase(), profile.toLowerCase());
  owned = true;
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await execute("return !!window.SafariGoldenGate;")) break;
    await sleep(250);
  }
  if (!privateOnly && !splitPillOnly && !adaptiveOnly && !process.argv.includes("--interface-only") && !process.argv.includes("--controls-only") && !process.argv.includes("--menu-glass-only") && !process.argv.includes("--buttons-only") && !process.argv.includes("--context-only") && !process.argv.includes("--bookmarks-only") && !process.argv.includes("--translations-only") && !process.argv.includes("--native-panels-only") && !process.argv.includes("--close-dialog-only") && !process.argv.includes("--home-settings-only") && !process.argv.includes("--safari-home-only") && !process.argv.includes("--toolbar-divider-only")) {
  await execute('Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", 1); window.gBrowser.addTab("about:blank", { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); return true;');
  await sleep(700);
  const snapshot = () => execute(`
    const root = document.documentElement;
    const probes = {
      navigation: ["#back-button", "::before"],
      reload: ["#reload-button", "::before"],
      sidebar: ["#sidebar-button", "::before"],
      menu: ["#PanelUI-menu-button", "::before"],
      actions: ["#nav-bar-customization-target", "::after"],
      plus: ["#new-tab-button", null],
      url: ["#urlbar .urlbar-input-container", null],
      selectedTab: [".tabbrowser-tab[selected] .tab-background", null],
      inactiveTab: [".tabbrowser-tab:not([selected]) .tab-background", null],
    };
    const result = { dark: root.hasAttribute("data-golden-gate-color-scheme"), surfaces: {}, geometry: {} };
    for (const [name, [selector, pseudo]] of Object.entries(probes)) {
      const el = document.querySelector(selector);
      if (!el) { result.surfaces[name] = null; continue; }
      const style = window.getComputedStyle(el, pseudo);
      const rect = el.getBoundingClientRect();
      result.surfaces[name] = { background: style.backgroundColor, image: style.backgroundImage, filter: style.backdropFilter, shadow: style.boxShadow, color: style.color, width: style.width, height: style.height };
      result.geometry[name] = { width: rect.width, height: rect.height };
    }
    return result;
  `);
  const originalLight = await snapshot();
  await execute('Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", 0); return true;');
  await sleep(250);
  const originalDark = await snapshot();
  assert.equal(originalDark.dark, true);
  await execute(`
    const sheet = Services.dirsvc.get("ProfD", Components.interfaces.nsIFile);
    sheet.append("chrome"); sheet.append("golden-gate-toolbar-glass.css");
    window.windowUtils.loadSheetUsingURIString(Services.io.newFileURI(sheet).spec, Components.interfaces.nsIDOMWindowUtils.USER_SHEET);
    return true;
  `);
  // Native tab backgrounds transition; sample only after they have settled.
  await sleep(600);
  const dark = await snapshot();
  assert.equal(dark.dark, true);
  for (const [name, surface] of Object.entries(dark.surfaces)) {
    assert.ok(surface, name + " exists in dark mode");
    assert.equal(surface.filter, "blur(12px) brightness(1.1) saturate(1.65)", name + " uses dark Glasses 2");
    assert.ok(surface.image.includes("radial-gradient"), name + " has soft glass reflections");
    assert.equal(surface.color, originalDark.surfaces[name].color, name + " preserves dark text/icon colour");
  }
  assert.deepEqual(dark.geometry, originalDark.geometry, "Dark glass preserves control dimensions");
  assert.notEqual(dark.surfaces.selectedTab.background, dark.surfaces.inactiveTab.background, "Selected dark tab stays distinguishable");
  assert.equal(dark.surfaces.selectedTab.background, "rgba(120, 120, 128, 0.48)", "Active dark tab has a stronger light surface");
  const darkPng = await execute(`const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas"); canvas.width = window.innerWidth; canvas.height = 90; canvas.getContext("2d").drawWindow(window, 0, 0, canvas.width, canvas.height, "white"); return canvas.toDataURL("image/png").split(",")[1];`);
  fs.writeFileSync(path.join(qa, "dark-toolbar.png"), Buffer.from(darkPng, "base64"));
  await execute('Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", 1); return true;');
  await sleep(250);
  const light = await snapshot();
  assert.equal(light.dark, false);
  for (const [name, surface] of Object.entries(light.surfaces)) {
    assert.ok(surface, name + " exists");
    assert.equal(surface.filter, "blur(3px) brightness(1) saturate(1.95)", name + " uses Glasses 1 field glass");
  }
  assert.notEqual(light.surfaces.selectedTab.background, light.surfaces.inactiveTab.background, "Selected tab stays distinguishable");
  assert.equal(light.surfaces.selectedTab.background, "rgba(255, 255, 255, 0.82)", "Active light tab is white");
  assert.equal(light.surfaces.inactiveTab.background, "rgba(225, 225, 230, 0.55)", "Inactive light tabs are grey");
  assert.deepEqual(light.geometry, originalLight.geometry, "Glass preserves control dimensions");
  for (const surface of Object.values(originalLight.surfaces)) assert.equal(surface.filter, "none");
  const png = await execute(`const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas"); canvas.width = window.innerWidth; canvas.height = 90; canvas.getContext("2d").drawWindow(window, 0, 0, canvas.width, canvas.height, "white"); return canvas.toDataURL("image/png").split(",")[1];`);
  fs.writeFileSync(path.join(qa, "light-toolbar.png"), Buffer.from(png, "base64"));
  fs.writeFileSync(path.join(qa, "surfaces.json"), JSON.stringify({ light, dark, originalLight, originalDark }, null, 2));
  assert.equal(await execute('return window.SafariGoldenGate.read("liquid-glass");'), true, "Glass stays enabled by default");
  await execute("window.SafariGoldenGate.open(window); return true;");
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await execute('return !!window.gBrowser.selectedBrowser.contentDocument?.getElementById("setting-liquid-glass");')) break;
    await sleep(250);
  }
  assert.equal(await execute('return window.gBrowser.selectedBrowser.contentDocument.getElementById("glass-title").textContent;'), "Liquid Glass");
  assert.equal(await execute('return window.gBrowser.selectedBrowser.contentDocument.querySelectorAll("#glass-settings .setting-row").length;'), 4);
  assert.equal(await execute('return window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-liquid-glass").checked;'), true);
  // Exercise the real switch in both palettes without restarting the browser.
  for (const [scheme, filter] of (process.argv.includes("--url-only") ? [] : [[1, "blur(3px) brightness(1) saturate(1.95)"], [0, "blur(12px) brightness(1.1) saturate(1.65)"]])) {
    await execute(`Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", ${scheme}); return true;`);
    await sleep(600);
    const areas = { url: ["url"], buttons: ["navigation", "reload", "sidebar", "menu", "actions", "plus"], tabs: ["selectedTab", "inactiveTab"] };
    const baseline = scheme === 1 ? originalLight : originalDark;
    for (const [area, probes] of Object.entries(areas)) {
      assert.equal(await execute(`return window.SafariGoldenGate.read("liquid-glass-${area}");`), true, area + " enabled by default");
      await execute(`window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-liquid-glass-${area}").click(); return true;`);
      await sleep(600);
      const checkArea = async () => {
        for (const [name, surface] of Object.entries((await snapshot()).surfaces)) {
          const off = probes.includes(name);
          assert.equal(surface.filter, off ? "none" : filter, name + " follows only its area switch");
          if (off) {
            assert.equal(surface.background, baseline.surfaces[name].background, name + " restores original background");
            assert.equal(surface.shadow, baseline.surfaces[name].shadow, name + " restores original shadow");
          }
        }
      };
      await checkArea();
      await execute('window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-liquid-glass").click(); return true;');
      await sleep(600);
      for (const surface of Object.values((await snapshot()).surfaces)) assert.equal(surface.filter, "none");
      assert.equal(await execute(`return window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-liquid-glass-${area}").disabled;`), true);
      await execute('window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-liquid-glass").click(); return true;');
      await sleep(600);
      assert.equal(await execute(`return window.SafariGoldenGate.read("liquid-glass-${area}");`), false, "Master preserves individual choice");
      assert.equal(await execute(`return window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-liquid-glass-${area}").disabled;`), false);
      await checkArea();
      await execute("Services.prefs.savePrefFile(null); return true;");
      assert.ok(fs.readFileSync(path.join(profile, "prefs.js"), "utf8").includes(`user_pref("safari-golden-gate.appearance.liquid-glass.${area}", false)`), "Area preference saved");
      await execute(`window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-liquid-glass-${area}").click(); return true;`);
      await sleep(600);
    }
    await execute(`Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", ${scheme}); window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-liquid-glass").click(); return true;`);
    await sleep(600);
    assert.equal(await execute('return window.SafariGoldenGate.read("liquid-glass");'), false);
    assert.equal(await execute('return document.documentElement.hasAttribute("data-golden-gate-liquid-glass");'), false);
    for (const [name, surface] of Object.entries((await snapshot()).surfaces)) assert.equal(surface.filter, "none", name + " glass switches off");
    await execute("Services.prefs.savePrefFile(null); return true;");
    assert.match(fs.readFileSync(path.join(profile, "prefs.js"), "utf8"), /user_pref\("safari-golden-gate\.appearance\.liquid-glass", false\)/, "Choice is saved to the profile");
    await execute('window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-liquid-glass").click(); return true;');
    await sleep(600);
    assert.equal(await execute('return window.SafariGoldenGate.read("liquid-glass");'), true);
    for (const [name, surface] of Object.entries((await snapshot()).surfaces)) assert.equal(surface.filter, filter, name + " glass switches back on");
  }
  // Width is independent of glass. Exercise the actual native range control,
  // input preview, release/save, tab alignment, keyboard support and reset.
  assert.equal(await execute('return window.SafariGoldenGate.read("urlbar-width");'), 218);
  assert.equal(await execute('return window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-urlbar-width").type;'), "range");
  assert.equal(await execute('try { window.SafariGoldenGate.preview("urlbar-width", 218); return "ok"; } catch (error) { return error.message; }'), "ok");
  const layout = () => execute(`
    const url = document.getElementById("urlbar-container").getBoundingClientRect();
    const tab = Array.from(document.querySelectorAll(".tab-background")).map(el => el.getBoundingClientRect()).find(rect => rect.width > 0 && rect.left > url.right);
    const doc = window.gBrowser.selectedBrowser.contentDocument;
    return { width: url.width, gap: tab ? tab.left - url.right : null, output: doc.querySelector(".range-value").value,
      preference: window.SafariGoldenGate.read("urlbar-width"), status: doc.getElementById("status").textContent,
      css: document.documentElement.style.getPropertyValue("--personal-compact-urlbar-width") };
  `);
  for (const scheme of [1, 0]) {
    await execute(`Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", ${scheme}); return true;`);
    for (const width of [160, 420, 218]) {
      await execute(`const el = window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-urlbar-width"); el.value = ${width}; el.dispatchEvent(new el.ownerDocument.defaultView.Event("input", {bubbles:true})); return true;`);
      await sleep(600);
      const measured = await layout();
      assert.equal(measured.width, width, "URL width previews live: " + JSON.stringify(measured));
      assert.ok(measured.gap !== null && Math.abs(measured.gap - 6) < 1, "Tabs retain the 6px gap: " + measured.gap);
      assert.equal(measured.output, width + " px");
      await execute('const el = window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-urlbar-width"); el.dispatchEvent(new el.ownerDocument.defaultView.Event("change", {bubbles:true})); return true;');
      // Firefox omits user values equal to their registered default.
      if (width !== 218) assert.ok(fs.readFileSync(path.join(profile, "prefs.js"), "utf8").includes(`user_pref("safari-golden-gate.appearance.urlbar-width", ${width})`));
    }
  }
  await execute('window.SafariGoldenGate.write("urlbar-width", 999); return true;');
  assert.equal(await execute('return window.SafariGoldenGate.read("urlbar-width");'), 420, "Clamp oversized preferences");
  await execute('window.SafariGoldenGate.write("urlbar-width", 0); return true;');
  assert.equal(await execute('return window.SafariGoldenGate.read("urlbar-width");'), 160);
  await execute('window.SafariGoldenGate.write("urlbar-width", 219); return true;');
  assert.equal(await execute('return window.SafariGoldenGate.read("urlbar-width");'), 220, "Round to slider step");
  assert.equal(await execute('try { window.SafariGoldenGate.write("urlbar-width", NaN); return false; } catch (_) { return true; }'), true);
  await execute('window.gBrowser.selectedBrowser.contentDocument.querySelector(".range-reset").click(); return true;');
  await sleep(600);
  assert.equal((await layout()).width, 218, "Reset restores original width");
  // The browser handles arrow keys on the native range, preserving accessibility.
  await execute('window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-urlbar-width").focus(); return true;');
  await command("WebDriver:PerformActions", {actions:[{type:"key", id:"keyboard", actions:[{type:"keyDown", value:"\uE014"}, {type:"keyUp", value:"\uE014"}]}]});
  await sleep(600);
  assert.equal((await layout()).width, 220, "Right arrow increases width by one step");
  await execute('window.gBrowser.selectedBrowser.contentDocument.querySelector(".range-reset").click(); return true;');
  for (const [name, scheme] of [["light", 1], ["dark", 0]]) {
    await execute(`Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", ${scheme}); return true;`);
    await sleep(300);
    const png = await execute(`const doc = window.gBrowser.selectedBrowser.contentDocument; const win = doc.defaultView; const canvas = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas"); canvas.width = win.innerWidth; canvas.height = Math.max(win.innerHeight, doc.documentElement.scrollHeight); canvas.getContext("2d").drawWindow(win, 0, 0, canvas.width, canvas.height, "white"); return canvas.toDataURL("image/png").split(",")[1];`);
    fs.writeFileSync(path.join(qa, "settings-" + name + ".png"), Buffer.from(png, "base64"));
  }
  const longHost = "first-subdomain.second-subdomain.third-subdomain.example.com";
  const testUrl = "https://" + longHost + "/a/very/long/path/".repeat(10) + "?check=address-origin";
  for (const scheme of [1, 0]) {
    for (const width of [160, 218, 420]) {
      await execute(`
        Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", ${scheme});
        window.SafariGoldenGate.write("urlbar-width", ${width});
        window.gURLBar.blur(); window.gBrowser.selectedBrowser.focus();
        window.gURLBar.setURI({uri: Services.io.newURI(${JSON.stringify(testUrl)}), hideSearchTerms:true});
        return true;
      `);
      await sleep(600);
      const address = await execute(`const bar = window.gURLBar, input = bar.inputField; return {value:input.value, full:bar.untrimmedValue, scroll:input.scrollLeft, max:input.scrollLeftMax, align:window.getComputedStyle(input).textAlign, focused:bar.focused, proxy:bar.getAttribute("pageproxystate")};`);
      assert.ok(address.value.startsWith(longHost), "URL starts at host, without HTTPS: " + JSON.stringify(address));
      assert.equal(address.full, testUrl, "Canonical URL is preserved");
      assert.equal(address.align, "left");
      assert.equal(address.scroll, 0, "Long URL starts at the beginning");
      assert.ok(address.max > 0, "Test address really overflows");
      await execute('window.gURLBar.inputField.scrollLeft = window.gURLBar.inputField.scrollLeftMax; return true;');
      await sleep(200);
      assert.equal(await execute('return window.gURLBar.inputField.scrollLeft;'), 0, "Resting URL cannot remain scrolled to its tail");
    }
    await execute('window.gURLBar.focus(); const input = window.gURLBar.inputField; input.setSelectionRange(input.value.length, input.value.length); input.scrollLeft = input.scrollLeftMax; return true;');
    await sleep(250);
    assert.ok(await execute('return window.gURLBar.inputField.scrollLeft > 0;'), "Editing can still scroll to the end");
    await execute('window.gURLBar.blur(); window.gBrowser.selectedBrowser.focus(); return true;');
    await sleep(250);
    assert.equal(await execute('return window.gURLBar.inputField.scrollLeft;'), 0, "Blur restores the visible host");
    const png = await execute(`const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas"); canvas.width=window.innerWidth; canvas.height=90; canvas.getContext("2d").drawWindow(window,0,0,canvas.width,canvas.height,"white"); return canvas.toDataURL("image/png").split(",")[1];`);
    fs.writeFileSync(path.join(qa, "address-origin-" + scheme + ".png"), Buffer.from(png,"base64"));
  }
  }
  if (splitPillOnly || adaptiveOnly || process.argv.includes("--interface-only") || process.argv.includes("--context-only") || process.argv.includes("--bookmarks-only") || process.argv.includes("--translations-only") || process.argv.includes("--native-panels-only")) await execute('const file=Services.dirsvc.get("ProfD", Components.interfaces.nsIFile); file.append("chrome"); file.append("golden-gate-toolbar-glass.css"); window.windowUtils.loadSheetUsingURIString(Services.io.newFileURI(file).spec, Components.interfaces.nsIDOMWindowUtils.USER_SHEET); return true;');
  if (privateOnly) {
    const initialHandles=await command('WebDriver:GetWindowHandles');
    const regularHandle=(initialHandles.value||initialHandles)[0];
    const chromePaint=()=>execute(`const root=document.documentElement,c=e=>{if(!e)return null;const s=getComputedStyle(e);return {background:s.backgroundColor,color:s.color,fill:s.fill,filter:s.filter,border:s.borderColor};},el=q=>c(document.querySelector(q));return {private:root.getAttribute('privatebrowsingmode'),dark:root.getAttribute('data-golden-gate-color-scheme'),nativeDark:window.matchMedia('(prefers-color-scheme:dark)').matches,nav:el('#nav-bar'),tabs:el('#TabsToolbar'),url:el('#urlbar .urlbar-input-container'),input:el('#urlbar-input'),reload:el('#reload-button .toolbarbutton-icon'),selected:el('.tabbrowser-tab[selected] .tab-background'),label:el('.tabbrowser-tab[selected] .tab-label'),sidebar:el('#sidebar-main')};`);
    await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',1);return true;`);await sleep(650);
    const regularBefore=await chromePaint();
    await execute(`window.__ggPrivateQA=window.OpenBrowserWindow({private:true});return true;`);
    for(let i=0;i<80;i++){if(await execute(`return !!window.__ggPrivateQA?.gBrowserInit?.delayedStartupFinished;`))break;await sleep(100);}
    const handleReply=await command('WebDriver:GetWindowHandles'),handles=handleReply.value||handleReply;
    await command('WebDriver:SwitchToWindow',{handle:handles.find(h=>h!==regularHandle)});
    await command('Marionette:SetContext',{value:'content'});await command('WebDriver:Navigate',{url:'about:privatebrowsing'});await command('Marionette:SetContext',{value:'chrome'});
    await execute(`window.gBrowser.addTrustedTab('about:privatebrowsing');return true;`);await sleep(250);
    let privateCases=0;
    for(const layout of ['horizon','focus','cupertino'])for(const scheme of [1,0])for(const glass of [true,false]) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('interface-layout','${layout}');window.SafariGoldenGate.write('liquid-glass',${glass});return true;`);await sleep(200);
      const chrome=await chromePaint(),ink=scheme===1?'rgb(28, 28, 30)':'rgb(245, 245, 247)';
      assert.equal(chrome.private,'temporary');assert.equal(chrome.nav.color,ink);assert.equal(chrome.input.color,ink);assert.equal(chrome.label.color,ink);assert.equal(chrome.reload.fill,ink);assert.equal(chrome.nav.background,scheme===1?'rgb(241, 236, 246)':'rgb(33, 27, 43)');
      assert.equal(chrome.reload.filter,scheme===1?'brightness(0)':'brightness(0) invert(1)');
      assert.equal(await execute(`return getComputedStyle(document.querySelector('#navigator-toolbox .titlebar-close .toolbarbutton-icon')).filter;`),'none','Traffic lights keep their actual colours');
      assert.equal(await execute(`const {PrivateBrowsingUtils}=ChromeUtils.importESModule('resource://gre/modules/PrivateBrowsingUtils.sys.mjs');return PrivateBrowsingUtils.isWindowPrivate(window);`),true);
      await command('Marionette:SetContext',{value:'content'});
      const page=await execute(`const r=document.documentElement,s=getComputedStyle(r),b=getComputedStyle(document.body),h=document.querySelector('content-search-handoff-ui');return {classes:r.className,scheme:s.colorScheme,background:s.backgroundColor,text:b.color,tagline:getComputedStyle(document.querySelector('.nova-tagline')).color,link:getComputedStyle(document.querySelector('#private-browsing-myths')).color,search:{background:getComputedStyle(h).getPropertyValue('--content-search-handoff-ui-background-color').trim(),color:getComputedStyle(h).getPropertyValue('--content-search-handoff-ui-color').trim()},normalHome:!!document.querySelector('#gg-home-recent,.gg-lock-profile')};`);
      assert.equal(page.classes,'private');assert.equal(page.scheme,scheme===1?'light':'dark');assert.equal(page.text,ink);assert.equal(page.tagline,ink);assert.equal(page.background,scheme===1?'rgb(245, 241, 250)':'rgb(33, 27, 43)');assert.equal(page.search.color,scheme===1?'#1c1c1e':'#f5f5f7');assert.equal(page.normalHome,false,'Private Browsing never receives normal-profile Home data');
      if(process.argv.includes('--keep-qa')&&layout==='horizon'&&glass){const shot=await command('WebDriver:TakeScreenshot',{full:false});fs.writeFileSync(path.join(qa,'private-page-'+scheme+'.png'),Buffer.from(shot.value,'base64'));}
      await command('Marionette:SetContext',{value:'chrome'});
      if(layout!=='horizon'){
        await command('WebDriver:PerformActions',{actions:[{type:'key',id:'private-shortcuts',actions:[{type:'keyDown',value:'\uE009'},{type:'keyDown',value:'k'},{type:'keyUp',value:'k'},{type:'keyUp',value:'\uE009'}]}]});await sleep(90);
        assert.equal(await execute(`return document.documentElement.getAttribute('data-golden-gate-spotlight');`),'open');assert.equal((await chromePaint()).input.color,ink);
        await command('WebDriver:PerformActions',{actions:[{type:'key',id:'private-shortcuts',actions:[{type:'keyDown',value:'\uE00C'},{type:'keyUp',value:'\uE00C'}]}]});
      }
      await execute(`window.PanelUI.show();return true;`);await sleep(250);
      const menu=await execute(`const p=document.getElementById('appMenu-popup'),e=p.querySelector('.subviewbutton:not([hidden]) .toolbarbutton-text');return {state:p.state,ink:e?getComputedStyle(e).color:getComputedStyle(p).color};`);
      assert.equal(menu.state,'open');assert.notEqual(menu.ink,'rgba(0, 0, 0, 0)');await execute(`window.PanelUI.hide();return true;`);await sleep(180);
      if(layout==='horizon') {
        await execute(`const b=[...document.querySelectorAll('.private-browsing-indicator-button')].find(e=>e.getBoundingClientRect().width>0);b.doCommand();return true;`);
        for(let i=0;i<20;i++){if(await execute(`return document.getElementById('private-browsing-info-panel').state==='open';`))break;await sleep(100);}
        const info=await execute(`const p=document.getElementById('private-browsing-info-panel');return {state:p.state,ink:getComputedStyle(p).color};`);
        assert.equal(info.state,'open','Native private-information button retains its command');assert.equal(info.ink,scheme===1?'rgba(0, 0, 0, 0.88)':'rgb(255, 255, 255)');
        await execute(`document.getElementById('private-browsing-info-panel').hidePopup();return true;`);
      }
      if(process.argv.includes('--keep-qa')&&glass){const png=await execute(`const c=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');c.width=window.innerWidth;c.height=110;c.getContext('2d').drawWindow(window,0,0,c.width,c.height,'white');return c.toDataURL('image/png').split(',')[1];`);fs.writeFileSync(path.join(qa,`private-toolbar-${layout}-${scheme}.png`),Buffer.from(png,'base64'));}
      privateCases++;
    }
    await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',1);window.SafariGoldenGate.write('interface-layout','horizon');window.SafariGoldenGate.write('liquid-glass',true);return true;`);await sleep(180);
    await command('WebDriver:SwitchToWindow',{handle:regularHandle});await sleep(650);
    assert.deepEqual(await chromePaint(),regularBefore,'The ordinary browser window is visually unchanged');
    assert.equal(await execute(`return getComputedStyle(document.documentElement).getPropertyValue('--gg-private-frame').trim();`),'','Private palette never matches normal browser windows');
    await command('Marionette:SetContext',{value:'content'});await command('WebDriver:Navigate',{url:'about:privatebrowsing'});
    assert.equal(await execute(`return getComputedStyle(document.documentElement).getPropertyValue('--gg-private-page-canvas').trim();`),'','Non-private warning page remains untouched');await command('Marionette:SetContext',{value:'chrome'});
    console.log('PASS private-window palettes:',privateCases,'layout/palette/glass cases; native private mode, page, Spotlight, menus and normal-window isolation.');
  } else if (splitPillOnly) {
    await execute(`window.__ggSplitQAOriginal=window.gBrowser.selectedTab;window.__ggSplitQAa=window.gBrowser.addTrustedTab('about:blank');window.__ggSplitQAb=window.gBrowser.addTrustedTab('about:blank');window.gBrowser.addTabSplitView([window.__ggSplitQAa,window.__ggSplitQAb],{insertBefore:window.__ggSplitQAa,trigger:'menu_open'});window.gBrowser.selectedTab=window.__ggSplitQAa;return true;`);await sleep(250);
    const pairPaint=()=>execute(`const w=window.__ggSplitQAa.splitview,r=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};},s=(e,p)=>{const c=getComputedStyle(e,p);return {rect:r(e),background:c.backgroundColor,image:c.backgroundImage,shadow:c.boxShadow,filter:c.backdropFilter,radius:c.borderRadius,position:c.position,content:c.content,opacity:c.opacity,border:c.border,borderWidths:[c.borderTopWidth,c.borderRightWidth,c.borderBottomWidth,c.borderLeftWidth],padding:c.padding,margin:c.margin,display:c.display,width:c.width,height:c.height,top:c.top};};return {active:w.hasAttribute('hasactivetab'),panes:window.gBrowser.activeSplitView?.tabs.length,wrapper:s(w),surface:s(w,'::before'),separator:s(w,'::after'),tabs:w.tabs.map(t=>({tab:s(t),stack:s(t.querySelector('.tab-stack')),background:s(t.querySelector('.tab-background'))})),spotlight:document.documentElement.hasAttribute('data-golden-gate-spotlight')};`);
    await execute(`window.__ggLongTabTitle='Título completo que deve ser cortado no limite da guia sem reticências. '.repeat(8);for(const t of [window.__ggSplitQAOriginal,window.__ggSplitQAa,window.__ggSplitQAb])t.label=window.__ggLongTabTitle;return true;`);
    let cases=0;
    for(const layout of ['horizon','focus','cupertino'])for(const vertical of [false,true])for(const scheme of [1,0])for(const glass of [true,false]) {
      await execute(`window.SafariGoldenGate.write('interface-layout','${layout}');Services.prefs.setBoolPref('sidebar.verticalTabs',${vertical});Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('liquid-glass',${glass});return true;`);await sleep(160);
      for(const active of [true,false]) {
        await execute(`window.gBrowser.selectedTab=window.${active?'__ggSplitQAa':'__ggSplitQAOriginal'};return true;`);await sleep(100);
        const p=await pairPaint();assert.equal(p.active,active);assert.equal(p.separator.opacity,'1','Divider stays visible inside and outside Split View');
        const titles=await execute(`return [window.__ggSplitQAOriginal,window.__ggSplitQAa,window.__ggSplitQAb].map(t=>{const l=t.querySelector('.tab-label'),s=getComputedStyle(l);return {overflow:s.textOverflow,whiteSpace:s.whiteSpace,clip:s.overflowX,complete:t.label===window.__ggLongTabTitle,html:l.outerHTML};});`);
        for(const title of titles){assert.equal(title.overflow,'clip');assert.equal(title.clip,'hidden');assert.equal(title.whiteSpace,'nowrap');assert.equal(title.complete,true,'Full native title is preserved for tooltips and accessibility');}
        assert.equal(p.spotlight,false,'Switching the native pair cannot open Spotlight');
        assert.equal(p.wrapper.background,'rgba(0, 0, 0, 0)');assert.equal(p.surface.content,'""');assert.equal(p.surface.radius,'12px');assert.notEqual(p.surface.background,'rgba(0, 0, 0, 0)');
        assert.ok(parseFloat(p.surface.width)>24&&parseFloat(p.surface.height)>20,'Shared native card has real area');
        if(!vertical)assert.equal(p.surface.height,p.tabs[0].background.height,'Shared pill aligns to the original tab height');
        assert.equal(p.panes,active?2:null);
        for(const tab of p.tabs){assert.equal(tab.background.background,'rgba(0, 0, 0, 0)');assert.equal(tab.background.image,'none');assert.equal(tab.background.shadow,'none');assert.equal(tab.background.filter,'none');assert.deepEqual(tab.background.borderWidths,['0px','0px','0px','0px']);assert.deepEqual(tab.stack.borderWidths,['0px','0px','0px','0px'],'No second native divider');}
        if(glass)assert.match(p.surface.filter,/blur\(/);else assert.equal(p.surface.filter,'none');
        const stacked=p.tabs[1].tab.rect.y>p.tabs[0].tab.rect.y+2;
        assert.equal(stacked?p.separator.height:p.separator.width,'1px');
        if(process.argv.includes('--keep-qa')&&!vertical&&glass){const png=await execute(`const c=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');c.width=window.innerWidth;c.height=110;c.getContext('2d').drawWindow(window,0,0,c.width,c.height,'white');return c.toDataURL('image/png').split(',')[1];`);fs.writeFileSync(path.join(qa,`split-${layout}-${scheme}-${active}.png`),Buffer.from(png,'base64'));}
        cases++;
      }
    }
    // Switching either native member keeps the same capsule and visible line.
    await execute(`Services.prefs.setBoolPref('sidebar.verticalTabs',false);window.SafariGoldenGate.write('interface-layout','horizon');return true;`);await sleep(150);
    for(const member of ['__ggSplitQAa','__ggSplitQAb']){await execute(`window.gBrowser.selectedTab=window.${member};return true;`);await sleep(90);const p=await pairPaint();assert.equal(p.active,true);assert.equal(p.panes,2);assert.equal(p.separator.opacity,'1');}
    // Native per-window theme updates (same consumer used by ATBC).
    await execute(`const data={window:window.docShell.outerWindowID,theme:{id:'ATBC@EasonWong',accentcolor:'#18213b',toolbarColor:'#253559',textcolor:'#fff',toolbar_text:'#fff',tab_selected:'#3b517c',tab_text:'#fff'}};Services.obs.notifyObservers({wrappedJSObject:data},'lightweight-theme-styling-update');window.SafariGoldenGate.write('liquid-glass',true);return true;`);await sleep(650);
    const adaptivePair=await pairPaint();assert.match(adaptivePair.surface.background,/0\.231373|59, 81, 124/,'Shared pill consumes the extension selected-tab palette');assert.equal(adaptivePair.separator.opacity,'1');
    await execute(`window.__ggSplitQAa.splitview.unsplitTabs('menu_separate');return true;`);
    assert.equal(await execute(`return !window.__ggSplitQAa.splitview&&!window.__ggSplitQAb.splitview&&getComputedStyle(window.__ggSplitQAa.querySelector('.tab-background')).backgroundColor!=='rgba(0, 0, 0, 0)';`),true,'Unsplit restores ordinary independent tab cards');
    console.log('PASS Split View single pill:',cases,'layout/orientation/palette/glass/selection cases, both members, native unsplit and ATBC.');
  } else if (adaptiveOnly) {
    // The same consumer/event used by browser.theme.update; never fabricate
    // native CSS attributes or inject colour variables into the document.
    const palettes=[
      {accentcolor:'#e2f2df',toolbarColor:'#cbe4c8',textcolor:'#10220f',toolbar_text:'#10220f',tab_selected:'#f1fff0',tab_text:'#10220f',toolbar_field:'#f3fff2',toolbar_field_text:'#10220f'},
      {accentcolor:'#18213b',toolbarColor:'#253559',textcolor:'#ffffff',toolbar_text:'#ffffff',tab_selected:'#3b517c',tab_text:'#ffffff',toolbar_field:'#14203c',toolbar_field_text:'#ffffff'},
    ];
    const applyPalette=async (palette,id='ATBC@EasonWong')=>{
      await execute(`const data={theme:{id:${JSON.stringify(id)},...${JSON.stringify(palette)}},window:window.docShell.outerWindowID};Services.obs.notifyObservers({wrappedJSObject:data},'lightweight-theme-styling-update');return true;`);
      await sleep(650); // Native lightweight-theme colour transition.
    };
    const paint=()=>execute(`const r=document.documentElement,s=getComputedStyle(r),style=(q,p)=>getComputedStyle(document.querySelector(q),p),nav=document.getElementById('nav-bar'),rect=nav.getBoundingClientRect();return {id:r.getAttribute('theme-effective-id'),enabled:r.hasAttribute('data-golden-gate-adaptive-colors'),frame:style('#nav-bar').backgroundColor,toolbox:style('#navigator-toolbox').backgroundColor,icon:style('#reload-button .toolbarbutton-icon').fill,label:style('.tabbrowser-tab[selected] .tab-label').color,close:style('.tabbrowser-tab[selected] .tab-close-button').fill,pill:style('#reload-button','::before').backgroundColor,filter:style('#reload-button','::before').backdropFilter,url:style('#urlbar .urlbar-input-container').backgroundColor,urlInk:style('#urlbar-input').color,split:document.querySelector('tab-split-view-wrapper')?style('tab-split-view-wrapper').backgroundColor:null,selected:style('.tabbrowser-tab[selected] .tab-background').backgroundColor,navHeight:rect.height,urlWidth:document.getElementById('urlbar-container').getBoundingClientRect().width};`);
    await execute(`window.__ggAdaptiveOriginalTab=window.gBrowser.selectedTab;window.gBrowser.addTrustedTab('about:blank');return true;`);
    assert.equal(await execute(`return window.SafariGoldenGate.read('adaptive-colors');`),true);
    let count=0;
    for(const layout of ['horizon','focus','cupertino']) for(const scheme of [1,0]) for(const glass of [true,false]) for(const [index,palette] of palettes.entries()) {
      await execute(`window.SafariGoldenGate.write('interface-layout','${layout}');window.SafariGoldenGate.write('liquid-glass',${glass});Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});return true;`);
      await sleep(130);await applyPalette(palette);
      const p=await paint(),ink=index?'rgb(255, 255, 255)':'rgb(16, 34, 15)',frame=index?'rgb(24, 33, 59)':'rgb(226, 242, 223)';
      assert.equal(p.id,'ATBC@EasonWong');assert.equal(p.frame,frame);assert.equal(p.toolbox,frame);
      assert.equal(p.icon,ink);assert.equal(p.label,ink);assert.equal(p.close,ink);
      assert.equal(await execute(`return getComputedStyle(document.querySelector('#reload-button .toolbarbutton-icon')).filter;`),index?'brightness(0) invert(1)':'brightness(0)','Baked-in SVG ink follows the extension, not global dark mode');
      if(layout!=='focus'){assert.equal(p.urlInk,ink);assert.notEqual(p.url,'rgba(0, 0, 0, 0)');}
      if(glass)assert.match(p.filter,/blur\(/);else assert.equal(p.filter,'none');
      assert.equal(p.navHeight,46);
      if(!glass&&layout!=='focus')assert.equal(p.url,index?'rgb(20, 32, 60)':'rgb(243, 255, 242)','Native URL background must not be replaced by the dark-mode fallback');
      console.log('PASS adaptive palette:',layout,scheme,glass,index);count++;
    }
    for(const layout of ['focus','cupertino']) for(const scheme of [1,0]) {
      await execute(`window.SafariGoldenGate.write('interface-layout','${layout}');window.SafariGoldenGate.write('liquid-glass',true);Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});return true;`);
      await sleep(150);await applyPalette(palettes[scheme]);
      await command('WebDriver:PerformActions',{actions:[{type:'key',id:'adaptive-keyboard',actions:[{type:'keyDown',value:'\uE009'},{type:'keyDown',value:'k'},{type:'keyUp',value:'k'},{type:'keyUp',value:'\uE009'}]}]});
      await sleep(120);
      const spotlight=await execute(`const r=document.documentElement,u=document.getElementById('urlbar'),i=document.getElementById('urlbar-input'),c=u.querySelector('.urlbar-input-container');return {open:r.getAttribute('data-golden-gate-spotlight'),ink:getComputedStyle(i).color,outer:getComputedStyle(u).color,inner:getComputedStyle(c).backgroundColor};`);
      assert.equal(spotlight.open,'open');assert.equal(spotlight.ink,spotlight.outer,'Spotlight keeps a matching neutral dialog palette');assert.equal(spotlight.inner,'rgba(0, 0, 0, 0)','Only one Spotlight surface is painted');
      await command('WebDriver:PerformActions',{actions:[{type:'key',id:'adaptive-keyboard',actions:[{type:'keyDown',value:'\uE00C'},{type:'keyUp',value:'\uE00C'}]}]});
    }
    await execute(`window.SafariGoldenGate.write('interface-layout','horizon');Services.prefs.setBoolPref('sidebar.verticalTabs',true);return true;`);await sleep(200);
    for(const palette of palettes){await applyPalette(palette);const p=await paint();assert.equal(p.label,p.icon);assert.equal(p.close,p.icon);}
    await execute(`Services.prefs.setBoolPref('sidebar.verticalTabs',false);const a=window.gBrowser.addTrustedTab('about:blank'),b=window.gBrowser.addTrustedTab('about:blank');window.gBrowser.addTabSplitView([a,b],{insertBefore:a,trigger:'menu_open'});window.gBrowser.selectedTab=a;window.__ggAdaptiveSplit=a;return true;`);
    await applyPalette(palettes[1]);assert.equal((await paint()).split,'rgba(0, 0, 0, 0)','ATBC cannot reintroduce the Split View overlay');
    await execute(`window.__ggAdaptiveSplit.splitview.unsplitTabs('menu_separate');window.gBrowser.selectedTab=window.__ggAdaptiveOriginalTab;window.SafariGoldenGate.write('interface-layout','horizon');window.SafariGoldenGate.write('liquid-glass',true);window.SafariGoldenGate.write('adaptive-colors',false);return true;`);
    await sleep(650);
    const disabled=await paint();await applyPalette(palettes[0]);assert.equal((await paint()).frame,disabled.frame,'Opt-out ignores ATBC updates immediately');
    await execute(`window.SafariGoldenGate.write('adaptive-colors',true);return true;`);
    await sleep(650);
    assert.equal((await paint()).frame,'rgb(226, 242, 223)');
    await applyPalette(palettes[1],'unrelated-theme@example.org');assert.equal((await paint()).frame,disabled.frame,'Other themes are not accidentally opted in');
    await execute(`Services.obs.notifyObservers({wrappedJSObject:{theme:null,window:window.docShell.outerWindowID}},'lightweight-theme-styling-update');return true;`);
    assert.equal((await paint()).frame,disabled.frame,'Native reset restores Safox');
    // Optional end-to-end check with the user's existing signed XPI, installed
    // ONLY in this disposable profile. No settings/storage copied or modified.
    const xpiIndex=process.argv.indexOf('--atbc-xpi');
    if(xpiIndex!==-1){
      const xpi=path.resolve(process.argv[xpiIndex+1]);assert.ok(fs.existsSync(xpi));
      const result=await command('WebDriver:ExecuteAsyncScript',{script:`const done=arguments[arguments.length-1];const {AddonManager}=ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');const f=Components.classes['@mozilla.org/file/local;1'].createInstance(Components.interfaces.nsIFile);f.initWithPath(${JSON.stringify(xpi)});AddonManager.installTemporaryAddon(f).then(a=>{window.__ggQaAtbc=a;done({id:a.id,active:a.isActive});},e=>done({error:String(e)}));`,args:[],newSandbox:true});
      assert.equal(result.value.id,'ATBC@EasonWong');assert.equal(result.value.active,true);
      fixtureServer=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta name="theme-color" content="'+(req.url==='/dark'?'#14203c':'#dcf3d3')+'"><title>ATBC local fixture</title><body style="background:'+(req.url==='/dark'?'#14203c':'#dcf3d3')+';min-height:100vh">Adaptive local fixture</body>');});
      await new Promise(resolve=>fixtureServer.listen(0,'127.0.0.1',resolve));
      const colours=[];
      for(const route of ['/light','/dark']){
        await command('Marionette:SetContext',{value:'content'});await command('WebDriver:Navigate',{url:'http://127.0.0.1:'+fixtureServer.address().port+route});await command('Marionette:SetContext',{value:'chrome'});
        const expected=route==='/dark'?'rgb(20, 32, 60)':'rgb(220, 243, 211)';
        for(let i=0;i<50;i++){const p=await paint();if(p.id==='ATBC@EasonWong'&&p.frame===expected)break;await sleep(100);}
        await sleep(1400); // Extension analysis and native transition must settle.
        const p=await paint();assert.equal(p.id,'ATBC@EasonWong');assert.equal(p.frame,expected,'Actual extension applies the local page colour');colours.push(p.frame);console.log('Real ATBC extension:',route,p);
        if(process.argv.includes('--keep-qa')){
          const png=await execute(`const c=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');c.width=window.innerWidth;c.height=window.innerHeight;c.getContext('2d').drawWindow(window,0,0,c.width,c.height,'white');return c.toDataURL('image/png').split(',')[1];`);
          fs.writeFileSync(path.join(qa,'adaptive'+route.replace('/','-')+'.png'),Buffer.from(png,'base64'));
        }
      }
      assert.notEqual(colours[0],colours[1],'Actual extension recolours Safox on local navigation');
      await command('WebDriver:ExecuteAsyncScript',{script:`const done=arguments[arguments.length-1];window.__ggQaAtbc.uninstall().then(()=>done(true),e=>done(String(e)));`,args:[],newSandbox:true});
      await sleep(650);
      assert.equal((await paint()).frame,disabled.frame,'Uninstalling the extension restores Safox');
    }
    console.log('PASS adaptive colours:',count,'native palette/layout/glass cases, opt-out, reset and unrelated-theme isolation.');
  } else if (process.argv.includes('--toolbar-divider-only')) {
    await command('WebDriver:SetWindowRect',{width:1100,height:800});
    for(const scheme of [1,0]) for(const glass of [true,false]) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('liquid-glass',${glass});return true;`);
      await sleep(200);
      const dividers=await execute(`const container=window.gBrowser.selectedBrowser.closest('.browserContainer'),toolbox=document.getElementById('navigator-toolbox'),tabs=document.getElementById('TabsToolbar'),nav=document.getElementById('nav-bar'),pill=document.getElementById('back-button'),r=e=>{const b=e.getBoundingClientRect();return {y:b.y,height:b.height};};return {containerTop:getComputedStyle(container).borderBlockStartWidth,toolboxBottom:getComputedStyle(toolbox).borderBlockEndWidth,navBottom:getComputedStyle(nav).borderBlockEndWidth,container:r(container),toolbox:r(toolbox),tabs:r(tabs),pillHeight:getComputedStyle(pill).height};`);
      assert.equal(dividers.containerTop,'0px','Native content container has no toolbar divider');
      assert.equal(dividers.toolboxBottom,'0px');assert.equal(dividers.navBottom,'0px');
      assert.equal(dividers.container.y,dividers.toolbox.y+dividers.toolbox.height,'No empty separator row remains');
      assert.equal(dividers.tabs.height,36,'Tab-strip geometry remains unchanged');
      console.log('PASS seamless toolbar',scheme,glass,JSON.stringify(dividers));
      const png=await execute(`const canvas=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');canvas.width=window.innerWidth;canvas.height=110;canvas.getContext('2d').drawWindow(window,0,0,canvas.width,canvas.height,'white');return canvas.toDataURL('image/png').split(',')[1];`);
      fs.writeFileSync(path.join(qa,'toolbar-divider-'+scheme+'-'+glass+'.png'),Buffer.from(png,'base64'));
    }
  } else if (process.argv.includes('--safari-home-only')) {
    await execute(`window.SafariGoldenGate.write('home-layout','safari');window.gBrowser.selectedTab=window.gBrowser.addTab('about:newtab',{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});return true;`);
    const handles=await command('WebDriver:GetWindowHandles');
    await command('WebDriver:SwitchToWindow',{handle:(handles.value||handles).at(-1)});
    await command('WebDriver:SetWindowRect',{width:1300,height:1100});
    await sleep(500);
    // Hydrate the shipped native React UI from its real parent store in this
    // disposable/headless profile, where startup-cache hydration can be absent.
    // No alternate homepage or mock DOM is shipped to users.
    const nativeState=await execute(`const state=structuredClone(ChromeUtils.importESModule('resource:///modules/AboutNewTab.sys.mjs').AboutNewTab.activityStream.store.getState());
      state.Prefs.values['topSitesRows']=2;
      state.TopSites.rows=['Wikipedia','YouTube','Google','GitHub','Apple','Firefox','Mail','Music','News'].map((title,i)=>({url:'https://site'+i+'.example.test/',label:title,title,hostname:'site'+i+'.example.test',isPinned:true}));return state;`);
    // Exercise Firefox's real rich-icon path, including a non-square image:
    // artwork must fill the available box without cropping its aspect ratio.
    nativeState.TopSites.rows[0].tippyTopIcon='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><rect width="120" height="80" rx="16" fill="#007aff"/><path d="M24 20l12 40 24-32 24 32 12-40" fill="none" stroke="white" stroke-width="8"/></svg>');
    await command('Marionette:SetContext',{value:'content'});
    await command('WebDriver:ExecuteScript',{script:'window.NewtabRenderUtils.renderCache(arguments[0]);return true;',args:[nativeState],newSandbox:true});
    await sleep(700);
    const layout=()=>execute(`
      const r=e=>{if(!e)return null;const b=e.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};};
      const root=document.documentElement,sites=document.querySelector('.top-sites-list');
      return {layout:root.getAttribute('data-golden-gate-home-layout'),scheme:root.getAttribute('data-gg-home-scheme'),
        headings:[...document.querySelectorAll('.gg-home-heading')].map(e=>e.textContent),
        top:r(sites),recent:r(document.getElementById('gg-home-recent')),widgets:r(document.querySelector('.widgets-section-container')||document.getElementById('gg-home-widgets-empty')),
        tile:r(document.querySelector('.top-sites-list .tile')),siteCount:sites?.querySelectorAll('a').length,
        recentLinks:[...document.querySelectorAll('.gg-home-recent-link')].map(e=>({href:e.href,title:e.title,text:e.textContent})),
        empty:!!document.querySelector('.gg-home-empty'),cols:sites&&getComputedStyle(sites).gridTemplateColumns.split(' ').length,
        overflow:root.scrollWidth>root.clientWidth,background:getComputedStyle(root).backgroundColor,
        searchHidden:!document.querySelector('.search-wrapper')||getComputedStyle(document.querySelector('.search-wrapper')).display==='none'};
    `);
    console.log('LAYOUT',JSON.stringify(await layout()));
    assert.equal((await layout()).layout,'safari');
    assert.equal((await layout()).empty,true,'No fabricated history on a fresh profile');
    await command('Marionette:SetContext',{value:'chrome'});
    await command('WebDriver:ExecuteAsyncScript',{script:`const done=arguments[arguments.length-1];const {PlacesUtils}=ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs');(async()=>{await PlacesUtils.history.insertMany([
      {url:'https://recent.example.test/first',title:'First recent page',visits:[{date:new Date(Date.now()-10000)}]},
      {url:'https://recent.example.test/second',title:'<img src=x onerror=alert(1)>',visits:[{date:new Date()}]}
    ]);
      const canvas=window.document.createElementNS('http://www.w3.org/1999/xhtml','canvas');canvas.width=canvas.height=32;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#007aff';ctx.fillRect(0,0,32,32);ctx.fillStyle='white';ctx.fillRect(9,9,14,14);
      await PlacesUtils.favicons.setFaviconForPage(Services.io.newURI('https://recent.example.test/second'),Services.io.newURI('https://recent.example.test/assets/second.png'),Services.io.newURI(canvas.toDataURL()));
      return true;
    })().then(done,e=>done({error:String(e)}));`,args:[],newSandbox:true});
    await sleep(300);
    for(const scheme of [1,0]){
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});return true;`);
      await sleep(150);
      await command('Marionette:SetContext',{value:'content'});
      const paint=await layout();
      assert.equal(paint.scheme,scheme===1?'light':'dark');assert.equal(paint.cols,8);
      assert.equal(paint.siteCount,9,'Native Firefox shortcuts are retained');
      assert.equal(paint.tile.width,80);assert.equal(paint.tile.height,80);
      assert.ok(paint.recent.y>paint.top.y+paint.top.height,'Recently viewed follows shortcuts');
      assert.ok(paint.widgets.y>paint.recent.y+paint.recent.height,'Widgets section follows recently viewed');
      assert.equal(paint.overflow,false);assert.equal(paint.searchHidden,true);
      assert.equal(paint.recentLinks.length,2);assert.ok(paint.recentLinks[0].href.endsWith('/second'),'Most recent first');
      assert.equal(await execute('return document.querySelectorAll(".gg-home-recent-copy img").length;'),0,'Untrusted titles remain text');
      const recentIcons=await execute(`return [...document.querySelectorAll('.gg-home-recent-icon')].map(icon=>{const img=icon.querySelector('img');return {letter:icon.textContent,src:img?.getAttribute('src')||'',loaded:!!img?.complete&&img.naturalWidth>0,width:img?getComputedStyle(img).width:null};});`);
      assert.equal(recentIcons[0].loaded,true,'Use the actual favicon already stored in Places');
      assert.match(recentIcons[0].src,/^data:image\/png;base64,/,'Only local image bytes reach content');
      assert.equal(recentIcons[0].letter,'');assert.equal(recentIcons[0].width,'28px');
      assert.equal(recentIcons[1].src,'');assert.equal(recentIcons[1].letter,'R','Missing favicon retains its initial');
      for(const wallpaper of ['dark','light']){
        await execute(`
          const root=document.documentElement;
          root.classList.remove('darkWallpaper','lightWallpaper');root.classList.add('${wallpaper}Wallpaper');
          root.style.backgroundImage='${wallpaper==='dark'?'radial-gradient(at 20% 10%, #263b65, #12141e 65%)':'radial-gradient(at 20% 10%, #eff8ff, #d3e4ed 65%)'}';
          return true;
        `);
        await sleep(220);
        const material=await execute(`
          const style=selector=>getComputedStyle(document.querySelector(selector));
          const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {width:r.width,height:r.height};};
          return {heading:style('.gg-home-heading').color,label:style('.top-site-outer .title').color,
            title:style('.gg-home-recent-title').color,host:style('.gg-home-recent-host').color,
            tile:style('.tile').backgroundColor,recent:style('.gg-home-recent-link').backgroundColor,
            tileFilter:style('.tile').backdropFilter,recentFilter:style('.gg-home-recent-link').backdropFilter,
            tileShadow:style('.tile').boxShadow,recentShadow:style('.gg-home-recent-link').boxShadow,
            icon:rect('.top-site-icon.rich-icon'),wrapper:rect('.icon-wrapper'),
            imageSize:style('.top-site-icon.rich-icon').backgroundSize};
        `);
        const ink=wallpaper==='dark'?'rgb(245, 245, 247)':'rgb(58, 58, 60)';
        assert.equal(material.heading,ink);assert.equal(material.label,ink);assert.equal(material.title,ink);
        assert.equal(material.host,wallpaper==='dark'?'rgb(209, 209, 214)':'rgb(99, 99, 102)');
        assert.equal(material.tile,material.recent,'Shortcut and recent cards share the same glass');
        assert.match(material.tile,/rgba\(/,'Glass remains translucent');
        assert.equal(material.tileFilter,material.recentFilter);assert.match(material.recentFilter,/blur\(18px\)/);
        assert.equal(material.tileShadow,material.recentShadow);assert.notEqual(material.recentShadow,'none');
        assert.deepEqual(material.icon,{width:60,height:60});assert.deepEqual(material.wrapper,{width:60,height:60});
        assert.equal(material.imageSize,'contain','Artwork is complete, not cropped');
        const wallpaperShot=await command('WebDriver:TakeScreenshot',{full:true});
        fs.writeFileSync(path.join(qa,'safari-home-'+scheme+'-'+wallpaper+'.png'),Buffer.from(wallpaperShot.value,'base64'));
        console.log('PASS wallpaper contrast and glass',scheme,wallpaper,JSON.stringify(material));
      }
      await execute("document.documentElement.classList.remove('darkWallpaper','lightWallpaper');document.documentElement.style.removeProperty('background-image');return true;");
      const shot=await command('WebDriver:TakeScreenshot',{full:true});
      fs.writeFileSync(path.join(qa,'safari-home-'+scheme+'.png'),Buffer.from(shot.value,'base64'));
      console.log('PASS Safari Home:',JSON.stringify(paint));
      await command('Marionette:SetContext',{value:'chrome'});
    }
    // A favicon can arrive after the visit event. Updating only Places' icon
    // must refresh the existing page without reloading or a new history visit.
    await command('WebDriver:ExecuteAsyncScript',{script:`const done=arguments[arguments.length-1];const {PlacesUtils}=ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs');const canvas=window.document.createElementNS('http://www.w3.org/1999/xhtml','canvas');canvas.width=canvas.height=32;const ctx=canvas.getContext('2d');ctx.fillStyle='#34c759';ctx.fillRect(0,0,32,32);PlacesUtils.favicons.setFaviconForPage(Services.io.newURI('https://recent.example.test/first'),Services.io.newURI('https://recent.example.test/assets/first.png'),Services.io.newURI(canvas.toDataURL())).then(()=>done(true),e=>done({error:String(e)}));`,args:[],newSandbox:true});
    await sleep(350);
    await command('Marionette:SetContext',{value:'content'});
    assert.equal(await execute('return [...document.querySelectorAll(".gg-home-recent-icon img")].filter(img=>img.complete&&img.naturalWidth>0).length;'),2,'Favicon-only changes update the open Home page');
    await command('Marionette:SetContext',{value:'chrome'});
    await execute(`window.SafariGoldenGate.write('liquid-glass',false);return true;`);
    await sleep(300);
    await command('Marionette:SetContext',{value:'content'});
    assert.equal(await execute('return getComputedStyle(document.querySelector(".tile")).backdropFilter;'),'none');
    assert.equal(await execute('return getComputedStyle(document.querySelector(".gg-home-recent-link")).backdropFilter;'),'none','Master glass opt-out includes recent cards');
    assert.equal(await execute('return getComputedStyle(document.querySelector(".gg-home-recent-link")).boxShadow;'),'none');
    assert.equal(await execute('return getComputedStyle(document.querySelector(".tile")).backgroundColor===getComputedStyle(document.querySelector(".gg-home-recent-link")).backgroundColor;'),true);
    await command('Marionette:SetContext',{value:'chrome'});
    await command('WebDriver:ExecuteAsyncScript',{script:`const done=arguments[arguments.length-1];ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs').PlacesUtils.history.clear().then(()=>done(true));`,args:[],newSandbox:true});
    await sleep(300);
    await command('Marionette:SetContext',{value:'content'});
    assert.equal((await layout()).recentLinks.length,0,'Clearing native history immediately clears the open page');
    assert.equal((await layout()).empty,true);
    // UI-only native widget-host fixture: simulate Firefox mounting its row.
    // Keep a reference to prove layout changes never replace native hosts.
    await execute(`const row=document.createElement('div');row.className='widgets-wrapper';row.id='gg-qa-native-widget-row';row.innerHTML='<div class="widgets-section-container"><h2>Widgets</h2><div class="widgets-container"><div class="widget-wrapper"><div class="lists">Native widget-host fixture</div></div></div></div>';document.querySelector('main.content-main').append(row);window.__ggWidgetHost=row;return true;`);
    await sleep(150);
    assert.equal(await execute('return !!document.getElementById("gg-home-widgets-empty");'),false,'Native widget rows replace the empty-state help');
    assert.ok((await layout()).widgets.y>(await layout()).recent.y+(await layout()).recent.height);
    assert.equal(await execute('return window.__ggWidgetHost===document.getElementById("gg-qa-native-widget-row");'),true);
    for(const wallpaper of ['light','dark']){
      const widgetInk=await execute(`const root=document.documentElement;root.classList.remove('lightWallpaper','darkWallpaper');root.classList.add('${wallpaper}Wallpaper');return getComputedStyle(document.querySelector('#gg-qa-native-widget-row .lists')).color;`);
      assert.equal(widgetInk,wallpaper==='dark'?'rgb(245, 245, 247)':'rgb(58, 58, 60)','Native widgets also follow wallpaper contrast');
    }
    await command('Marionette:SetContext',{value:'chrome'});
    await command('WebDriver:SetWindowRect',{width:480,height:800});
    await sleep(150);
    await command('Marionette:SetContext',{value:'content'});
    assert.equal((await layout()).overflow,false,'Responsive Safari layout');
    const smallIcon=await execute(`const tile=document.querySelector('.top-sites-list .tile').getBoundingClientRect(),icon=document.querySelector('.top-sites-list .top-site-icon.rich-icon').getBoundingClientRect();return {width:icon.width,height:icon.height,centerX:icon.x+icon.width/2-(tile.x+tile.width/2),centerY:icon.y+icon.height/2-(tile.y+tile.height/2)};`);
    assert.equal(smallIcon.width,50);assert.equal(smallIcon.height,50);
    assert.ok(Math.abs(smallIcon.centerX)<1&&Math.abs(smallIcon.centerY)<1,'Small icons remain centered inside their cards');
    await command('Marionette:SetContext',{value:'chrome'});
    // Read-only native-profile fixture in this disposable process. No profile
    // datastore is created or edited to exercise avatar rendering.
    await execute(`const {SelectableProfileService}=ChromeUtils.importESModule('resource:///modules/profiles/SelectableProfileService.sys.mjs');Object.defineProperty(SelectableProfileService,'currentProfile',{configurable:true,value:{name:'QA Profile',hasCustomAvatar:false,getAvatarPath:()=> 'chrome://browser/content/profiles/assets/80_default-favicon.svg'}});window.SafariGoldenGate.write('liquid-glass',true);window.SafariGoldenGate.write('lock-clock-size','medium');window.SafariGoldenGate.write('lock-clock-style','light');window.SafariGoldenGate.write('lock-profile-shortcuts',false);window.SafariGoldenGate.write('home-layout','lock-screen');return true;`);
    await command('WebDriver:SetWindowRect',{width:1300,height:1100});
    await sleep(350);
    await command('Marionette:SetContext',{value:'content'});
    const lockPaint=(wallpaper='')=>execute(`
      // Keep this QA-only contrast override in the same task as the style
      // read: native wallpaper decoding can finish after a theme switch.
      if('${wallpaper}'){document.documentElement.classList.remove('darkWallpaper','lightWallpaper');document.documentElement.classList.add('${wallpaper}Wallpaper');}
      const root=document.documentElement,hero=document.getElementById('gg-home-lock-screen'),time=document.getElementById('gg-lock-time'),profile=document.querySelector('.gg-lock-profile'),avatar=document.querySelector('.gg-lock-avatar img'),r=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};};
      return {layout:root.getAttribute('data-golden-gate-home-layout'),time:time?.textContent,date:document.getElementById('gg-lock-date')?.textContent,epoch:Number(time?.dataset.epoch),hero:hero&&r(hero),profile:profile&&r(profile),top:r(document.querySelector('.top-sites-list')),viewport:innerHeight,overflow:root.scrollWidth>root.clientWidth,
        font:time&&getComputedStyle(time).fontFamily,glass:time&&getComputedStyle(time,'::before').backgroundImage,
        frost:time&&getComputedStyle(time,'::before').backdropFilter,mask:!!time?.hasAttribute('data-gg-glyph-mask'),
        timeSize:time&&getComputedStyle(time).fontSize,dateSize:getComputedStyle(document.getElementById('gg-lock-date')).fontSize,
        avatar:!!avatar?.complete&&avatar.naturalWidth>0,name:document.querySelector('.gg-lock-name')?.textContent};
    `);
    for(const scheme of [1,0]){
      await command('Marionette:SetContext',{value:'chrome'});
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});return true;`);
      await command('Marionette:SetContext',{value:'content'});
      for(const wallpaper of ['light','dark']){
        await execute(`const root=document.documentElement;root.classList.remove('darkWallpaper','lightWallpaper');root.classList.add('${wallpaper}Wallpaper');root.style.backgroundImage='${wallpaper==='dark'?'radial-gradient(at 25% 10%, #425a83, #151c2f 70%)':'radial-gradient(at 25% 10%, #e2f1f8, #a4c3cb 70%)'}';return true;`);
        await sleep(220);
        const paint=await lockPaint(wallpaper);
        assert.equal(paint.layout,'lock-screen');assert.match(paint.time,/^\d{2}:\d{2}$/);
        assert.ok(Math.abs(Date.now()-paint.epoch)<2500,'Clock reads current computer time');
        assert.equal(paint.overflow,false);assert.ok(paint.hero.height>=paint.viewport);
        assert.ok(paint.top.y>=paint.viewport,'Native shortcuts begin below the first fold');
        assert.ok(paint.profile.y>paint.viewport*.65&&paint.profile.y+paint.profile.height<=paint.viewport+2,'Profile stays near the bottom of the first screen');
        assert.equal(paint.name,'QA Profile');assert.equal(paint.avatar,true,'Native profile image is supplied locally');
        assert.match(paint.font,/Golden Gate Lock Clock/);
        assert.match(paint.glass,wallpaper==='light'?/linear-gradient/:/radial-gradient/);
        assert.match(paint.frost,wallpaper==='light'?/blur\(3px\)/:/blur\(12px\)/);
        assert.equal(paint.mask,true,'Glass is clipped to native text glyphs');
        assert.equal(paint.timeSize,'120px');assert.equal(paint.dateSize,'14px','Clock/date are half the original wide-screen sizes');
        assert.equal(await execute('return document.fonts.check(\'300 200px "Golden Gate Lock Clock"\');'),true);
        const shot=await command('WebDriver:TakeScreenshot',{full:false});
        fs.writeFileSync(path.join(qa,'lock-home-'+scheme+'-'+wallpaper+'.png'),Buffer.from(shot.value,'base64'));
        console.log('PASS Lock Screen:',JSON.stringify(paint));
      }
    }
    // Clock faces are isolated to the time: date and native controls keep
    // their typography, and every glyph mask follows the live font change.
    const clockPresets=[['light','Golden Gate Lock Clock','300'],['bold','Golden Gate Clock Bold','700'],['rounded','Golden Gate Clock Rounded','800'],['serif','Georgia','400'],['serif-bold','Georgia','700']];
    const glyphs=new Set(),masks=new Set();
    for (const scheme of [1,0]) for (const [style,family,weight] of clockPresets) {
      await command('Marionette:SetContext',{value:'chrome'});
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('lock-clock-style','${style}');return true;`);
      await sleep(200);
      await command('Marionette:SetContext',{value:'content'});
      await command('WebDriver:ExecuteAsyncScript',{script:`const done=arguments[arguments.length-1];document.fonts.ready.then(()=>done(true));`,args:[],newSandbox:true});
      const face=await execute(`const time=document.getElementById('gg-lock-time'),s=getComputedStyle(time),date=getComputedStyle(document.getElementById('gg-lock-date'));const c=document.createElement('canvas');c.width=200;c.height=100;const ctx=c.getContext('2d');ctx.font=s.fontWeight+' 70px '+s.fontFamily;ctx.fillText('12',10,75);const digits=[...'0123456789'].map(n=>{const m=ctx.measureText(n);return {n,ascent:m.actualBoundingBoxAscent,descent:m.actualBoundingBoxDescent,width:m.width};});return {family:s.fontFamily,weight:s.fontWeight,size:s.fontSize,numerals:s.fontVariantNumeric,digits,dateFamily:date.fontFamily,dateWeight:date.fontWeight,mask:time.hasAttribute('data-gg-glyph-mask'),maskImage:s.getPropertyValue('--gg-lock-glyph-mask'),glyph:c.toDataURL(),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth};`);
      assert.ok(face.family.includes(family),`${style} uses its own clock family`);assert.equal(face.weight,weight);
      assert.equal(face.size,'120px');assert.equal(face.dateWeight,'500');assert.equal(face.dateFamily.includes('Georgia'),false,'Clock preset never changes date');
      if(style.startsWith('serif')) {
        assert.ok(face.numerals.includes('lining-nums'),'Native serif clock uses aligned lining numerals');
        const ascents=face.digits.map(d=>d.ascent),descents=face.digits.map(d=>d.descent);
        assert.ok(Math.max(...ascents)-Math.min(...ascents)<6,'All ten serif digits share cap height, including final 3/4/5/7/9');
        assert.ok(Math.max(...descents)<6,'Canvas glass glyphs never revert to descending old-style figures');
        assert.ok(face.numerals.includes('tabular-nums'),'Native clock retains its tabular-number setting');
        console.log('PASS lining digits',style,JSON.stringify(face.digits));
      }
      assert.equal(face.mask,true);assert.ok(face.maskImage.includes('data:image/png'),'Clock retains its glass glyph mask');assert.equal(face.overflow,false);
      if(scheme===1){glyphs.add(face.glyph);masks.add(face.maskImage);}
      const shot=await command('WebDriver:TakeScreenshot',{full:false});
      fs.writeFileSync(path.join(qa,`lock-font-${scheme}-${style}.png`),Buffer.from(shot.value,'base64'));
      console.log('PASS clock font',scheme,style,face.family,face.weight);
    }
    assert.equal(glyphs.size,5,'Five genuinely different rendered glyph previews, not just renamed presets');
    assert.equal(masks.size,5,'Glass masks are repainted for all five clock faces');
    await command('Marionette:SetContext',{value:'chrome'});
    await execute(`window.SafariGoldenGate.write('lock-clock-style','light');return true;`);
    await sleep(150);
    await command('Marionette:SetContext',{value:'content'});
    // Live Lock Screen configuration: no React-owned shortcut is moved/cloned.
    await execute(`window.__ggOriginalShortcut=document.querySelector('.top-sites-list a');return true;`);
    for (const [size, pixels, date] of [['small',90,10.5],['medium',120,14],['large',240,28]]) {
      await command('Marionette:SetContext',{value:'chrome'});
      await execute(`window.SafariGoldenGate.write('lock-clock-size','${size}');return true;`);
      await sleep(150);
      await command('Marionette:SetContext',{value:'content'});
      assert.equal(parseFloat((await lockPaint()).timeSize),pixels,'Clock-size choice applies live');
      assert.equal(parseFloat((await lockPaint()).dateSize),date,'Date scales with clock');
    }
    const modes=[{profile:false,inline:false},{profile:true,inline:true},{profile:true,inline:false}];
    for (const [width,height,size] of [[1300,1100,'medium'],[480,1100,'medium'],[1300,800,'large'],[480,800,'small']]) for (const mode of modes) {
      await command('Marionette:SetContext',{value:'chrome'});
      await command('WebDriver:SetWindowRect',{width,height});
      await execute(`window.SafariGoldenGate.write('lock-clock-size','${size}');window.SafariGoldenGate.write('lock-show-profile',${mode.profile});window.SafariGoldenGate.write('lock-profile-shortcuts',${mode.inline});return true;`);
      await sleep(220);
      if (!mode.profile) assert.equal(await execute(`return window.gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.getActor('GoldenGateHome').profile().then(p=>p===null);`),true,'Hidden profile cannot expose account data');
      await command('Marionette:SetContext',{value:'content'});
      const paint=await execute(`
        const r=e=>{const b=e.getBoundingClientRect();return {y:b.y,height:b.height,bottom:b.bottom};};
        const list=document.querySelector('.top-sites-list'),clock=document.querySelector('.gg-lock-clock');
        return {clock:r(clock),top:r(list),profile:r(document.querySelector('.gg-lock-profile')),hidden:document.querySelector('.gg-lock-profile').hidden,
          recent:r(document.getElementById('gg-home-recent')),viewport:innerHeight,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth,
          ys:[...list.children].map(e=>Math.round(e.getBoundingClientRect().y)),same:window.__ggOriginalShortcut===list.querySelector('a'),
          ancestry:[...document.querySelectorAll('[data-gg-lock-shortcuts-path]')].map(e=>e.tagName+'.'+e.className)};`);
      console.log('LOCK MODE',width,height,size,mode,JSON.stringify(paint));
      assert.equal(paint.overflow,false);assert.equal(paint.same,true,'Original native shortcut element survives every layout change');
      assert.equal(paint.hidden,!mode.profile);
      if (!mode.profile) {
        assert.ok(paint.top.y>=paint.clock.bottom&&paint.top.y<paint.clock.bottom+160,'Without profile, shortcuts follow the clock');
        assert.ok(paint.recent.y>=paint.top.bottom,'Recents follow shortcuts without a viewport spacer');
      } else if(mode.inline) {
        assert.ok(paint.top.y>=paint.clock.bottom,'Inline shortcuts are below clock');
        assert.ok(paint.top.bottom<=paint.profile.y,'Inline shortcuts do not collide with profile');
        assert.ok(paint.profile.bottom<=paint.viewport+2,'Profile stays in first screen');
        assert.ok(paint.recent.y>=paint.viewport,'Recents remain below first screen');
        assert.equal(new Set(paint.ys).size,1,'All native shortcuts occupy one horizontally scrollable row');
      } else assert.ok(paint.top.y>=paint.viewport,'Classic Lock Screen retains shortcuts below fold');
      const shot=await command('WebDriver:TakeScreenshot',{full:false});
      fs.writeFileSync(path.join(qa,`lock-mode-${width}-${size}-${mode.profile}-${mode.inline}.png`),Buffer.from(shot.value,'base64'));
    }
    await command('Marionette:SetContext',{value:'chrome'});
    await command('WebDriver:SetWindowRect',{width:1300,height:1100});
    await execute(`window.SafariGoldenGate.write('lock-clock-size','medium');return true;`);
    await sleep(150);
    await command('Marionette:SetContext',{value:'content'});
    const tickBefore=(await lockPaint()).epoch;
    await sleep(1150);
    assert.ok((await lockPaint()).epoch>tickBefore,'Open clock updates without a reload or a preference change');
    await command('Marionette:SetContext',{value:'chrome'});
    await command('WebDriver:ExecuteAsyncScript',{script:`const done=arguments[arguments.length-1];(async()=>{const {SelectableProfileService}=ChromeUtils.importESModule('resource:///modules/profiles/SelectableProfileService.sys.mjs');const canvas=window.document.createElementNS('http://www.w3.org/1999/xhtml','canvas');canvas.width=200;canvas.height=160;const ctx=canvas.getContext('2d');ctx.fillStyle='#ff9500';ctx.fillRect(0,0,200,160);ctx.fillStyle='#007aff';ctx.fillRect(50,30,100,100);const blob=await new Promise(resolve=>canvas.toBlob(resolve));const file=new window.File([blob],'local-avatar.png',{type:'image/png'});Object.defineProperty(SelectableProfileService,'currentProfile',{configurable:true,value:{name:'QA Photo',hasCustomAvatar:true,getAvatarFile:async()=>file}});const actor=window.gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.getActor('GoldenGateHome');const profile=await actor.profile();window.SafariGoldenGate.write('home-layout','safari');return {valid:profile?.src.startsWith('data:image/png;base64,'),name:profile?.name,blockedInSafari:(await actor.profile())===null};})().then(done,e=>done({error:String(e)}));`,args:[],newSandbox:true}).then(result=>{
      console.log('PROFILE PHOTO QA',JSON.stringify(result.value));
      assert.equal(result.value.valid,true,'Custom native photos are decoded and resized locally');
      assert.equal(result.value.name,'QA Photo');assert.equal(result.value.blockedInSafari,true,'No profile data is exposed outside Lock Screen');
    });
    await execute(`window.SafariGoldenGate.write('home-layout','lock-screen');return true;`);
    await sleep(300);
    await command('Marionette:SetContext',{value:'content'});
    assert.equal((await lockPaint()).name,'QA Photo');assert.equal((await lockPaint()).avatar,true);
    assert.equal(await execute('return document.querySelector(".gg-lock-avatar img").naturalWidth;'),144,'Custom portrait has bounded dimensions');
    // Fake only the native cached UI-state getter in this disposable process;
    // never sign in, read credentials, change account files or use the network.
    await command('Marionette:SetContext',{value:'chrome'});
    await execute(`const {UIState}=ChromeUtils.importESModule('resource://services-sync/UIState.sys.mjs');window.__ggSavedUIStateGet=UIState.get;const canvas=window.document.createElementNS('http://www.w3.org/1999/xhtml','canvas');canvas.width=canvas.height=80;const ctx=canvas.getContext('2d');ctx.fillStyle='#ff3b30';ctx.fillRect(0,0,80,80);window.__ggAccountFixture={status:UIState.STATUS_SIGNED_IN,uid:'qa-account',email:'qa@example.test',displayName:'QA Connected Account',avatarURL:canvas.toDataURL(),avatarIsDefault:false,syncEnabled:false,hasSyncKeys:false};UIState.get=()=>window.__ggAccountFixture;Services.obs.notifyObservers(null,UIState.ON_UPDATE);return true;`);
    await sleep(350);
    await command('Marionette:SetContext',{value:'content'});
    const avatarColor=()=>execute(`const img=document.querySelector('.gg-lock-avatar img');if(!img?.complete)return null;const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,1,1);return [...ctx.getImageData(0,0,1,1).data];`);
    assert.equal((await lockPaint()).name,'QA Connected Account','Connected account overrides local profile name');
    assert.deepEqual(await avatarColor(),[255,59,48,255],'Connected account photo overrides the local profile photo');
    const accountShot=await command('WebDriver:TakeScreenshot',{full:false});
    fs.writeFileSync(path.join(qa,'lock-home-account.png'),Buffer.from(accountShot.value,'base64'));
    await command('Marionette:SetContext',{value:'chrome'});
    await execute(`const {UIState}=ChromeUtils.importESModule('resource://services-sync/UIState.sys.mjs');const canvas=window.document.createElementNS('http://www.w3.org/1999/xhtml','canvas');canvas.width=canvas.height=80;const ctx=canvas.getContext('2d');ctx.fillStyle='#34c759';ctx.fillRect(0,0,80,80);window.__ggAccountFixture={...window.__ggAccountFixture,displayName:'QA Account Updated',avatarURL:canvas.toDataURL()};Services.obs.notifyObservers(null,UIState.ON_UPDATE);return true;`);
    await sleep(350);
    await command('Marionette:SetContext',{value:'content'});
    assert.equal((await lockPaint()).name,'QA Account Updated');assert.deepEqual(await avatarColor(),[52,199,89,255],'Account observer updates photo without reloading Home');
    await command('Marionette:SetContext',{value:'chrome'});
    await execute(`const {UIState}=ChromeUtils.importESModule('resource://services-sync/UIState.sys.mjs');window.__ggAccountFixture={...window.__ggAccountFixture,displayName:'QA Missing Photo',avatarURL:'file:///not-an-allowed-avatar.png'};Services.obs.notifyObservers(null,UIState.ON_UPDATE);return true;`);
    await sleep(150);
    await command('Marionette:SetContext',{value:'content'});
    assert.equal((await lockPaint()).name,'QA Missing Photo');assert.equal((await lockPaint()).avatar,false,'An unavailable account photo never reuses another identity\'s avatar');
    await command('Marionette:SetContext',{value:'chrome'});
    await execute(`const {UIState}=ChromeUtils.importESModule('resource://services-sync/UIState.sys.mjs');window.__ggAccountFixture={status:UIState.STATUS_NOT_CONFIGURED};Services.obs.notifyObservers(null,UIState.ON_UPDATE);return true;`);
    await sleep(200);
    await command('Marionette:SetContext',{value:'content'});
    assert.equal((await lockPaint()).name,'QA Photo','Signing out restores the local profile without stale account data');
    await command('Marionette:SetContext',{value:'chrome'});
    await execute(`const {UIState}=ChromeUtils.importESModule('resource://services-sync/UIState.sys.mjs');UIState.get=window.__ggSavedUIStateGet;delete window.__ggSavedUIStateGet;delete window.__ggAccountFixture;return true;`);
    console.log('PASS account identity priority, cached-avatar rendering, live name/photo changes, unavailable-photo fallback and sign-out.');
    await command('Marionette:SetContext',{value:'content'});
    await command('Marionette:SetContext',{value:'chrome'});
    await command('WebDriver:SetWindowRect',{width:780,height:500});
    await sleep(150);
    await command('Marionette:SetContext',{value:'content'});
    const landscape=await lockPaint();assert.equal(landscape.overflow,false);
    assert.ok(landscape.profile.y+landscape.profile.height<=landscape.viewport+2,'Landscape layout keeps profile inside the first fold');
    await command('Marionette:SetContext',{value:'chrome'});
    await command('WebDriver:SetWindowRect',{width:1300,height:1100});
    await execute(`window.SafariGoldenGate.write('liquid-glass',false);window.SafariGoldenGate.write('sf-pro',false);return true;`);
    await sleep(200);
    await command('Marionette:SetContext',{value:'content'});
    assert.equal((await lockPaint()).glass,'none','Master switch disables clock glass');
    assert.equal((await lockPaint()).font,'system-ui, sans-serif','Font switch is respected by the new clock');
    await execute(`document.querySelector('.gg-lock-profile').click();return true;`);
    await sleep(600);
    assert.ok(await execute('return scrollY>0;'),'Profile/explore is a keyboard-accessible scroll action, not a login');
    await execute('scrollTo(0,0);return true;');
    await command('Marionette:SetContext',{value:'chrome'});
    await command('WebDriver:SetWindowRect',{width:480,height:800});
    await sleep(150);
    await command('Marionette:SetContext',{value:'content'});
    assert.equal((await lockPaint()).overflow,false,'Clock and profile fit narrow windows');
    const smallLockShot=await command('WebDriver:TakeScreenshot',{full:false});
    fs.writeFileSync(path.join(qa,'lock-home-small.png'),Buffer.from(smallLockShot.value,'base64'));
    await command('Marionette:SetContext',{value:'chrome'});
    await execute(`const {SelectableProfileService}=ChromeUtils.importESModule('resource:///modules/profiles/SelectableProfileService.sys.mjs');delete SelectableProfileService.currentProfile;window.SafariGoldenGate.write('home-layout','safari');return true;`);
    await sleep(150);
    await command('Marionette:SetContext',{value:'content'});
    assert.equal(await execute('return !!document.getElementById("gg-home-lock-screen");'),false,'Returning to Safari removes the clock/profile');
    assert.equal((await layout()).layout,'safari');
    await command('Marionette:SetContext',{value:'chrome'});
    await execute(`window.SafariGoldenGate.write('home-layout','lock-screen');return true;`);
    await sleep(150);
    await execute(`window.SafariGoldenGate.write('home-layout','default');return true;`);
    await sleep(150);
    await command('Marionette:SetContext',{value:'content'});
    assert.equal((await layout()).layout,null);
    assert.equal(await execute('return document.querySelectorAll("[data-gg-home-added]").length;'),0,'Padrão removes only our additions');
    assert.equal(await execute('return document.querySelectorAll(".top-sites-list a").length;'),9,'Native shortcuts survive restoring the default');
    assert.equal(await execute('return window.__ggWidgetHost.isConnected;'),true,'Restoring default leaves native widget hosts intact');
    await command('Marionette:SetContext',{value:'chrome'});
    for (const scheme of [1, 0]) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('liquid-glass',false);return true;`);
      await sleep(150);
      await command('Marionette:SetContext',{value:'content'});
      assert.equal(await execute('return document.documentElement.getAttribute("data-gg-home-glass");'),'false');
      assert.equal(await execute('return getComputedStyle(document.querySelector(".top-site-outer .tile")).backdropFilter;'),'none','Default Home obeys master glass opt-out in both palettes');
      assert.equal(await execute('return document.querySelectorAll("[data-gg-home-added]").length;'),0,'Default glass opt-out does not mount custom Home sections');
      await command('Marionette:SetContext',{value:'chrome'});
      await execute(`window.SafariGoldenGate.write('liquid-glass',true);return true;`);
      await sleep(150);
      await command('Marionette:SetContext',{value:'content'});
      assert.notEqual(await execute('return getComputedStyle(document.querySelector(".top-site-outer .tile")).backdropFilter;'),'none','Default Home glass can be re-enabled');
      await command('Marionette:SetContext',{value:'chrome'});
    }
    await command('Marionette:SetContext',{value:'content'});
    // Clear only fixture choices in this disposable profile, then verify the
    // actual rendered v2 startup layout, not just preference metadata.
    await command('Marionette:SetContext',{value:'chrome'});
    await execute(`for(const name of ['home.layout','home.lock-screen.clock-size','home.lock-screen.clock-style','home.lock-screen.show-profile','home.lock-screen.profile-shortcuts','appearance.liquid-glass','font.sf-pro']) Services.prefs.clearUserPref('safari-golden-gate.'+name);return true;`);
    await command('WebDriver:SetWindowRect',{width:1300,height:900});
    await sleep(250);
    await command('Marionette:SetContext',{value:'content'});
    const v2=await lockPaint('dark');
    assert.equal(v2.layout,'lock-screen');assert.equal(v2.timeSize,'90px');assert.match(v2.font,/Golden Gate Georgia/);
    assert.equal(await execute(`return getComputedStyle(document.getElementById('gg-lock-time')).fontWeight;`),'700');
    assert.equal(v2.overflow,false);assert.ok(v2.top.y+v2.top.height<=v2.profile.y&&v2.profile.y+v2.profile.height<=v2.viewport+2);
    assert.equal(await execute(`return document.getElementById('gg-home-recent').getBoundingClientRect().y>=innerHeight;`),true);
    assert.equal(await execute(`return document.querySelector('.gg-lock-profile').hidden;`),false);
    const v2Shot=await command('WebDriver:TakeScreenshot',{full:false});
    fs.writeFileSync(path.join(qa,'v2-default-lock-screen.png'),Buffer.from(v2Shot.value,'base64'));
    console.log('PASS rendered v2 startup: small bold serif clock, profile and shortcut row, recents below fold.');
    await command('Marionette:SetContext',{value:'chrome'});
    assert.equal(await execute(`try{const a=window.gBrowser.tabs[0].linkedBrowser.browsingContext.currentWindowGlobal.getActor('GoldenGateHome');return !a.allowed()&&a.state().items.length===0;}catch{return true;}`),true,'Non-home documents cannot retrieve history');
    await execute(`window.SafariGoldenGate.write('home-layout','lock-screen');window.__ggPrivateQA=window.OpenBrowserWindow({private:true});return true;`);
    for(let i=0;i<60;i++){if(await execute('return !!window.__ggPrivateQA?.gBrowserInit?.delayedStartupFinished;'))break;await sleep(100);}
    await execute(`const p=window.__ggPrivateQA;p.gBrowser.selectedTab=p.gBrowser.addTab('about:home',{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});return true;`);
    await sleep(500);
    assert.equal(await execute(`const b=window.__ggPrivateQA.gBrowser.selectedBrowser;const a=b.browsingContext.currentWindowGlobal.getActor('GoldenGateHome');return !a.allowed()&&a.state().layout==='default'&&a.state().items.length===0;`),true,'Actual private Home never receives normal-profile history');
    console.log('PASS local history, safe labels, history clearing, glass opt-out, responsive layout, restoration and private/non-home isolation.');
  } else if (process.argv.includes('--home-settings-only')) {
    const prefSnapshot=()=>execute(`return ['browser.startup.homepage','browser.newtabpage.enabled'].map(name=>[name,Services.prefs.getPrefType(name)===32?Services.prefs.getStringPref(name):Services.prefs.getBoolPref(name),Services.prefs.prefHasUserValue(name)]);`);
    const before=await prefSnapshot();
    assert.deepEqual(await execute(`return ['sf-pro','follow-firefox-appearance','controls-27','urlbar-width','home-layout','lock-clock-size','lock-clock-style','lock-show-profile','lock-profile-shortcuts','liquid-glass','liquid-glass-url','liquid-glass-buttons','liquid-glass-tabs','context-macos','liquid-glass-context-menu','menu-animation','context-pill','context-hide-accessibility','context-selection','update-notifications'].map(id=>[id,window.SafariGoldenGate.read(id)]);`),[
      ['sf-pro',true],['follow-firefox-appearance',true],['controls-27','macos'],['urlbar-width',218],['home-layout','lock-screen'],['lock-clock-size','small'],['lock-clock-style','serif-bold'],['lock-show-profile',true],['lock-profile-shortcuts',true],['liquid-glass',true],['liquid-glass-url',true],['liquid-glass-buttons',true],['liquid-glass-tabs',true],['context-macos',true],['liquid-glass-context-menu',true],['menu-animation',true],['context-pill',true],['context-hide-accessibility',true],['context-selection',true],['update-notifications',true],
    ],'Fresh profile gets every requested v2.0 default');
    const releaseScope={};
    const {default:vm}=await import('node:vm');
    vm.runInNewContext(fs.readFileSync(path.join(project,'chrome/golden-gate/content/release.js'),'utf8'),releaseScope);
    assert.equal(await execute(`return window.SafariGoldenGate.updates.config.version;`),releaseScope.GoldenGateRelease.version);
    assert.equal(await execute('return Services.prefs.prefHasUserValue("safari-golden-gate.home.layout");'),false);
    await execute('window.SafariGoldenGate.open(window);return true;');
    for(let i=0;i<40;i++){
      if(await execute('return !!window.gBrowser.selectedBrowser.contentDocument?.getElementById("setting-home-layout-default");'))break;
      await sleep(100);
    }
    const handles=await command('WebDriver:GetWindowHandles');
    await command('WebDriver:SwitchToWindow',{handle:(handles.value||handles).at(-1)});
    assert.equal(await execute(`const d=window.gBrowser.selectedBrowser.contentDocument;return d.getElementById('setting-home-layout-lock-screen').checked&&d.getElementById('setting-lock-clock-size-small').checked&&d.getElementById('setting-lock-clock-style-serif-bold').checked&&d.getElementById('setting-lock-show-profile').checked&&d.getElementById('setting-lock-profile-shortcuts').checked;`),true,'Fresh settings actually select the v2 defaults');
    // Set older explicit choices only in this disposable fixture to verify
    // that changing the release defaults never overrides saved preferences.
    await execute(`window.SafariGoldenGate.write('home-layout','default');window.SafariGoldenGate.write('lock-clock-size','medium');window.SafariGoldenGate.write('lock-clock-style','light');window.SafariGoldenGate.write('lock-profile-shortcuts',false);return true;`);
    assert.equal(await execute(`const d=window.gBrowser.selectedBrowser.contentDocument,c=d.getElementById('setting-adaptive-colors');return !!c&&c.checked&&!c.disabled&&!!c.closest('#panel-appearance');`),true,'Adaptive colours has an enabled default-on switch in Appearance');
    for(const enabled of [false,true]) {
      assert.equal(await execute(`const d=window.gBrowser.selectedBrowser.contentDocument,c=d.getElementById('setting-adaptive-colors');c.checked=${enabled};c.dispatchEvent(new d.defaultView.Event('change',{bubbles:true}));return window.SafariGoldenGate.read('adaptive-colors');`),enabled,'Adaptive switch writes the persistent preference through the real settings UI');
    }
    const settingsValues=()=>execute(`return window.SafariGoldenGate.features.map(f=>[f.id,window.SafariGoldenGate.read(f.id)]);`);
    const valuesBeforeNavigation=await settingsValues();
    const sidebarPaint=()=>execute(`const d=window.gBrowser.selectedBrowser.contentDocument,w=d.defaultView,sidebar=d.querySelector('.settings-sidebar'),r=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height,bottom:b.bottom};};return {tabs:d.querySelectorAll('.settings-nav-item').length,selected:[...d.querySelectorAll('.settings-nav-item[aria-selected="true"]')].map(e=>e.id),visible:[...d.querySelectorAll('.settings-panel')].filter(e=>!e.hidden).map(e=>e.id),tabStops:[...d.querySelectorAll('.settings-nav-item')].filter(e=>e.tabIndex===0).map(e=>e.id),sidebar:r(sidebar),main:r(d.querySelector('main')),portfolio:r(d.getElementById('portfolio-link')),frost:w.getComputedStyle(sidebar).backdropFilter,icons:[...d.querySelectorAll('.settings-nav-item svg')].map(e=>({namespace:e.namespaceURI,color:w.getComputedStyle(e).color})),overflow:d.documentElement.scrollWidth>d.documentElement.clientWidth};`);
    assert.deepEqual((await sidebarPaint()).visible,['panel-appearance'],'Only the initial appearance section is shown');
    for(const width of [1100,480,320]) for(const scheme of [1,0]) {
      await command('WebDriver:SetWindowRect',{width,height:900});
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});return true;`);
      for(const section of ['appearance','interface','home','glass','context','updates']) {
        await execute(`window.gBrowser.selectedBrowser.contentDocument.getElementById('nav-${section}').click();return true;`);
        const paint=await sidebarPaint();
        assert.equal(paint.tabs,6);assert.deepEqual(paint.selected,['nav-'+section]);assert.deepEqual(paint.visible,['panel-'+section]);assert.deepEqual(paint.tabStops,['nav-'+section]);
        assert.equal(paint.overflow,false,'Sidebar and settings fit narrow windows');
        assert.ok(paint.sidebar.x+paint.sidebar.width<=paint.main.x,'Sidebar remains to the left');
        assert.ok(paint.portfolio.bottom<=paint.sidebar.bottom,'Portfolio stays inside sidebar footer');
        for(const icon of paint.icons){assert.equal(icon.namespace,'http://www.w3.org/2000/svg');assert.equal(icon.color,'rgb(0, 122, 255)');}
        assert.match(paint.frost,scheme===1?/blur\(3px\)/:/blur\(12px\)/);
        if(width===1100) {
          await command('Marionette:SetContext',{value:'content'});
          const shot=await command('WebDriver:TakeScreenshot',{full:false});
          fs.writeFileSync(path.join(qa,`settings-sidebar-${scheme}-${section}.png`),Buffer.from(shot.value,'base64'));
          await command('Marionette:SetContext',{value:'chrome'});
        }
      }
    }
    assert.deepEqual(await settingsValues(),valuesBeforeNavigation,'Sidebar navigation never alters a theme option');
    await execute(`window.SafariGoldenGate.write('liquid-glass',false);return true;`);
    assert.equal((await sidebarPaint()).frost,'none','Sidebar respects the existing Liquid Glass opt-out');
    await execute(`window.SafariGoldenGate.write('liquid-glass',true);return true;`);
    assert.equal(await execute(`const d=window.gBrowser.selectedBrowser.contentDocument;let opened=null;const original=window.openTrustedLinkIn;try{window.openTrustedLinkIn=(url,where)=>{opened={url,where};};d.getElementById('portfolio-link').click();return opened?.url==='https://portfolio-junior-martins.netlify.app/'&&opened.where==='tab';}finally{window.openTrustedLinkIn=original;}`),true,'Portfolio action opens only the supplied URL in a normal tab (QA intercepts before network)');
    await execute(`const d=window.gBrowser.selectedBrowser.contentDocument;d.getElementById('nav-appearance').click();d.getElementById('nav-appearance').focus();return true;`);
    await command('Marionette:SetContext',{value:'content'});
    await command('WebDriver:PerformActions',{actions:[{type:'key',id:'sidebar-keyboard',actions:[{type:'keyDown',value:'\uE015'},{type:'keyUp',value:'\uE015'}]}]});
    await command('Marionette:SetContext',{value:'chrome'});
    assert.deepEqual((await sidebarPaint()).selected,['nav-interface'],'ArrowDown selects the next sidebar item');
    await execute(`window.gBrowser.selectedBrowser.contentDocument.getElementById('nav-home').click();return true;`);
    console.log('PASS six settings sections, single visible pane, blue local vector icons, native keyboard, glass opt-out, supplied portfolio link, narrow layout and unchanged theme choices.');
    const homePaint=()=>execute(`
      const doc=window.gBrowser.selectedBrowser.contentDocument,w=doc.defaultView;
      const radio=doc.getElementById('setting-home-layout-default'),card=radio.closest('.home-layout-card'),img=card.querySelector('img');
      const r=card.getBoundingClientRect(),s=w.getComputedStyle(card);
      return {title:doc.getElementById('home-title').textContent,count:doc.querySelectorAll('.home-layout-card').length,
        checked:radio.checked,type:radio.type,label:doc.getElementById(radio.getAttribute('aria-labelledby')).textContent,
        description:doc.getElementById(radio.getAttribute('aria-describedby')).textContent,
        loaded:img.complete&&img.naturalWidth>0,width:r.width,height:r.height,background:s.backgroundColor,
        rootDark:doc.documentElement.hasAttribute('data-golden-gate-color-scheme'),
        overflow:doc.documentElement.scrollWidth>doc.documentElement.clientWidth,
        toggles:doc.querySelectorAll('.setting-row').length,
        cardY:[...doc.querySelectorAll('.home-layout-card')].map(e=>Math.round(e.getBoundingClientRect().y)),
        lockHidden:doc.getElementById('lock-options').hidden};
    `);
    await command('WebDriver:SetWindowRect',{width:1100,height:900});
    for(const scheme of [1,0]){
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});return true;`);
      await sleep(150);
      const paint=await homePaint();
      assert.equal(paint.title,'Tela inicial');assert.equal(paint.count,3);
      assert.equal(paint.type,'radio');assert.equal(paint.label,'Padrão');assert.ok(paint.description);
      assert.equal(paint.checked,true);assert.equal(paint.loaded,true);
      assert.ok(paint.width>230&&paint.width<250);assert.ok(paint.height<210,'Three small preview cards');
      assert.equal(new Set(paint.cardY).size,1,'All three previews share one row');assert.equal(paint.lockHidden,true);
      assert.equal(paint.rootDark,scheme===0);assert.equal(paint.overflow,false);
      assert.equal(paint.toggles,19,'Interface uses preview cards instead of a settings row; retired media/editable controls stay absent');
      await execute(`const doc=window.gBrowser.selectedBrowser.contentDocument;doc.querySelector('.home-section').scrollIntoView({block:'start'});return true;`);
      await command('Marionette:SetContext',{value:'content'});
      const shot=await command('WebDriver:TakeScreenshot',{full:false});
      fs.writeFileSync(path.join(qa,'home-settings-'+scheme+'.png'),Buffer.from(shot.value,'base64'));
      await command('Marionette:SetContext',{value:'chrome'});
      console.log('PASS home settings:',JSON.stringify(paint));
    }
    await execute(`const doc=window.gBrowser.selectedBrowser.contentDocument;const input=doc.getElementById('setting-home-layout-safari');input.closest('label').querySelector('img').click();return true;`);
    assert.equal(await execute('return window.SafariGoldenGate.read("home-layout");'),'safari','Safari card saves its actual layout choice');
    assert.equal(await execute('return window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-home-layout-default").checked;'),false,'Only one Home layout can be selected');
    await execute(`const doc=window.gBrowser.selectedBrowser.contentDocument;doc.getElementById('setting-home-layout-lock-screen').closest('label').querySelector('img').click();return true;`);
    assert.equal(await execute('return window.SafariGoldenGate.read("home-layout");'),'lock-screen','Third Home layout saves from its preview');
    assert.equal(await execute(`const doc=window.gBrowser.selectedBrowser.contentDocument;const img=doc.getElementById('setting-home-layout-lock-screen').closest('label').querySelector('img');return img.complete&&img.naturalWidth>0&&doc.querySelectorAll('.home-layout-radio:checked').length===1;`),true);
    assert.equal((await homePaint()).lockHidden,false,'Lock Screen reveals its own controls');
    assert.equal(await execute(`const doc=window.gBrowser.selectedBrowser.contentDocument;return doc.querySelectorAll('.lock-font-sample').length===5&&doc.getElementById('setting-lock-clock-style-light').checked;`),true,'Current clock stays available alongside four new styles');
    for(const style of ['bold','rounded','serif','serif-bold']) {
      await execute(`window.gBrowser.selectedBrowser.contentDocument.getElementById('setting-lock-clock-style-${style}').closest('label').querySelector('.lock-font-sample').click();return true;`);
      assert.equal(await execute(`return window.SafariGoldenGate.read('lock-clock-style');`),style,'Preview selects and saves actual style');
    }
    assert.equal(await execute(`try{window.SafariGoldenGate.write('lock-clock-style','invalid');return false;}catch{return true;}`),true);
    await execute(`window.gBrowser.selectedBrowser.contentDocument.querySelector('.home-section').scrollIntoView({block:'start'});return true;`);
    await command('Marionette:SetContext',{value:'content'});
    const lockSettingsShot=await command('WebDriver:TakeScreenshot',{full:false});
    fs.writeFileSync(path.join(qa,'lock-settings.png'),Buffer.from(lockSettingsShot.value,'base64'));
    await command('Marionette:SetContext',{value:'chrome'});
    assert.equal(await execute(`return window.gBrowser.selectedBrowser.contentDocument.getElementById('setting-lock-clock-size-medium').checked;`),true,'Current size remains the default');
    await execute(`const doc=window.gBrowser.selectedBrowser.contentDocument;doc.getElementById('setting-lock-clock-size-large').click();doc.getElementById('setting-lock-profile-shortcuts').click();doc.getElementById('setting-lock-show-profile').click();return true;`);
    assert.equal(await execute(`return window.SafariGoldenGate.read('lock-clock-size');`),'large');
    assert.equal(await execute(`const doc=window.gBrowser.selectedBrowser.contentDocument;return doc.getElementById('setting-lock-profile-shortcuts').disabled&&doc.getElementById('setting-lock-profile-shortcuts').checked;`),true,'Inline row is disabled without profile but retains saved choice');
    await execute(`window.gBrowser.selectedBrowser.contentDocument.getElementById('setting-lock-show-profile').click();return true;`);
    assert.equal(await execute(`return window.gBrowser.selectedBrowser.contentDocument.getElementById('setting-lock-profile-shortcuts').disabled;`),false);
    assert.equal(await execute(`try{window.SafariGoldenGate.write('lock-clock-size','invalid');return false;}catch{return true;}`),true);
    await execute(`const doc=window.gBrowser.selectedBrowser.contentDocument;doc.querySelector('.home-layout-preview').click();return true;`);
    assert.equal(await execute('return Services.prefs.getStringPref("safari-golden-gate.home.layout");'),'default','Clicking preview selects and saves');
    assert.deepEqual(await prefSnapshot(),before,'Native homepage/new-tab choices are untouched');
    assert.equal(await execute(`try{window.SafariGoldenGate.write('home-layout','unknown');return false;}catch{return true;}`),true);
    assert.equal(await execute(`try{window.SafariGoldenGate.write('home-layout',false);return false;}catch{return true;}`),true);
    await execute(`Services.prefs.setStringPref('safari-golden-gate.home.layout','unknown');return true;`);
    assert.equal(await execute('return window.SafariGoldenGate.read("home-layout");'),'lock-screen','Unknown saved choice falls back to the new release default');
    await execute(`window.SafariGoldenGate.write('home-layout','default');window.gBrowser.removeTab(window.gBrowser.selectedTab);window.SafariGoldenGate.open(window);return true;`);
    await sleep(250);
    const reopenedHandles=await command('WebDriver:GetWindowHandles');
    await command('WebDriver:SwitchToWindow',{handle:(reopenedHandles.value||reopenedHandles).at(-1)});
    await execute(`window.gBrowser.selectedBrowser.contentDocument.getElementById('nav-home').click();return true;`);
    assert.equal((await homePaint()).checked,true,'Reopening settings retains selection');
    assert.equal(await execute(`return window.SafariGoldenGate.read('lock-clock-size')==='large'&&window.SafariGoldenGate.read('lock-profile-shortcuts');`),true,'Lock options persist when reopening settings');
    assert.equal(await execute(`return window.SafariGoldenGate.read('lock-clock-style');`),'serif-bold','Clock face also persists across reopening');
    await command('WebDriver:SetWindowRect',{width:480,height:750});
    await sleep(150);
    assert.equal((await homePaint()).overflow,false,'No horizontal overflow in small windows');
    assert.equal(new Set((await homePaint()).cardY).size,1,'Three preview cards remain on one row in narrow windows');
    await execute(`window.gBrowser.selectedBrowser.contentDocument.getElementById('setting-home-layout-default').focus();return true;`);
    await command('Marionette:SetContext',{value:'content'});
    await command('WebDriver:PerformActions',{actions:[{type:'key',id:'home-keyboard',actions:[{type:'keyDown',value:' '},{type:'keyUp',value:' '}]}]});
    await command('Marionette:SetContext',{value:'chrome'});
    assert.equal((await homePaint()).checked,true,'Native radio supports keyboard selection');
    console.log('PASS persisted selection, validation, accessible native radio and responsive layout; no homepage override.');
  } else if (process.argv.includes('--interface-only')) {
    const waitFor=async(script,label)=>{
      for(let i=0;i<60;i++){if(await execute(script))return;await sleep(100);}
      throw new Error('Timed out: '+label);
    };
    const requests=[];
    fixtureServer=http.createServer((req,res)=>{
      requests.push(req.url);
      if(req.url==='/engine.xml'){
        res.setHeader('Content-Type','application/opensearchdescription+xml');
        res.end('<?xml version="1.0"?><OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/"><ShortName>Golden Gate Local QA</ShortName><Description>Disposable local search fixture</Description><InputEncoding>UTF-8</InputEncoding><Url type="text/html" template="http://127.0.0.1:'+fixtureServer.address().port+'/search?q={searchTerms}"/></OpenSearchDescription>');
      }else{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><title>Golden Gate local search QA</title><body style="background:linear-gradient(120deg,#d2dcff,#fcdbd1);min-height:100vh">'+req.url+'</body>');}
    });
    await new Promise(resolve=>fixtureServer.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+fixtureServer.address().port;
    await execute(`Services.prefs.setBoolPref('browser.search.suggest.enabled',false);Services.prefs.setBoolPref('browser.urlbar.suggest.searches',false);Services.prefs.setBoolPref('browser.urlbar.suggest.trending',false);window.__ggOriginalURLInput=window.gURLBar.inputField;window.__ggOriginalURLSelect=window.gURLBar.select;return true;`);
    await command('Marionette:SetContext',{value:'content'});
    await command('WebDriver:Navigate',{url:origin+'/start'});
    await command('Marionette:SetContext',{value:'chrome'});
    assert.equal(await execute('return window.SafariGoldenGate.read("interface-layout");'),'horizon');
    await execute('window.SafariGoldenGate.open(window);return true;');
    await waitFor('return !!window.gBrowser.selectedBrowser.contentDocument?.getElementById("setting-interface-layout");','interface settings');
    assert.deepEqual(await execute(`const d=window.gBrowser.selectedBrowser.contentDocument;d.getElementById('nav-interface').click();return [...d.querySelectorAll('#setting-interface-layout input')].map(o=>o.value);`),['horizon','focus','cupertino']);
    const pick=async value=>{
      await execute(`const d=window.gBrowser.selectedBrowser.contentDocument,b=d.getElementById('setting-interface-layout-${value}');b.checked=true;b.dispatchEvent(new d.defaultView.Event('change',{bubbles:true}));return true;`);
      await sleep(200);
    };
    const geometry=()=>execute(`const r=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height,right:b.right};};const u=document.getElementById('urlbar-container'),t=document.getElementById('TabsToolbar');return {url:r(u),tabs:r(t),opacity:getComputedStyle(u).opacity,position:getComputedStyle(u).position};`);
    const horizon=await geometry();assert.equal(horizon.url.width,218);
    await pick('focus');const focus=await geometry();
    assert.equal(focus.opacity,'0');assert.equal(focus.position,'fixed');
    assert.ok(focus.tabs.x<horizon.tabs.x-150,'Hidden URL space is reclaimed for tabs');
    assert.equal(await execute('return window.gURLBar.inputField===window.__ggOriginalURLInput&&window.gURLBar.select===window.__ggOriginalURLSelect;'),true,'Original input and native commands are retained');
    console.log('Focus geometry:',{horizon,focus});
    const keys=async values=>command('WebDriver:PerformActions',{actions:[{type:'key',id:'keyboard',actions:values.map(([type,value])=>({type,value}))}]});
    const open=async()=>{
      await keys([['keyDown','\uE009'],['keyDown','k'],['keyUp','k'],['keyUp','\uE009']]);
      await waitFor('return document.documentElement.getAttribute("data-golden-gate-spotlight")==="open"&&document.activeElement===window.gURLBar.inputField;','Ctrl+K native Spotlight');
      assert.equal(await execute('return window.gURLBar.inputField.selectionEnd-window.gURLBar.inputField.selectionStart===window.gURLBar.inputField.value.length;'),true,'Current address is selected for replacement');
    };
    const enter=()=>keys([['keyDown','\uE007'],['keyUp','\uE007']]);
    const nativeAddressState=()=>execute(`const b=window.gURLBar,i=b.inputField;return {value:i.value,full:b.untrimmedValue,start:i.selectionStart,end:i.selectionEnd,mode:b.searchMode,view:b.view.isOpen,focused:document.activeElement===i};`);
    // Compare real keyboard actions, including an unfinished edit. Ctrl+K must
    // not silently revert a draft that Firefox's Ctrl+L would preserve.
    for(const draft of [null,'unfinished address edit']) {
      if(draft) {
        await open();const e=await command('WebDriver:FindElement',{using:'css selector',value:'#urlbar-input'});
        await command('WebDriver:ElementSendKeys',{id:e.value['element-6066-11e4-a52e-4f735466cecf'],text:draft});
      }
      await keys([['keyDown','\uE009'],['keyDown','l'],['keyUp','l'],['keyUp','\uE009']]);await sleep(150);
      const ctrlL=await nativeAddressState();
      await open();await sleep(150);
      assert.deepEqual(await nativeAddressState(),ctrlL,'Ctrl+K uses precisely Ctrl+L native address selection/autocomplete, including existing edits');
    }
    await execute('window.gURLBar.handleRevert();return true;');
    for(const scheme of [1,0]) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});return true;`);
      await sleep(200);
      await open();
      const visualInput=await command('WebDriver:FindElement',{using:'css selector',value:'#urlbar-input'});
      await command('WebDriver:ElementSendKeys',{id:visualInput.value['element-6066-11e4-a52e-4f735466cecf'],text:'spotlight visual QA'});
      await waitFor('return window.gURLBar.view.isOpen;','native search suggestions');await sleep(150);
      const box=await geometry();
      const results=await execute(`const r=window.gURLBar.view.panel.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};`);
      assert.ok(Math.abs(results.x-box.url.x)<1&&Math.abs(results.width-box.url.width)<1,'Suggestions align with the Spotlight card');
      assert.ok(Math.abs(results.y-(box.url.y+box.url.height))<=2,'Suggestions join directly beneath the input');
      const viewport=await execute('return window.innerWidth;');
      assert.ok(Math.abs(box.url.x+box.url.width/2-viewport/2)<1,'Spotlight is horizontally centered');
      assert.equal(box.opacity,'1');assert.ok(box.url.width>=500);
      const switcher=await command('WebDriver:FindElement',{using:'css selector',value:'#urlbar .searchmode-switcher'});
      await command('WebDriver:ElementClick',{id:switcher.value['element-6066-11e4-a52e-4f735466cecf']});
      await waitFor('return document.querySelector("#urlbar .searchmode-switcher-panel")?.state==="open";','native engine selector');
      await sleep(150);
      const enginePanel=await execute(`const p=document.querySelector('#urlbar .searchmode-switcher-panel'),s=getComputedStyle(p),part=p.shadowRoot.querySelector('[part="content"]');return {state:p.state,spotlight:document.documentElement.getAttribute('data-golden-gate-spotlight'),opacity:getComputedStyle(document.getElementById('urlbar-container')).opacity,filter:s.getPropertyValue('--gg-spotlight-engine-frost').trim(),radius:s.getPropertyValue('--panel-border-radius').trim(),content:part?{background:getComputedStyle(part).backgroundColor,filter:getComputedStyle(part).backdropFilter}:null,engines:p.querySelectorAll('panel-item').length};`);
      console.log('Native engine selector:',scheme,enginePanel);
      assert.equal(enginePanel.spotlight,'open');assert.equal(enginePanel.opacity,'1');
      assert.equal(enginePanel.filter,'blur(18px) saturate(1.65)');assert.equal(enginePanel.radius,'22px');
      assert.equal(enginePanel.content?.filter,'blur(18px) saturate(1.65)','The actual native shadow surface receives the blur');
      assert.ok(enginePanel.engines>1,'Native engine/local-search options remain available');
      if(process.argv.includes('--keep-qa')) {
        const png=await execute(`const c=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');c.width=window.innerWidth;c.height=window.innerHeight;c.getContext('2d').drawWindow(window,0,0,c.width,c.height,'white');return c.toDataURL('image/png').split(',')[1];`);
        fs.writeFileSync(path.join(qa,'focus-engines-'+scheme+'.png'),Buffer.from(png,'base64'));
      }
      await keys([['keyDown','\uE00C'],['keyUp','\uE00C']]);
      await waitFor('return document.querySelector("#urlbar .searchmode-switcher-panel")?.state==="closed";','Escape dismisses selector');
      assert.equal(await execute('return document.documentElement.getAttribute("data-golden-gate-spotlight");'),'open','First Escape closes only engine selector');
      await command('WebDriver:ElementClick',{id:switcher.value['element-6066-11e4-a52e-4f735466cecf']});
      await waitFor('return document.querySelector("#urlbar .searchmode-switcher-panel")?.state==="open";','reopen engine selector');
      const engineName=await execute('return document.querySelector("#urlbar .searchmode-switcher-installed").dataset.engineName;');
      // XUL popup widgets have a separate native window in headless Firefox;
      // invoke the real panel-item's button, without replacing its command.
      await execute('document.querySelector("#urlbar .searchmode-switcher-installed").shadowRoot.querySelector("button").click();return true;');
      await waitFor(`return window.gURLBar.searchMode?.engineName===${JSON.stringify(engineName)};`,'native engine choice');
      assert.equal(await execute('return document.documentElement.getAttribute("data-golden-gate-spotlight");'),'open','Selecting an engine keeps Spotlight open');
      await execute('window.gURLBar.searchMode=null;return true;');
      await keys([['keyDown','\uE00C'],['keyUp','\uE00C']]);
      assert.equal(await execute('return document.documentElement.hasAttribute("data-golden-gate-spotlight");'),false,'Escape closes');
      await open();await execute('document.getElementById("golden-gate-spotlight-scrim").click();return true;');
      assert.equal(await execute('return document.documentElement.hasAttribute("data-golden-gate-spotlight");'),false,'Outside click closes');
      await execute('window.SafariGoldenGate.write("liquid-glass-url",false);return true;');await open();
      assert.deepEqual(await execute('const c=getComputedStyle(window.gURLBar);return [c.backgroundColor,c.backdropFilter];'),[scheme===1?'rgb(255, 255, 255)':'rgb(40, 40, 40)','none'],'Spotlight respects the URL glass opt-out');
      await execute('window.SafariGoldenGate.write("liquid-glass-url",true);Services.prefs.setIntPref("ui.prefersReducedTransparency",1);return true;');await open();
      await waitFor('return getComputedStyle(window.gURLBar).backdropFilter==="none";','reduced-transparency media query');
      assert.equal(await execute('return getComputedStyle(window.gURLBar).backdropFilter;'),'none','Reduced transparency removes glass');
      await execute('Services.prefs.clearUserPref("ui.prefersReducedTransparency");return true;');
      await keys([['keyDown','\uE00C'],['keyUp','\uE00C']]);
      console.log('PASS Focus:',scheme===1?'light':'dark','Ctrl+K current URL, centered native input, Esc/outside dismissal and reclaimed tab space.');
    }
    await execute('window.maximize();return true;');await sleep(150);await open();
    const maximized=await geometry();assert.equal(maximized.url.width,680);
    await keys([['keyDown','\uE00C'],['keyUp','\uE00C']]);
    await command('WebDriver:SetWindowRect',{width:480,height:700});await open();
    const narrow=await geometry(),narrowViewport=await execute('return window.innerWidth;');console.log('Narrow Focus:',narrow,narrowViewport);assert.ok(narrow.url.width<=Math.min(680,narrowViewport-40)+1&&narrow.url.x>=15,'Spotlight fits the actual Firefox viewport');
    await keys([['keyDown','\uE00C'],['keyUp','\uE00C']]);
    await command('WebDriver:SetWindowRect',{width:1366,height:768});
    await execute('document.documentElement.setAttribute("customizing","true");return true;');
    assert.equal((await geometry()).url.width,218,'Toolbar customization exposes the original address bar');
    await execute('document.documentElement.removeAttribute("customizing");return true;');
    await execute(`const {SearchService:search}=ChromeUtils.importESModule('moz-src:///toolkit/components/search/SearchService.sys.mjs');return search.addOpenSearchEngine('${origin}/engine.xml').then(engine=>search.setDefault(engine,search.CHANGE_REASON.USER));`);
    await open();
    const input=await command('WebDriver:FindElement',{using:'css selector',value:'#urlbar-input'});
    const inputId=input.value['element-6066-11e4-a52e-4f735466cecf'];
    await command('WebDriver:ElementSendKeys',{id:inputId,text:origin+'/target'});await sleep(300);await enter();
    await waitFor(`return window.gBrowser.selectedBrowser.currentURI.spec==='${origin}/target';`,'native address navigation');
    await waitFor('return !document.documentElement.hasAttribute("data-golden-gate-spotlight");','navigation closes Spotlight');
    await open();await command('WebDriver:ElementSendKeys',{id:inputId,text:'golden gate spotlight'});await sleep(300);await enter();
    await waitFor('return window.gBrowser.selectedBrowser.currentURI.spec.includes("/search?q=");','default-engine search');
    assert.ok(requests.some(url=>url.startsWith('/search?')&&new URL(origin+url).searchParams.get('q')==='golden gate spotlight'),'Search uses the selected Firefox engine and native encoding');
    await execute('window.SafariGoldenGate.open(window);return true;');
    await waitFor('return !!window.gBrowser.selectedBrowser.contentDocument?.getElementById("setting-interface-layout");','settings return');
    await execute('window.gBrowser.selectedBrowser.contentDocument.getElementById("nav-interface").click();return true;');
    await pick('cupertino');
    const rows=()=>execute(`const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};return {nav:rect(document.getElementById('nav-bar')),tabs:rect(document.getElementById('TabsToolbar')),url:rect(window.gURLBar),slot:rect(document.getElementById('urlbar-container')),menu:rect(document.getElementById('PanelUI-menu-button')),controls:[...document.querySelectorAll('#TabsToolbar .titlebar-button')].map(rect),content:rect(window.gBrowser.selectedBrowser),position:getComputedStyle(document.getElementById('TabsToolbar')).position,spotlight:document.documentElement.hasAttribute('data-golden-gate-spotlight')};`);
    for(const scheme of [1,0]) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});return true;`);await sleep(200);
      const traditional=await rows();console.log('Cupertino:',scheme,traditional);
      assert.equal(traditional.spotlight,false);assert.equal(traditional.position,'relative');
      assert.ok(traditional.tabs.y>=traditional.nav.bottom,'Tabs are on their own row beneath navigation');
      assert.ok(traditional.content.y>=traditional.tabs.bottom,'Tab row reserves real space above website');
      assert.ok(traditional.url.y>=traditional.nav.y&&traditional.url.bottom<=traditional.nav.bottom+1,'Current URL remains in upper toolbar');
      assert.ok(Math.abs(traditional.url.x+traditional.url.width/2-(traditional.nav.x+traditional.nav.width/2))<1,'URL is centered on the full window, not the remaining toolbar gap');
      const headerPaint=()=>execute(`const t=getComputedStyle(document.getElementById('TabsToolbar')),n=getComputedStyle(document.getElementById('nav-bar'));return {tabs:t.backgroundColor,image:t.backgroundImage,nav:n.backgroundColor};`);
      const neutralHeader=await headerPaint();
      assert.equal(neutralHeader.tabs,neutralHeader.nav,'Tabs share the neutral navigation background');
      assert.equal(neutralHeader.image,'none','No tinted header image bleeds into the tab row');
      assert.ok(traditional.tabs.width>1300,'Traditional tab strip uses the full window width');
      assert.ok(traditional.controls.every(r=>r.height===0||r.bottom<=traditional.nav.bottom+1),'Window controls stay in top navigation row');
      await execute('window.gURLBar.inputField.focus();return true;');await sleep(100);
      assert.equal((await rows()).spotlight,false,'Normal address editing stays in toolbar');
      await keys([['keyDown','\uE009'],['keyDown','l'],['keyUp','l'],['keyUp','\uE009']]);
      assert.equal((await rows()).spotlight,false,'Ctrl+L keeps native in-toolbar address editing in Cupertino');
      await open();
      const overlay=await rows(),viewport=await execute('return window.innerWidth;');
      assert.equal(overlay.url.width,680);assert.ok(Math.abs(overlay.url.x+overlay.url.width/2-viewport/2)<1,'Cupertino Spotlight is centered');
      assert.deepEqual(overlay.slot,traditional.slot,'The real URL toolbar slot stays reserved while Spotlight is open');
      assert.deepEqual(await headerPaint(),neutralHeader,'Opening Spotlight does not alter the tab-row background');
      const retained=await execute(`const e=document.getElementById('golden-gate-cupertino-address'),r=e.getBoundingClientRect();return {text:e.textContent,display:getComputedStyle(e).display,hidden:e.getAttribute('aria-hidden'),inert:e.inert,x:r.x,width:r.width,height:r.height};`);
      assert.equal(retained.display,'block');assert.ok(retained.text.includes('settings.xhtml'));
      assert.equal(retained.hidden,'true');assert.equal(retained.inert,true);
      assert.ok(Math.abs(retained.x-traditional.url.x)<1&&Math.abs(retained.width-traditional.url.width)<1&&retained.height===30,'A non-editable current address stays painted in the original URL slot');
      if(process.argv.includes('--keep-qa')) {
        const png=await execute(`const c=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');c.width=window.innerWidth;c.height=window.innerHeight;c.getContext('2d').drawWindow(window,0,0,c.width,c.height,'white');return c.toDataURL('image/png').split(',')[1];`);
        fs.writeFileSync(path.join(qa,'cupertino-spotlight-'+scheme+'.png'),Buffer.from(png,'base64'));
      }
      await keys([['keyDown','\uE00C'],['keyUp','\uE00C']]);
      assert.deepEqual((await rows()).url,traditional.url,'Escape restores URL to the exact toolbar position');
      await keys([['keyDown','\uE009'],['keyDown','k'],['keyUp','k'],['keyUp','\uE009']]);
      await waitFor('return document.documentElement.getAttribute("data-golden-gate-spotlight")==="open";','Cupertino Ctrl+K Spotlight');
      // In address mode Firefox shows site identity for the loaded chrome:
      // page. Enter a normal query to reveal its native engine selector.
      const searchInput=await command('WebDriver:FindElement',{using:'css selector',value:'#urlbar-input'});
      await command('WebDriver:ElementSendKeys',{id:searchInput.value['element-6066-11e4-a52e-4f735466cecf'],text:'engine selector QA'});
      await waitFor('return document.querySelector("#urlbar .searchmode-switcher").getBoundingClientRect().width>0;','native selector after query');
      const engineSwitcher=await command('WebDriver:FindElement',{using:'css selector',value:'#urlbar .searchmode-switcher'});
      await command('WebDriver:ElementClick',{id:engineSwitcher.value['element-6066-11e4-a52e-4f735466cecf']});
      await waitFor('return document.querySelector("#urlbar .searchmode-switcher-panel")?.state==="open";','Cupertino engine selector');
      assert.equal((await rows()).spotlight,true,'Engine popup does not close Cupertino Spotlight');
      await keys([['keyDown','\uE00C'],['keyUp','\uE00C']]);
      await waitFor('return document.querySelector("#urlbar .searchmode-switcher-panel")?.state==="closed";','Cupertino selector closes');
      await keys([['keyDown','\uE00C'],['keyUp','\uE00C']]);
      assert.equal(await execute('return window.gURLBar.untrimmedValue;'),'chrome://golden-gate/content/settings.xhtml','Cancelling Cupertino Spotlight restores the current address, not an empty search field');
      await execute('window.gURLBar.searchMode=null;return true;');
      if(process.argv.includes('--keep-qa')) {
        const png=await execute(`const c=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');c.width=window.innerWidth;c.height=window.innerHeight;c.getContext('2d').drawWindow(window,0,0,c.width,c.height,'white');return c.toDataURL('image/png').split(',')[1];`);
        fs.writeFileSync(path.join(qa,'cupertino-'+scheme+'.png'),Buffer.from(png,'base64'));
      }
    }
    for(const width of [1100,500]) {
      await command('WebDriver:SetWindowRect',{width,height:800});await sleep(100);
      const responsive=await rows();
      console.log('Responsive Cupertino:',width,responsive);
      assert.ok(responsive.url.width>=100,'Cupertino URL stays usable on narrower windows');
      assert.ok(responsive.url.right<=responsive.menu.x,'URL does not overlap the menu');
      assert.ok(Math.abs(responsive.url.x+responsive.url.width/2-responsive.nav.width/2)<1,'URL remains truly centered when resized');
      const cards=await execute(`const d=window.gBrowser.selectedBrowser.contentDocument,c=[...d.querySelectorAll('.interface-card')].map(e=>{const r=e.getBoundingClientRect();return {y:r.y,bottom:r.bottom,width:r.width};});return {cards:c,overflow:d.documentElement.scrollWidth>d.documentElement.clientWidth,previews:d.querySelectorAll('.interface-preview').length,checked:d.querySelectorAll('#setting-interface-layout input:checked').length};`);
      assert.equal(cards.previews,3);assert.equal(cards.checked,1);assert.equal(cards.overflow,false,'Interface previews fit narrow settings viewport');
      assert.ok(cards.cards.every((r,i)=>!i||r.y>=cards.cards[i-1].bottom),'Interface cards form a vertical list');
    }
    await command('WebDriver:SetWindowRect',{width:1366,height:768});
    await execute('window.maximize();return true;');await sleep(100);
    assert.ok((await rows()).tabs.y>=(await rows()).nav.bottom,'Maximized Cupertino keeps two toolbar rows');
    await execute('window.restore();return true;');await sleep(100);
    await command('WebDriver:SetWindowRect',{width:1366,height:768});
    for(const style of ['windows','jr-ligths','macos']) {
      await execute(`window.SafariGoldenGate.write('controls-27','${style}');return true;`);await sleep(100);
      const chromeRows=await rows();
      assert.ok(chromeRows.controls.every(r=>r.height===0||r.bottom<=chromeRows.nav.bottom+1),style+' controls stay above tabs');
      assert.ok(chromeRows.url.right<chromeRows.menu.x,style+' controls preserve URL/menu separation');
    }
    // The same native field must follow the selected browser, without an extra
    // mirrored field that can display an old tab's URL.
    await execute(`window.__ggCupertinoSettingsTab=window.gBrowser.selectedTab;window.gBrowser.selectedTab=window.gBrowser.addTab('${origin}/cupertino-selected',{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});return true;`);
    await waitFor(`return window.gURLBar.untrimmedValue==='${origin}/cupertino-selected';`,'current-tab address');
    assert.equal((await rows()).spotlight,false,'Switching tabs leaves the normal Cupertino toolbar visible');
    await open();
    const nativeInput=await command('WebDriver:FindElement',{using:'css selector',value:'#urlbar-input'});
    await command('WebDriver:ElementSendKeys',{id:nativeInput.value['element-6066-11e4-a52e-4f735466cecf'],text:origin+'/cupertino-target'});await sleep(200);await enter();
    await waitFor(`return window.gBrowser.selectedBrowser.currentURI.spec==='${origin}/cupertino-target'&&!document.documentElement.hasAttribute('data-golden-gate-spotlight');`,'Cupertino native Spotlight navigation');
    await execute('window.gBrowser.selectedTab=window.__ggCupertinoSettingsTab;return true;');await sleep(100);
    console.log('PASS Cupertino rows, native URL editing, Spotlight, window controls, narrow windows and stacked preview radio cards.');
    await pick('horizon');const restored=await geometry();assert.equal(restored.url.width,218);assert.equal(restored.opacity,'1');
    assert.ok(Math.abs(restored.tabs.x-horizon.tabs.x)<1,'Horizon restores the original compact row');
    assert.equal(await execute('return Services.prefs.getStringPref("safari-golden-gate.interface.layout");'),'horizon');
    // Native localized success hints only: no login database, submitted forms,
    // saved credentials or password-manager writes are involved in this test.
    for(const scheme of [1,0])for(const glass of [true,false])for(const message of ['confirmation-hint-password-created','confirmation-hint-password-updated']) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('liquid-glass-menus',${glass});window.ConfirmationHint.show(document.getElementById('PanelUI-menu-button'),'${message}');return true;`);
      await waitFor('return document.getElementById("confirmation-hint")?.state==="open";','native password confirmation hint');
      await execute(`return document.l10n.translateElements([document.getElementById('confirmation-hint-message')]).then(()=>true);`);await sleep(160);
      const hint=await execute(`const p=document.getElementById('confirmation-hint'),m=document.getElementById('confirmation-hint-message'),c=getComputedStyle(m),part=p.shadowRoot.querySelector('[part="content"]'),r=m.getBoundingClientRect();return {text:m.textContent||m.value,color:c.color,opacity:c.opacity,width:r.width,height:r.height,background:getComputedStyle(part).backgroundColor};`);
      console.log('Password success hint:',scheme,glass,message,hint);
      assert.ok(hint.text.trim().length>3&&hint.width>0&&hint.height>0,'Native localized success text is present and laid out');
      assert.equal(hint.color,scheme===1?'rgba(0, 0, 0, 0.88)':'rgb(255, 255, 255)','Success text has the correct light/dark contrast');
      assert.equal(hint.background,scheme===1?(glass?'rgba(255, 255, 255, 0.88)':'rgb(255, 255, 255)'):(glass?'rgba(40, 40, 40, 0.92)':'rgb(40, 40, 40)'),'Hint surface follows the menu palette');
      await execute('document.getElementById("confirmation-hint").hidePopup();return true;');
      await waitFor('return document.getElementById("confirmation-hint").state==="closed";','hint dismissed');
    }
    await execute(`window.__ggSplitA=window.gBrowser.addTrustedTab('${origin}/split-a');window.__ggSplitB=window.gBrowser.addTrustedTab('${origin}/split-b');window.gBrowser.addTabSplitView([window.__ggSplitA,window.__ggSplitB],{insertBefore:window.__ggSplitA,trigger:'menu_open'});window.gBrowser.selectedTab=window.__ggSplitA;return true;`);
    await waitFor('return !!window.__ggSplitA.splitview?.hasAttribute("hasactivetab");','native split-view pair');
    for(const vertical of [false,true])for(const scheme of [1,0])for(const glass of [true,false]) {
      await execute(`Services.prefs.setBoolPref('sidebar.verticalTabs',${vertical});Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('liquid-glass',${glass});return true;`);await sleep(200);
      const pair=await execute(`const p=window.__ggSplitA.splitview,c=getComputedStyle(p);return {name:p.localName,background:c.backgroundColor,image:c.backgroundImage,tabs:p.tabs.length,selected:p.hasAttribute('hasactivetab'),panes:window.gBrowser.activeSplitView?.tabs.length,icon:window.__ggSplitA.querySelector('.tab-icon-image').isConnected};`);
      assert.equal(pair.name,'tab-split-view-wrapper');assert.equal(pair.background,'rgba(0, 0, 0, 0)');assert.equal(pair.image,'none');
      assert.equal(pair.tabs,2);assert.equal(pair.panes,2);assert.equal(pair.selected,true);assert.equal(pair.icon,true);
      console.log('PASS split-view without extra tint:',vertical?'vertical':'horizontal',scheme,glass);
    }
    await execute('window.__ggSplitA.splitview.unsplitTabs("menu_separate");Services.prefs.setBoolPref("sidebar.verticalTabs",false);return true;');
    assert.equal(await execute('return !window.__ggSplitA.splitview&&!window.__ggSplitB.splitview;'),true,'Native split/unsplit commands remain intact');
    for(const layout of ['focus','cupertino']) {
      await execute(`window.SafariGoldenGate.write('interface-layout','${layout}');window.gBrowser.selectedBrowser.focus();return true;`);
      await execute('window.gURLBar.inputField.focus();return true;');await sleep(100);
      assert.equal(await execute('return document.documentElement.hasAttribute("data-golden-gate-spotlight");'),false,'Programmatic URL focus restoration is not a Spotlight request');
      await execute('window.gBrowser.selectedBrowser.focus();window.__ggURLFocusEvents=[];window.__ggTrackURLFocus=e=>window.__ggURLFocusEvents.push({id:e.target.id,tag:e.target.localName});window.gURLBar.addEventListener("focusin",window.__ggTrackURLFocus);window.BrowserCommands.addTabSplitView();return true;');
      await waitFor('return !!window.gBrowser.activeSplitView;','native Split View command');await sleep(250);
      const entry=await execute('return {open:document.documentElement.hasAttribute("data-golden-gate-spotlight"),events:window.__ggURLFocusEvents,focused:document.activeElement?.id};');
      console.log('Split View focus on entry:',layout,entry);
      assert.equal(entry.open,false,'Entering Split View must not open Spotlight');
      await execute('document.getElementById("split-view-button").focus();return true;');await sleep(100);
      assert.equal(await execute('return document.documentElement.hasAttribute("data-golden-gate-spotlight");'),false,'Focusing the native split-view action is not a search request');
      await execute('window.gBrowser.activeSplitView.unsplitTabs("icon_separate");return true;');await sleep(250);
      assert.equal(await execute('return document.documentElement.hasAttribute("data-golden-gate-spotlight");'),false,'Leaving Split View must not open Spotlight');
      await execute('window.gURLBar.removeEventListener("focusin",window.__ggTrackURLFocus);return true;');
      await open();await keys([['keyDown','\uE00C'],['keyUp','\uE00C']]);
      if(layout==='focus') {
        await keys([['keyDown','\uE009'],['keyDown','l'],['keyUp','l'],['keyUp','\uE009']]);
        await waitFor('return document.documentElement.hasAttribute("data-golden-gate-spotlight");','native address command still reveals Focus');
        await keys([['keyDown','\uE00C'],['keyUp','\uE00C']]);
        await execute('window.gURLBar.handoff("native handoff QA");return true;');
        await waitFor('return document.documentElement.hasAttribute("data-golden-gate-spotlight");','native new-tab search handoff remains visible');
        await keys([['keyDown','\uE00C'],['keyUp','\uE00C']]);
      }
    }
    console.log('PASS native URL navigation, default-engine search, no command/input replacement, saved selection and reversible Horizon layout.');
  } else if (process.argv.includes('--controls-only')) {
    assert.equal(await execute('return window.SafariGoldenGate.read("controls-27");'),'macos');
    await execute('Services.prefs.setBoolPref("safari-golden-gate.controls.golden-gate-27",false);return true;');
    assert.equal(await execute('return window.SafariGoldenGate.read("controls-27");'),'windows','Keep legacy Windows selection');
    await execute('Services.prefs.setBoolPref("safari-golden-gate.controls.golden-gate-27",true);window.SafariGoldenGate.open(window);return true;');
    for(let i=0;i<40;i++){
      if(await execute('return !!window.gBrowser.selectedBrowser.contentDocument?.getElementById("setting-controls-27");'))break;
      await sleep(100);
    }
    assert.deepEqual(await execute(`return [...window.gBrowser.selectedBrowser.contentDocument.getElementById('setting-controls-27').options].map(o=>[o.value,o.textContent]);`),[['macos','macOS'],['windows','Windows'],['jr-ligths','jr ligths']]);
    const select=async value=>{
      await execute(`const d=window.gBrowser.selectedBrowser.contentDocument,b=d.getElementById('setting-controls-27');b.value=${JSON.stringify(value)};b.dispatchEvent(new d.defaultView.Event('change',{bubbles:true}));return true;`);
      await sleep(150);
      assert.equal(await execute('return window.SafariGoldenGate.read("controls-27");'),value);
      assert.equal(await execute('return Services.prefs.getStringPref("safari-golden-gate.controls.style");'),value);
    };
    const snapshot=()=>execute(`
      const r=el=>{const b=el.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};};
      return [...document.querySelectorAll('#TabsToolbar .titlebar-button')].map(b=>{
        const i=b.querySelector('.toolbarbutton-icon'),s=getComputedStyle(i);
        return {className:b.className,target:r(b),icon:r(i),width:s.width,height:s.height,image:s.backgroundImage,
          color:s.backgroundColor,command:b.getAttribute('oncommand'),symbol:getComputedStyle(b).getPropertyValue('--gg-control-symbol')};
      }).filter(b=>b.target.width>0&&b.target.height>0);
    `);
    for(const scheme of [1,0])for(const maximized of [false,true]) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.${maximized?'maximize':'restore'}();return true;`);
      await sleep(150);
      await select('macos');const original=await snapshot();
      await select('jr-ligths');const jr=await snapshot();
      assert.equal(jr.length,3,'Three native controls remain visible');
      assert.deepEqual(jr.map(({target,icon,command})=>({target,icon,command})),original.map(({target,icon,command})=>({target,icon,command})),'jr ligths changes only colors, not native layout or commands');
      for(const b of jr){assert.equal(b.width,'14px');assert.equal(b.height,'14px');assert.equal(b.icon.width,14);assert.equal(b.icon.height,14);}
      const sorted=jr.toSorted((a,b)=>a.icon.x-b.icon.x);
      for(let i=1;i<sorted.length;i++)assert.ok(Math.abs(sorted[i].icon.x-sorted[i-1].icon.x-22)<.1,'14px icons with an 8px visual gap');
      assert.equal(jr.find(b=>b.className.includes('titlebar-close')).color,'rgb(255, 95, 87)');
      assert.equal(jr.find(b=>b.className.includes('titlebar-min')).color,'rgb(255, 204, 0)');
      assert.equal(jr.find(b=>/titlebar-max|titlebar-restore/.test(b.className)).color,'rgb(0, 207, 12)');
      const box=await execute(`const b=document.querySelector('#TabsToolbar .titlebar-buttonbox').getBoundingClientRect();return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)};`);
      await command('WebDriver:PerformActions',{actions:[{type:'pointer',id:'mouse',parameters:{pointerType:'mouse'},actions:[{type:'pointerMove',origin:'viewport',duration:0,...box}]}]});
      await execute(`InspectorUtils.addPseudoClassLock(document.querySelector('#TabsToolbar .titlebar-buttonbox'),':hover');return true;`);
      const hover=await snapshot();
      assert.deepEqual(hover.map(b=>[b.target,b.icon]),jr.map(b=>[b.target,b.icon]),'Hover must not shift or enlarge controls');
      assert.ok(hover.every(b=>b.image.includes('data:image/svg+xml')),'Original macOS hover symbols remain available');
      await execute(`InspectorUtils.removePseudoClassLock(document.querySelector('#TabsToolbar .titlebar-buttonbox'),':hover');return true;`);
      await select('windows');assert.equal(await execute('return document.documentElement.getAttribute("data-golden-gate-controls");'),'windows');
      console.log('PASS jr ligths:',scheme===1?'light':'dark',maximized?'maximized':'normal','three native 14px controls, 8px gaps, hover stability, original macOS and Windows choices.');
    }
    await select('jr-ligths');
    await execute('Services.prefs.setBoolPref("safari-golden-gate.controls.golden-gate-27",false);return true;');
    assert.equal(await execute('return window.SafariGoldenGate.read("controls-27");'),'jr-ligths','A new selection takes precedence over the legacy boolean');
    assert.equal(await execute('try{window.SafariGoldenGate.write("controls-27","invalid");return false;}catch{return window.SafariGoldenGate.read("controls-27")==="jr-ligths";}'),true,'Reject invalid style without changing the saved choice');
    // Switch the real native tab orientation in this disposable profile. The
    // navigation bar owns a different set of window controls in vertical mode.
    await execute('Services.prefs.setBoolPref("sidebar.verticalTabs",true);return true;');
    for(let i=0;i<60;i++) {
      if(await execute('return document.getElementById("tabbrowser-tabs").getAttribute("orient")==="vertical"&&document.getElementById("navigator-toolbox").hasAttribute("tabs-hidden");'))break;
      await sleep(100);
    }
    assert.equal(await execute('return document.getElementById("tabbrowser-tabs").getAttribute("orient");'),'vertical');
    const verticalControls=()=>execute(`const nav=document.getElementById('nav-bar').getBoundingClientRect();return {nav:{y:nav.y,height:nav.height},buttons:[...document.querySelectorAll('#navigator-toolbox .titlebar-button')].filter(b=>b.getBoundingClientRect().width>0&&b.closest('toolbar').getBoundingClientRect().height>5&&getComputedStyle(b).visibility==='visible').map(b=>{const r=b.getBoundingClientRect(),i=b.querySelector('.toolbarbutton-icon'),ir=i.getBoundingClientRect();return {toolbar:b.closest('toolbar')?.id,x:r.x,y:r.y,width:r.width,height:r.height,iconWidth:ir.width,iconHeight:ir.height,command:b.getAttribute('command'),color:getComputedStyle(i).backgroundColor};})};`);
    for(const layout of ['horizon','focus','cupertino'])for(const scheme of [1,0])for(const maximized of [false,true])for(const style of ['macos','jr-ligths','windows']) {
      await execute(`window.SafariGoldenGate.write('interface-layout','${layout}');window.SafariGoldenGate.write('controls-27','${style}');Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.${maximized?'maximize':'restore'}();return true;`);
      await sleep(100);
      const state=await verticalControls();
      assert.equal(state.buttons.length,3,'Exactly three native controls in vertical mode: '+JSON.stringify({layout,scheme,maximized,style,state}));
      assert.ok(state.buttons.every(b=>b.toolbar==='nav-bar'),'Controls belong to the native navigation toolbar');
      assert.deepEqual(state.buttons.map(b=>b.command).sort(),['cmd_closeWindow','cmd_minimizeWindow',maximized?'cmd_restoreWindow':'cmd_maximizeWindow'].sort(),'Original native window commands are preserved');
      for(const b of state.buttons) {
        assert.equal(b.width,style==='windows'?46:22);
        assert.ok(Math.abs(b.y+b.height/2-(state.nav.y+state.nav.height/2))<1,'Signals stay vertically centered');
        if(style!=='windows'){assert.equal(b.iconWidth,14);assert.equal(b.iconHeight,14);}
      }
      if(style!=='windows') {
        const sorted=state.buttons.toSorted((a,b)=>a.x-b.x);
        assert.ok(sorted.slice(1).every((b,i)=>Math.abs(b.x-sorted[i].x-22)<.1),'Vertical macOS signals retain the 8px visual gap');
      }
      assert.equal(await execute(`return [...document.querySelectorAll('#nav-bar .titlebar-button')].filter(b=>b.getBoundingClientRect().width>0).every(b=>{const r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('.titlebar-button')===b;});`),true,'Every visible signal has a reachable native hit target');
      console.log('PASS vertical signals:',layout,scheme,maximized,style);
    }
    await execute('Services.prefs.setBoolPref("sidebar.verticalTabs",false);window.SafariGoldenGate.write("interface-layout","horizon");window.SafariGoldenGate.write("controls-27","macos");return true;');
    await sleep(200);
    assert.equal((await snapshot()).length,3,'Returning to horizontal tabs restores the original native signals');
  } else if (process.argv.includes('--menu-glass-only')) {
    assert.equal(await execute('return window.SafariGoldenGate.read("liquid-glass-menus");'),true,'Preserve the previous appearance by default');
    fixtureServer=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Disposable menu glass QA</title>');});
    await new Promise(resolve=>fixtureServer.listen(0,'127.0.0.1',resolve));
    await command('Marionette:SetContext',{value:'content'});
    await command('WebDriver:Navigate',{url:'http://127.0.0.1:'+fixtureServer.address().port+'/'});
    await command('Marionette:SetContext',{value:'chrome'});
    await command('WebDriver:ExecuteAsyncScript',{script:'const done=arguments[arguments.length-1];window.StarUI._autoCloseTimeout=60000;window.PlacesCommandHook.bookmarkPage().then(()=>done(true),e=>done({error:String(e)}));',args:[],newSandbox:true});
    await sleep(100);
    await execute('document.getElementById("editBookmarkPanelRemoveButton").click();return true;');
    await execute(`
      window.FullPageTranslationsPanel.elements.panel;window.SelectTranslationsPanel.elements.panel;window.DownloadsPanel.initialize();
      for(const id of ['editBookmarkPanelTemplate','template-identity-popup','template-permission-popup','template-protections-popup','unified-extensions-panel-template']) {
        const t=document.getElementById(id);if(t)t.replaceWith(t.content);
      }
      window.__ggMenuPanels=['editBookmarkPanel','full-page-translations-panel','select-translations-panel','downloadsPanel',
        'unified-extensions-panel','identity-popup','permission-popup','protections-popup'];
      for(const id of window.__ggMenuPanels){const p=document.getElementById(id);p.hidden=false;p.openPopupAtScreen(120,160,false);p.hidePopup();}
      window.PanelUI.show();return true;
    `);
    await sleep(600);
    await execute('window.PanelUI.hide();window.SafariGoldenGate.open(window);return true;');
    for(let i=0;i<40;i++){
      if(await execute('return !!window.gBrowser.selectedBrowser.contentDocument?.getElementById("setting-liquid-glass-menus");'))break;
      await sleep(100);
    }
    const ui=await execute(`const d=window.gBrowser.selectedBrowser.contentDocument,b=d.getElementById('setting-liquid-glass-menus');
      d.getElementById('nav-context').click();return {checked:b.checked,disabled:b.disabled,role:b.getAttribute('role'),
        label:d.getElementById(b.getAttribute('aria-labelledby')).textContent,
        previous:b.closest('.setting-row').previousElementSibling.querySelector('input')?.id};`);
    assert.equal(ui.checked,true);assert.equal(ui.disabled,false);assert.equal(ui.role,'switch');
    assert.equal(ui.previous,'setting-liquid-glass-context-menu','New switch is immediately below right-click glass');
    assert.match(ui.label,/menus e pop-ups/);
    const clickMenuSwitch=()=>execute(`const d=window.gBrowser.selectedBrowser.contentDocument;d.getElementById('setting-liquid-glass-menus').click();return window.SafariGoldenGate.read('liquid-glass-menus');`);
    assert.equal(await clickMenuSwitch(),false,'The real settings checkbox saves its preference');
    assert.equal(await execute('return Services.prefs.getBoolPref("safari-golden-gate.appearance.liquid-glass.menus");'),false);
    assert.equal(await clickMenuSwitch(),true);
    for(const scheme of [1,0])for(const menus of [false,true])for(const context of [false,true]) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('liquid-glass-menus',${menus});window.SafariGoldenGate.write('liquid-glass-context-menu',${context});return true;`);
      await sleep(80);
      const paint=await execute(`
        const root=document.documentElement;
        const readSurface=p=>{const slot=p.shadowRoot?.querySelector('[part~="content"]');if(!slot)return {id:p.id,missing:true,shadow:p.shadowRoot?.innerHTML.slice(0,400)};const s=getComputedStyle(slot);return {id:p.id,background:s.backgroundColor,filter:s.backdropFilter};};
        const panels=window.__ggMenuPanels.map(id=>readSurface(document.getElementById(id)));
        const app=readSurface(document.getElementById('appMenu-popup'));
        const history=document.getElementById('backForwardMenu'),tab=document.getElementById('tabContextMenu');
        const menu=p=>{const c=getComputedStyle(p);return {background:c.getPropertyValue('--gg-context-surface').trim(),filter:c.getPropertyValue('--gg-context-filter').trim(),kind:p.getAttribute('data-gg-menu-surface')};};
        return {panels,app,history:menu(history),tab:menu(tab),context:getComputedStyle(root).getPropertyValue('--gg-context-filter').trim(),
          menus:root.hasAttribute('data-golden-gate-glass-menus'),url:root.hasAttribute('data-golden-gate-glass-url'),
          fields:getComputedStyle(document.getElementById('editBMPanel_namePicker')).backdropFilter};
      `);
      const surface=scheme===1?(menus?'rgba(255, 255, 255, 0.88)':'rgb(255, 255, 255)'):(menus?'rgba(40, 40, 40, 0.92)':'rgb(40, 40, 40)');
      assert.equal(paint.menus,menus);assert.equal(paint.url,true,'Toolbar glass is independent');
      for(const panel of [...paint.panels,paint.app]){assert.ok(!panel.missing,JSON.stringify(panel));assert.equal(panel.background,surface,panel.id+' obeys menu glass');}
      assert.equal(paint.app.filter,menus?'blur(12px) saturate(1.5)':'none');
      assert.equal(paint.fields==='none',!menus,'Dialog input glass follows menu glass');
      assert.equal(paint.context,context?'blur(12px) saturate(1.5)':'none','Page right-click glass is independent');
      assert.equal(paint.tab.filter,context?'blur(12px) saturate(1.5)':'none','Tab right-click glass is independent');
      assert.equal(paint.history.kind,'true');assert.equal(paint.history.filter,menus?'blur(12px) saturate(1.5)':'none','History dropdown uses menu glass');
      console.log('PASS menu glass:',scheme===1?'light':'dark','menus='+menus,'right-click='+context,'9 native panels, inputs and separate context/dropdown settings.');
    }
    await execute('window.SafariGoldenGate.write("context-macos",false);return true;');
    assert.equal(await execute('return window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-liquid-glass-menus").disabled;'),false,'Traditional right-click does not disable menu glass');
    await execute('window.SafariGoldenGate.write("liquid-glass-menus",false);window.SafariGoldenGate.write("liquid-glass",false);return true;');
    assert.equal(await execute('return window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-liquid-glass-menus").disabled;'),true,'Master glass disables subordinate switch');
    assert.equal(await execute('return document.documentElement.hasAttribute("data-golden-gate-glass-menus");'),false);
    await execute('window.SafariGoldenGate.write("liquid-glass",true);return true;');
    assert.equal(await execute('return window.SafariGoldenGate.read("liquid-glass-menus");'),false,'Master switch preserves saved customization');
    assert.equal(await execute('return document.documentElement.hasAttribute("data-golden-gate-glass-menus");'),false);
    await execute('window.SafariGoldenGate.write("context-macos",true);window.SafariGoldenGate.write("liquid-glass-menus",true);return true;');
    console.log('PASS live accessible settings, saved preference, independent right-click and master switch behavior.');
  } else if (process.argv.includes('--buttons-only')) {
    // Instantiate real Firefox UI templates, without running their actions.
    // The extra test buttons below have only a local counter handler.
    await execute(`
      window.FullPageTranslationsPanel.elements.panel;
      window.SelectTranslationsPanel.elements.panel;
      window.DownloadsPanel.initialize();
      window.PanelMultiView.getViewNode(document,'appMenu-mainView');
      for(const id of ['editBookmarkPanelTemplate','template-identity-popup','template-permission-popup','template-protections-popup','unified-extensions-panel-template','PictureInPicturePanelTemplate']) {
        const t=document.getElementById(id);if(t)t.replaceWith(t.content);
      }
      const panel=document.createXULElement('vbox');panel.id='gg-button-qa';
      const row=document.createElementNS('http://www.w3.org/1999/xhtml','div');
      row.style.cssText='display:flex;gap:8px;padding:16px;align-items:center';
      for(const type of ['default','primary','destructive','split']) {
        const b=document.createElementNS('http://www.w3.org/1999/xhtml','moz-button');
        b.id='gg-button-'+type;b.type=type;b.label={default:'Cancelar',primary:'Salvar',destructive:'Remover',split:'Opções'}[type];
        b.addEventListener('click',()=>{window.__ggButtonClicks=(window.__ggButtonClicks||0)+1;});
        row.append(b);
      }
      panel.append(row);document.getElementById('navigator-toolbox').append(panel);return true;
    `);
    await sleep(150);
    for(const scheme of [1,0]) for(const glass of [true,false]) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('liquid-glass',${glass});return true;`);
      await sleep(150);
      const inventory=await execute(`
        const nodes=[...document.querySelectorAll('moz-button'),...(window.PanelMultiView.getViewNode(document,'appMenu-mainView')?.querySelectorAll('moz-button')||[])];
        return [...new Set(nodes)].filter(b=>b.isConnected&&b.shadowRoot&&getComputedStyle(b).display&&!String(b.type||'default').split(' ').some(t=>['ghost','icon','toolbar','menu','muted'].includes(t))).map(b=>{
          const p=b.shadowRoot?.querySelector('[part~="button"]'),s=getComputedStyle(b),v=p&&getComputedStyle(p);
          return {id:b.id||b.className,type:b.type,disabled:b.disabled||b.parentDisabled,host:s.backgroundColor,border:s.borderWidth,padding:s.padding,
            background:v?.backgroundColor,color:v?.color,radius:v?.borderRadius,fill:s.getPropertyValue('--gg-button-fill').trim()};
        });
      `);
      assert.ok(inventory.length>=30,'Audit real migrated native actions, not only a fixture');
      for(const button of inventory) {
        assert.equal(button.host,'rgba(0, 0, 0, 0)',button.id+' host must not paint a second button');
        assert.equal(button.border,'0px',button.id+' has no outer border');
        assert.equal(button.padding,'0px',button.id+' has no duplicated padding');
        assert.ok(button.background,button.id+' has a native painted part');
        if(button.type!=='split')assert.equal(button.radius,'999px',button.id+' keeps capsule corners');
        if(button.type==='primary'&&!button.disabled)assert.equal(button.background,'rgb(0, 122, 255)',button.id+' primary accent');
      }
      const probe=async(type,state='normal')=>{
        if(state==='hover'){
          const point=await execute(`const r=document.getElementById('gg-button-${type}').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};`);
          await command('WebDriver:PerformActions',{actions:[{type:'pointer',id:'mouse',parameters:{pointerType:'mouse'},actions:[{type:'pointerMove',duration:0,origin:'viewport',...point}]}]});
        }
        return execute(`
        return (async()=>{
        const b=document.getElementById('gg-button-${type}'),part=b.shadowRoot.querySelector('[part~="button"]'),inner=b.buttonEl;
        for(const pseudo of [':hover',':active',':focus-visible'])for(const node of [b,inner])InspectorUtils.removePseudoClassLock(node,pseudo);
        b.disabled=${state==='disabled'};
        if(${JSON.stringify(state)}==='hover')for(const node of [b,inner])InspectorUtils.addPseudoClassLock(node,':hover');
        if(${JSON.stringify(state)}==='active')for(const node of [b,inner]){InspectorUtils.addPseudoClassLock(node,':hover');InspectorUtils.addPseudoClassLock(node,':active');}
        if(${JSON.stringify(state)}==='focus')InspectorUtils.addPseudoClassLock(inner,':focus-visible');
        await b.updateComplete;await new Promise(resolve=>window.setTimeout(resolve,180));
        const c=getComputedStyle(part),s=getComputedStyle(inner),r=b.getBoundingClientRect(),p=part.getBoundingClientRect();
        const chevron=b.shadowRoot.querySelector('[part~="chevron-button"]');
        return {background:c.backgroundColor,color:c.color,radius:c.borderRadius,height:r.height,partHeight:p.height,
          innerBackground:s.backgroundColor,innerBorder:s.borderWidth,focus:c.outlineWidth,opacity:getComputedStyle(b).opacity,
          hovered:b.matches(':hover'),innerHovered:inner.matches(':hover'),fill:getComputedStyle(b).getPropertyValue('--gg-button-fill'),
          chevron:chevron?getComputedStyle(chevron).borderRadius:null};
        })();
      `);};
      for(const type of ['default','primary','destructive','split']) {
        const normal=await probe(type),hover=await probe(type,'hover'),active=await probe(type,'active'),disabled=await probe(type,'disabled');
        assert.equal(normal.height,32);assert.equal(normal.partHeight,32);
        assert.equal(normal.innerBackground,'rgba(0, 0, 0, 0)','Native inner button is transparent');
        assert.equal(normal.innerBorder,'0px');
        assert.notEqual(normal.background,hover.background,type+' hover feedback');
        assert.notEqual(hover.background,active.background,type+' pressed feedback');
        assert.equal(disabled.background,scheme===1?'rgb(226, 226, 226)':'rgb(41, 41, 43)');
        assert.equal(disabled.opacity,'0.45');
        assert.equal((await probe(type,'focus')).focus,'2px','Keyboard focus remains visible');
        await probe(type);
        const clicks=await execute(`const b=document.getElementById('gg-button-${type}');window.__ggButtonClicks=0;b.click();b.disabled=true;b.click();b.disabled=false;return window.__ggButtonClicks;`);
        assert.equal(clicks,1,'Native enabled click and disabled protection are preserved');
      }
      if(process.argv.includes('--keep-qa')) {
        const png=await execute(`const r=document.getElementById('gg-button-qa').getBoundingClientRect(),c=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');c.width=470;c.height=Math.ceil(r.height);c.getContext('2d').drawWindow(window,r.x,r.y,c.width,c.height,'white');return c.toDataURL('image/png').split(',')[1];`);
        fs.writeFileSync(path.join(qa,'buttons-'+scheme+'-'+glass+'.png'),Buffer.from(png,'base64'));
      }
      console.log('PASS buttons:',scheme===1?'light':'dark','glass='+glass,inventory.length,'native actions; single surface, geometry, hover, pressed, focus and disabled commands.');
    }
    await execute('document.getElementById("gg-button-qa").remove();return true;');
  } else if (process.argv.includes('--close-dialog-only')) {
    // Use the native prompt service with Firefox's translated close labels,
    // but never call the actual browser/window closing commands.
    const warningPrefs = () => execute(`return ['browser.tabs.warnOnClose','browser.warnOnQuitShortcut'].map(p=>[p,Services.prefs.getBoolPref(p),Services.prefs.prefHasUserValue(p)]);`);
    const beforeWarnings = await warningPrefs();
    const fixtures = [
      {scheme:1,glass:true,action:'cancel'}, {scheme:0,glass:true,action:'cancel'},
      {scheme:1,glass:false,action:'accept'}, {scheme:0,glass:false,action:'accept'},
      {scheme:0,glass:true,action:'extra1'}, {scheme:1,glass:true,action:'cancel',other:true},
    ];
    for (const fixture of fixtures) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${fixture.scheme}); Services.prefs.setBoolPref('safari-golden-gate.appearance.liquid-glass',${fixture.glass});return true;`);
      await command('WebDriver:ExecuteAsyncScript', {script:`
        const fixture=${JSON.stringify(fixture)},done=arguments[arguments.length-1];
        let paint;window.__ggDialogProbe=null;
        const observer={observe(w){
          Services.obs.removeObserver(observer,'common-dialog-loaded');
          window.setTimeout(()=>{
            const d=w.document,root=d.documentElement,dlg=d.getElementById('commonDialog');
            try {
              const box=w.frameElement.closest('.dialogBox'),s=window.getComputedStyle(box),check=d.querySelector('.checkbox-check');
              const rect=box.getBoundingClientRect();
              paint={marked:root.hasAttribute('data-golden-gate-close-dialog'),dark:root.hasAttribute('data-golden-gate-color-scheme'),
                root:w.getComputedStyle(root).backgroundColor,dialog:w.getComputedStyle(dlg).backgroundColor,
                box:{background:s.backgroundColor,border:s.borderTopWidth,radius:s.borderRadius,width:rect.width},
                checkbox:{background:w.getComputedStyle(check).backgroundColor,image:w.getComputedStyle(check).backgroundImage,radius:w.getComputedStyle(check).borderRadius},
                buttons:['accept','cancel','extra1'].map(id=>{const b=dlg.getButton(id),s=w.getComputedStyle(b);return {id,hidden:b.hidden,background:s.backgroundColor,color:s.color,radius:s.borderRadius,height:b.getBoundingClientRect().height,shadow:s.boxShadow,filter:s.filter};})};
              if(!fixture.other && fixture.glass && fixture.action==='cancel'){
                const canvas=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');
                canvas.width=Math.ceil(rect.width+24);canvas.height=Math.ceil(rect.height+24);
                canvas.getContext('2d').drawWindow(window,rect.x-12,rect.y-12,canvas.width,canvas.height,'white');
                paint.png=canvas.toDataURL('image/png').split(',')[1];
              }
              if(fixture.action==='accept') {d.getElementById('checkbox').click();dlg.acceptDialog();}
              else if(fixture.action==='extra1') dlg.getButton('extra1').click();
              else dlg.cancelDialog();
            }catch(e){paint={error:String(e)};dlg.cancelDialog();}
          },250);
        }};
        Services.obs.addObserver(observer,'common-dialog-loaded');
        const ps=Services.prompt;
        const closeLabel=window.gBrowser.tabLocalization.formatMessagesSync(['tabbrowser-confirm-close-windows-button'])[0].value;
        let flags=ps.BUTTON_POS_0*ps.BUTTON_TITLE_IS_STRING+ps.BUTTON_POS_1*ps.BUTTON_TITLE_CANCEL;
        if(fixture.action==='extra1') flags+=ps.BUTTON_POS_2*ps.BUTTON_TITLE_IS_STRING;
        ps.asyncConfirmEx(window.browsingContext,Components.interfaces.nsIPrompt.MODAL_TYPE_INTERNAL_WINDOW,
          'Close windows?',fixture.other?'Unrelated confirmation':null,flags,closeLabel,null,'Close current tab','Ask before closing',{value:true})
          .then(result=>{window.__ggDialogProbe={paint,button:result.get('buttonNumClicked'),checked:result.get('checked')};done(window.__ggDialogProbe);},
            e=>{window.__ggDialogProbe={error:String(e)};done(window.__ggDialogProbe);});
      `,args:[],newSandbox:true});
      // Marionette yields early when a native modal opens; do not send another
      // command until the fixture has closed it through its native buttons.
      await sleep(650);
      const result=await execute('return window.__ggDialogProbe;');
      assert.ok(result?.paint && !result.paint.error, JSON.stringify(result));
      assert.equal(result.button, fixture.action==='accept'?0:fixture.action==='extra1'?2:1);
      assert.equal(result.checked,fixture.action!=='accept');
      const paint=result.paint;
      assert.equal(paint.marked,!fixture.other,'Only closing confirmations receive the theme');
      if(!fixture.other){
        assert.equal(paint.dark,fixture.scheme===0);
        assert.equal(paint.root,'rgba(0, 0, 0, 0)','No second rectangular surface');
        assert.equal(paint.dialog,'rgba(0, 0, 0, 0)');
        assert.equal(paint.box.radius,'24px','Preserve native dialog corners');
        assert.equal(paint.box.width,348,'Preserve native dialog width');
        assert.equal(paint.checkbox.background,'rgb(0, 122, 255)');
        assert.ok(paint.checkbox.image.includes('macos-checkmark-white.svg'));
        for(const button of paint.buttons.filter(b=>!b.hidden)){
          assert.equal(button.radius,'999px');assert.equal(button.height,32);
          assert.equal(button.shadow,'none');assert.equal(button.filter,'none');
        }
        assert.equal(paint.buttons[0].background,'rgb(0, 122, 255)');
        assert.equal(paint.buttons[0].color,'rgb(255, 255, 255)');
        assert.equal(paint.box.background,fixture.scheme===1?(fixture.glass?'rgba(255, 255, 255, 0.88)':'rgb(255, 255, 255)'):(fixture.glass?'rgba(40, 40, 40, 0.92)':'rgb(40, 40, 40)'));
      }
      if(paint.png){fs.writeFileSync(path.join(qa,'close-dialog-'+fixture.scheme+'.png'),Buffer.from(paint.png,'base64'));delete paint.png;}
      console.log('PASS close confirmation:',JSON.stringify(fixture));
    }
    assert.deepEqual(await warningPrefs(),beforeWarnings,'Never alter native warning preferences');
  } else if (process.argv.includes('--native-panels-only')) {
    // Real chrome documents/widgets, UI-only fixtures. No credentials, files,
    // devices, permissions, extension installs or network services are used.
    await execute(`
      for(const id of ['template-identity-popup','template-permission-popup','template-protections-popup','unified-extensions-panel-template','PictureInPicturePanelTemplate']) {
        const t=document.getElementById(id);if(t)t.replaceWith(t.content);
      }
      window.DownloadsPanel.initialize();
      window.__ggNativePanels=['downloadsPanel','unified-extensions-panel','identity-popup','permission-popup','protections-popup','PopupAutoComplete','PictureInPicturePanel'];
      const group=document.querySelector('.tab-group-editor-panel');group.id='gg-native-group-editor';window.__ggNativePanels.push(group.id);
      // Use a native popupnotification with no actions bound to browser data.
      const note=document.createXULElement('popupnotification');note.id='gg-native-permission-fixture';note.setAttribute('label','Permission prompt UI fixture');
      note.setAttribute('buttonlabel','Allow');note.setAttribute('secondarybuttonlabel','Not now');note.setAttribute('checkboxlabel','Remember');
      document.getElementById('notification-popup').append(note);window.__ggNativePanels.push('notification-popup');
      const camera=document.getElementById('webRTC-shareDevices-notification');document.getElementById('notification-popup').append(camera);camera.hidden=false;
      // Native download action and extension template, without a real file,
      // installed add-on or account. These test the nested paint/geometry.
      const download=document.createXULElement('richlistitem');download.className='download-state';download.id='gg-download-fixture';
      const action=document.createXULElement('button');action.className='downloadButton downloadIconShow';action.id='gg-download-folder';
      download.append(action);document.getElementById('downloadsPanel-mainView').append(download);
      const extension=document.createXULElement('vbox');extension.className='unified-extensions-item';extension.id='gg-extension-fixture';
      extension.append(document.getElementById('unified-extensions-item-template').content.cloneNode(true));
      document.querySelector('#unified-extensions-panel .unified-extensions-list').append(extension);
      for(const id of window.__ggNativePanels){const p=document.getElementById(id);if(p){p.hidden=false;p.openPopupAtScreen(120,160,false);p.hidePopup();}}
      return true;
    `);
    const menuIds=['downloadsContextMenu','unified-extensions-context-menu','open-tab-group-context-menu','saved-tab-group-context-menu',
      'sidebar-history-menu','sidebar-history-context-menu','sidebar-bookmarks-context-menu','sidebar-opentabs-menu',
      'sidebar-opentabs-context-menu','sidebar-synced-tabs-context-menu','split-view-menu','pictureInPictureToggleContextMenu','menu_FilePopup','menu_EditPopup','menu_viewPopup','menu_ToolsPopup'];
    for(const scheme of [1,0]) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('context-macos',true);window.SafariGoldenGate.write('liquid-glass',true);return true;`);await sleep(200);
      const panels=await execute(`return window.__ggNativePanels.map(id=>{
        const p=document.getElementById(id);if(!p)return {id,missing:true};const s=getComputedStyle(p),slot=p.shadowRoot?.querySelector('[part~="content"]'),c=slot&&getComputedStyle(slot);
        return {id,background:s.backgroundColor,hostBorder:s.borderWidth,surface:c?.backgroundColor,radius:c?.borderRadius,nativeRadius:s.getPropertyValue('--panel-border-radius').trim(),shadow:c?.boxShadow,filter:c?.backdropFilter};
      });`);
      for(const p of panels) {
        assert.ok(!p.missing,p.id+' exists');
        assert.equal(p.background,'rgba(0, 0, 0, 0)',p.id+' has no rectangular outer fill');assert.equal(p.hostBorder,'0px',p.id+' has no extra border');
        assert.equal(p.surface,scheme===1?'rgba(255, 255, 255, 0.88)':'rgba(40, 40, 40, 0.92)',p.id+' follows dialog palette');
        assert.equal(p.radius,p.nativeRadius,p.id+' preserves native corner radius');assert.equal(p.shadow,'none');assert.equal(p.filter,'none');
      }
      const menus=await execute(`return ${JSON.stringify(menuIds)}.map(id=>{const p=document.getElementById(id);if(!p)return {id,missing:true};
        // Opening events also cover lazily built native submenu nodes.
        p.dispatchEvent(new Event('popupshowing',{bubbles:true}));
        const s=getComputedStyle(p),row=p.querySelector('menuitem,menu'),r=row&&getComputedStyle(row);
        return {id,marker:p.getAttribute('data-gg-context-surface'),radius:s.borderRadius,background:s.backgroundColor,rowRadius:r?.borderRadius,rowHeight:r?.minHeight};});`);
      for(const m of menus) {assert.ok(!m.missing,m.id+' exists');assert.equal(m.marker,'macos',m.id+' is themed');assert.equal(m.radius,'20px',m.id);assert.equal(m.background,'rgba(0, 0, 0, 0)',m.id);if(m.rowRadius){assert.equal(m.rowRadius,'14px',m.id);assert.equal(m.rowHeight,'32px',m.id);}}
      // Actual popup widgets must still open and preserve their layout.
      for(const id of ['downloadsPanel','unified-extensions-panel','permission-popup','gg-native-group-editor']) {
        await command('WebDriver:ExecuteAsyncScript',{script:`const done=arguments[arguments.length-1];const p=document.getElementById('${id}');p.hidden=false;if(p.querySelector('panelmultiview'))window.PanelMultiView.openPopup(p,document.getElementById('PanelUI-menu-button'),{position:'bottomright topright'}).then(()=>done(true),e=>done({error:String(e)}));else{p.openPopupAtScreen(120,160,false);done(true);}`,args:[],newSandbox:true});
        for(let attempt=0;attempt<30;attempt++){if(await execute(`return document.getElementById('${id}').state==='open';`))break;await sleep(50);}
        const box=await execute(`const p=document.getElementById('${id}'),r=p.getBoundingClientRect();return {state:p.state,width:r.width,height:r.height};`);
        assert.equal(box.state,'open',id+' opens');assert.ok(box.width>100&&box.height>20,id+' remains visible');
        if(id==='downloadsPanel') {
          const folder=await execute(`const b=document.getElementById('gg-download-folder'),img=b.querySelector('.button-icon')||b.shadowRoot?.querySelector('.button-icon, image');if(!img)return {markup:b.outerHTML,shadow:b.shadowRoot?.innerHTML};const r=b.getBoundingClientRect(),i=img.getBoundingClientRect(),s=getComputedStyle(b);return {width:r.width,height:r.height,padding:s.padding,dx:(r.x+r.width/2)-(i.x+i.width/2),dy:(r.y+r.height/2)-(i.y+i.height/2),iconWidth:i.width,iconHeight:i.height};`);
          console.log('Download folder alignment:',JSON.stringify(folder));assert.ok(Math.abs(folder.width-32)<.1&&Math.abs(folder.height-32)<.1,'Download target remains 32px within native subpixel rounding');assert.equal(folder.padding,'0px');assert.ok(Math.abs(folder.dx)<.5&&Math.abs(folder.dy)<.5,'Folder glyph is centered on both axes');assert.ok(Math.abs(folder.iconWidth-16)<.1&&Math.abs(folder.iconHeight-16)<.1,'Folder glyph remains 16px within native subpixel rounding');
        }
        if(id==='unified-extensions-panel') {
          const hover=await execute(`const b=document.querySelector('#gg-extension-fixture .unified-extensions-item-menu-button');InspectorUtils.addPseudoClassLock(b,':hover');const img=b.querySelector('.toolbarbutton-icon')||b.shadowRoot?.querySelector('.toolbarbutton-icon'),s=getComputedStyle(b),c=getComputedStyle(img),r=b.getBoundingClientRect(),i=img.getBoundingClientRect();const result={outer:s.backgroundColor,inner:c.backgroundColor,border:c.borderWidth,shadow:c.boxShadow,dx:(r.x+r.width/2)-(i.x+i.width/2),dy:(r.y+r.height/2)-(i.y+i.height/2)};InspectorUtils.removePseudoClassLock(b,':hover');return result;`);
          assert.notEqual(hover.outer,'rgba(0, 0, 0, 0)','Menu button keeps one hover');assert.equal(hover.inner,'rgba(0, 0, 0, 0)','No second icon hover');assert.equal(hover.border,'0px');assert.equal(hover.shadow,'none');assert.ok(Math.abs(hover.dx)<.5&&Math.abs(hover.dy)<.5,'Extension menu glyph remains centered');
        }
        await execute(`document.getElementById('${id}').hidePopup();return true;`);await sleep(150);
      }
      const actions=await execute(`return [...document.querySelectorAll('.tab-group-editor-panel moz-button, #notification-popup moz-button')].map(el=>{
        const part=el.shadowRoot?.querySelector('[part~="button"]');if(!part)return null;const s=getComputedStyle(part);
        return {id:el.id||el.className,primary:el.type==='primary'||el.classList.contains('popup-notification-primary-button'),radius:s.borderRadius,background:s.backgroundColor,color:s.color,filter:s.filter,frost:s.backdropFilter,shadow:s.boxShadow};}).filter(Boolean);`);
      assert.ok(actions.length>=4,'Native group and notification button parts exist');
      for(const b of actions) {assert.equal(b.radius,'999px',b.id);assert.equal(b.filter,'none',b.id);assert.equal(b.frost,'none',b.id);assert.equal(b.shadow,'none',b.id);if(b.primary){assert.equal(b.background,'rgb(0, 122, 255)',b.id);assert.equal(b.color,'rgb(255, 255, 255)',b.id);}}
      const camera=await execute(`const el=document.getElementById('webRTC-selectCamera-menulist'),s=getComputedStyle(el),box=el.shadowRoot.querySelector('[part~="label-box"]'),inner=getComputedStyle(box);return {radius:s.borderRadius,frost:s.backdropFilter,inner:inner.backgroundColor,border:inner.borderWidth,shadow:inner.boxShadow};`);
      assert.equal(camera.radius,'16px');assert.match(camera.frost,/blur\(3px\)/);assert.equal(camera.inner,'rgba(0, 0, 0, 0)');assert.equal(camera.border,'0px');assert.equal(camera.shadow,'none');
      await execute('window.SafariGoldenGate.write("menu-animation",false);window.PanelUI.show();return true;');await sleep(250);
      await execute(`const status=document.getElementById('appMenu-fxa-status2'),button=document.getElementById('appMenu-fxa-label2');status.classList.remove('toolbaritem-combined-buttons');document.getElementById('appMenu-fxa-text').hidden=true;button.classList.add('subviewbutton-nav');button.setAttribute('label','QA Account');return true;`);
      const account=await execute(`const root=document.documentElement,status=document.getElementById('appMenu-fxa-status2'),button=document.getElementById('appMenu-fxa-label2');root.setAttribute('fxastatus','signedin');status.setAttribute('fxastatus','signedin');button.hidden=false;InspectorUtils.addPseudoClassLock(status,':hover');InspectorUtils.addPseudoClassLock(button,':hover');const p=document.getElementById('appMenu-popup'),card=getComputedStyle(p.shadowRoot.querySelector('[part~=content]')),outer=getComputedStyle(status),inner=getComputedStyle(button);const result={radius:card.borderRadius,frost:card.backdropFilter,wrapper:outer.backgroundColor,wrapperShadow:outer.boxShadow,button:inner.backgroundColor,text:[...button.querySelectorAll('vbox,label')].map(el=>getComputedStyle(el).backgroundColor),rowRadius:getComputedStyle(document.getElementById('appMenu-settings-button')).borderRadius};InspectorUtils.removePseudoClassLock(status,':hover');InspectorUtils.removePseudoClassLock(button,':hover');return result;`);
      assert.equal(account.radius,'20px');assert.match(account.frost,/blur\(12px\)/);assert.equal(account.rowRadius,'14px');assert.equal(account.wrapper,'rgba(0, 0, 0, 0)','Signed-in wrapper never paints a second hover');assert.equal(account.wrapperShadow,'none');assert.notEqual(account.button,'rgba(0, 0, 0, 0)','Real account action keeps its hover');assert.ok(account.text.every(bg=>bg==='rgba(0, 0, 0, 0)'),'No extra card behind account labels');
      const menuLayout=await execute(`
        document.getElementById('appMenu-header-description').value='QA Account';
        const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,cx:r.x+r.width/2,cy:r.y+r.height/2};};
        const row=document.getElementById('appMenu-settings-button'),zoom=document.getElementById('appMenu-zoom-controls');
        return {reference:rect(row),text:rect(row.querySelector('.toolbarbutton-text')),account:rect(document.getElementById('appMenu-fxa-label2')),accountText:rect(document.getElementById('appMenu-header-description')),zoom:rect(zoom),zoomText:rect(zoom.querySelector(':scope > label')),actions:[...zoom.querySelectorAll(':scope > toolbarbutton')].map(el=>({id:el.id,button:rect(el),glyph:rect(el.querySelector(el.classList.contains('subviewbutton-iconic')?'.toolbarbutton-icon':'.toolbarbutton-text'))}))};
      `);
      for(const row of [menuLayout.account,menuLayout.zoom]){assert.ok(Math.abs(row.x-menuLayout.reference.x)<.5,'Account/zoom share the regular row left edge');assert.ok(Math.abs(row.width-menuLayout.reference.width)<.5,'Account/zoom share the regular row width');}
      assert.ok(Math.abs(menuLayout.accountText.x-menuLayout.text.x)<.5,'Account name follows the normal menu text inset');
      assert.ok(Math.abs(menuLayout.zoomText.x-menuLayout.text.x)<.5,'Zoom label follows the normal menu text inset');
      assert.ok(Math.abs(menuLayout.zoom.height-menuLayout.reference.height)<.5,'Zoom row matches the normal row height');
      for(const action of menuLayout.actions){assert.ok(Math.abs(action.button.cy-menuLayout.zoom.cy)<.5,action.id+' stays centered in its row');assert.ok(Math.abs(action.glyph.cx-action.button.cx)<.5&&Math.abs(action.glyph.cy-action.button.cy)<.5,action.id+' glyph/percentage stays centered');}
      console.log('PASS account/zoom alignment:',scheme===1?'light':'dark','shared text inset and row edges; all four controls centered.');
      await execute('document.getElementById("appMenu-popup").hidePopup();return true;');await sleep(100);
      await execute('window.SafariGoldenGate.write("liquid-glass",false);return true;');
      assert.equal(await execute('return getComputedStyle(document.getElementById("permission-popup").shadowRoot.querySelector("[part~=content]")).backgroundColor;'),scheme===1?'rgb(255, 255, 255)':'rgb(40, 40, 40)');
      await execute('window.SafariGoldenGate.write("context-macos",false);return true;');
      assert.equal(await execute('return document.querySelectorAll("[data-gg-context-surface=macos]").length;'),0,'Traditional mode clears optional menu styling');
      console.log('PASS native panels/menus:',scheme===1?'light':'dark',panels.length,'panels,',menus.length,'menus,',actions.length,'button parts; native popup opening and glass toggles.');
    }
    // Separate native Library document, using the same disposable profile.
    await execute('window.__ggLibrary=window.openDialog("chrome://browser/content/places/places.xhtml","","chrome,dialog=no,resizable");return true;');await sleep(650);
    for(const scheme of [1,0]) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('context-macos',true);return true;`);await sleep(120);
      for(const id of ['organizeButtonPopup','viewMenuPopup','maintenanceButtonPopup','placesContext','downloadsContextMenu']) {
        await execute(`const p=window.__ggLibrary.document.getElementById('${id}');p.openPopupAtScreen(200,200,true);return true;`);await sleep(100);
        await execute(`window.__ggLibrary.document.getElementById('${id}').hidePopup();return true;`);
      }
      const library=await execute(`const w=window.__ggLibrary;return ['organizeButtonPopup','viewMenuPopup','maintenanceButtonPopup','placesContext','downloadsContextMenu'].map(id=>{const el=w.document.getElementById(id),s=w.getComputedStyle(el),r=w.getComputedStyle(el.querySelector('menuitem,menu'));return {id,radius:s.borderRadius,bg:s.backgroundColor,rowRadius:r.borderRadius,color:s.color};});`);
      for(const m of library){assert.equal(m.radius,'20px',m.id);assert.equal(m.bg,'rgba(0, 0, 0, 0)',m.id);assert.equal(m.rowRadius,'14px',m.id);assert.equal(m.color,scheme===1?'rgba(0, 0, 0, 0.88)':'rgb(255, 255, 255)',m.id);}
      console.log('PASS Library:',scheme===1?'light':'dark',library.length,'native menus.');
    }
    await execute('window.__ggLibrary.close();return true;');
    // Load the native PiP chrome document only; do not open a personal video.
    await execute('window.__ggPip=window.openDialog("chrome://global/content/pictureinpicture/player.xhtml","","chrome,dialog=no,resizable");return true;');await sleep(500);
    for(const scheme of [1,0]) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('liquid-glass',true);return true;`);await sleep(100);
      const pip=await execute(`const w=window.__ggPip;return ['settings','playbackRateSettings'].map(id=>{const el=w.document.getElementById(id),s=w.getComputedStyle(el),inner=w.getComputedStyle(el.querySelector('fieldset'));return {id,radius:s.borderRadius,bg:s.backgroundColor,color:s.color,inner:inner.backgroundColor,innerBorder:inner.borderWidth};});`);
      for(const p of pip){assert.equal(p.radius,'20px',p.id);assert.equal(p.bg,scheme===1?'rgba(255, 255, 255, 0.88)':'rgba(40, 40, 40, 0.92)',p.id);assert.equal(p.inner,'rgba(0, 0, 0, 0)',p.id);assert.equal(p.innerBorder,'0px',p.id);}
      console.log('PASS PiP menus:',scheme===1?'light':'dark',pip.length,'native speed/subtitle panels.');
    }
    await execute('window.__ggPip.close();return true;');
  } else if (process.argv.includes('--translations-only')) {
    // Native templates and popup widgets, but deterministic UI fixtures only:
    // never download models, translate personal text or change the clipboard.
    await execute(`
      const full=window.FullPageTranslationsPanel.elements.panel;
      const selected=window.SelectTranslationsPanel.elements.panel;
      document.getElementById('translations-button').hidden=false;
      for(const panel of [full,selected]) for(const list of panel.querySelectorAll('menulist')) {
        const popup=list.querySelector('menupopup');popup.replaceChildren();
        for(const [value,label] of [['en','English'],['pt','Português']]) {const item=document.createXULElement('menuitem');item.setAttribute('value',value);item.setAttribute('label',label);popup.append(item);}
        list.removeAttribute('data-l10n-id');list.value=list.id.includes('-to')?'pt':'en';
      }
      document.getElementById('full-page-translations-panel-header').textContent='Translate this page';
      document.getElementById('select-translations-panel-text-area').value='Translated text for native UI testing.';
      return true;
    `);
    const translationPaint=id=>execute(`
      const p=document.getElementById(${JSON.stringify(id)}),slot=p.shadowRoot.querySelector('[part~="content"]'),s=getComputedStyle(slot),h=getComputedStyle(p);
      const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,cx:r.x+r.width/2,cy:r.y+r.height/2};};
      const visible=el=>{const r=el.getBoundingClientRect();return !el.hidden&&r.width>0&&r.height>0;};
      const controls={};for(const el of p.querySelectorAll('button,moz-button,menulist,textarea,.translations-panel-settings-gear-icon'))if(visible(el)){const part=el.shadowRoot?.querySelector('[part~="button"]'),c=getComputedStyle(part||el);controls[el.id||el.localName]={...rect(el),radius:c.borderRadius,background:c.backgroundColor,color:c.color,shadow:c.boxShadow,filter:c.backdropFilter,effect:c.filter,scale:c.scale};}
      const gear=p.querySelector('.translations-panel-settings-gear-icon'),glyph=gear.querySelector('image'),header=gear.closest('.panel-header');
      const nativeView=p.matches('.translations-panel-view')?p:p.querySelector('.translations-panel-view');
      return {state:p.state,radius:s.borderRadius,nativeRadius:h.getPropertyValue('--panel-border-radius').trim(),host:h.backgroundColor,hostBorder:h.borderWidth,shadow:s.boxShadow,border:s.borderWidth,background:s.backgroundColor,filter:s.backdropFilter,color:s.color,controls,gear:rect(gear),glyph:rect(glyph),header:rect(header),view:rect(nativeView),viewFont:parseFloat(getComputedStyle(nativeView).fontSize)};
    `);
    for(const scheme of [1,0]) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('liquid-glass',true);return true;`);
      for(const id of ['full-page-translations-panel','select-translations-panel']) {
        if(id==='full-page-translations-panel') {
          // about:blank hides the URL translation icon. Anchor this UI-only
          // fixture to the always-visible menu button, not a hidden widget.
          const opened=await command('WebDriver:ExecuteAsyncScript',{script:'const done=arguments[arguments.length-1];window.PanelMultiView.openPopup(window.FullPageTranslationsPanel.elements.panel,document.getElementById("PanelUI-menu-button"),{position:"bottomright topright"}).then(result=>done({result}),e=>done({error:String(e)}));',args:[],newSandbox:true});
          assert.equal(opened.value.result,true,'Native full-page translation fixture opens');
        }
        else await execute('window.SelectTranslationsPanel.elements.panel.openPopupAtScreen(120,160,false);return true;');
        await sleep(200);
        const paint=await translationPaint(id);
        console.log('Translation form:',scheme===1?'light':'dark',id,'native radius',paint.radius,'native width',paint.view.width);
        assert.equal(paint.state,'open');assert.equal(paint.radius,paint.nativeRadius);
        assert.equal(paint.host,'rgba(0, 0, 0, 0)');assert.equal(paint.hostBorder,'0px');
        assert.equal(paint.shadow,'none');assert.equal(paint.border,'1px');assert.equal(paint.filter,'none');
        assert.equal(paint.color,scheme===1?'rgba(0, 0, 0, 0.88)':'rgb(255, 255, 255)');
        assert.ok(Math.abs(paint.gear.cx-paint.glyph.cx)<.5,'Settings glyph is horizontally centered');
        assert.ok(Math.abs(paint.gear.cy-paint.glyph.cy)<.5,'Settings glyph is vertically centered');
        assert.ok(Math.abs(paint.view.width-31*paint.viewFont)<1,'Native 31em translation view width is unchanged');
        const prefix=id==='full-page-translations-panel'?'full-page-translations-panel':'select-translations-panel';
        for(const field of ['from','to']) {assert.equal(paint.controls[prefix+'-'+field].height,32);assert.equal(paint.controls[prefix+'-'+field].radius,'16px');assert.match(paint.controls[prefix+'-'+field].filter,/blur\(3px\)/);}
        for(const [key,control] of Object.entries(paint.controls)) if(!key.endsWith('-from')&&!key.endsWith('-to')&&!key.endsWith('-text-area')) {assert.equal(control.filter,'none');assert.equal(control.effect,'none');assert.equal(control.shadow,'none');}
        const primary=id==='full-page-translations-panel'?'full-page-translations-panel-translate':'select-translations-panel-done-button-primary';
        assert.equal(paint.controls[primary].background,'rgb(0, 122, 255)');assert.equal(paint.controls[primary].color,'rgb(255, 255, 255)');
        await execute('window.SafariGoldenGate.write("liquid-glass",false);return true;');
        const flat=await translationPaint(id);assert.equal(flat.background,scheme===1?'rgb(255, 255, 255)':'rgb(40, 40, 40)');assert.equal(flat.controls[prefix+'-from'].filter,'none');
        await execute('window.SafariGoldenGate.write("liquid-glass",true);return true;');
        const pickerId=prefix+'-from';
        await execute(`document.getElementById('${pickerId}').open=true;return true;`);await sleep(120);
        const list=await execute(`const p=document.getElementById('${pickerId}-menupopup');return {state:p.state,rows:[...p.children].map(el=>{const c=getComputedStyle(el);return {active:el.hasAttribute('_moz-menuactive'),image:c.backgroundImage,background:c.backgroundColor,radius:c.borderRadius};})};`);
        assert.equal(list.state,'open');for(const row of list.rows){assert.equal(row.image,'none');assert.equal(row.radius,'14px');if(!row.active)assert.equal(row.background,'rgba(0, 0, 0, 0)');}
        await execute(`document.getElementById('${pickerId}').open=false;return true;`);
        if(id==='select-translations-panel') {
          const footer=['select-translations-panel-copy-button','select-translations-panel-translate-full-page-button','select-translations-panel-done-button-primary'].map(key=>paint.controls[key]);
          assert.ok(footer.every(control=>Math.abs(control.cy-footer[0].cy)<.5),'Copy and both actions stay aligned');
          assert.equal(await execute('const area=document.getElementById("select-translations-panel-text-area");area.classList.add("translating");const image=getComputedStyle(area).backgroundImage;area.classList.remove("translating");return image.includes("loading.svg");'),true,'Native translating spinner is not overwritten');
        }
        await execute(`document.getElementById('${id}').hidePopup();return true;`);await sleep(150);
      }
      assert.equal(await execute('return getComputedStyle(document.getElementById("translations-button")).color;'),scheme===1?'rgba(0, 0, 0, 0.88)':'rgb(255, 255, 255)');
    }
    console.log('PASS: both native translation panels, light/dark, native geometry, crisp actions, settings glyphs, optional field glass and loading spinner. No translation engine or clipboard calls.');
  } else if (process.argv.includes("--bookmarks-only")) {
    fixtureServer=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><title>Golden Gate bookmark QA</title><body style="background:linear-gradient(120deg,#e0d4ff,#c0edff);height:100vh">Disposable bookmark form fixture</body>');});
    await new Promise(resolve=>fixtureServer.listen(0,'127.0.0.1',resolve));
    const bookmarkUrl='http://127.0.0.1:'+fixtureServer.address().port+'/bookmark';
    await command('Marionette:SetContext',{value:'content'});
    await command('WebDriver:Navigate',{url:bookmarkUrl});
    await command('Marionette:SetContext',{value:'chrome'});
    const openBookmark=async()=>{
      await command('WebDriver:ExecuteAsyncScript',{script:'const done=arguments[arguments.length-1];window.StarUI._autoCloseTimeout=60000;window.PlacesCommandHook.bookmarkPage().then(()=>done(true),e=>done({error:String(e)}));',args:[],newSandbox:true});
      for(let i=0;i<40;i++){if(await execute('return document.getElementById("editBookmarkPanel")?.state==="open";'))return;await sleep(50);}
      throw new Error('Native bookmark editor did not open');
    };
    const bookmarkPaint=()=>execute(`
      const p=document.getElementById('editBookmarkPanel'),s=getComputedStyle(p.shadowRoot.querySelector('[part~="content"]'));
      const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,cx:r.x+r.width/2,cy:r.y+r.height/2};};
      const fields={};for(const id of ['editBMPanel_namePicker','editBMPanel_folderMenuList','editBMPanel_foldersExpander','editBookmarkPanelDoneButton','editBookmarkPanelRemoveButton','editBookmarkPanel_showForNewBookmarks']){
        const el=document.getElementById(id),part=el.shadowRoot?.querySelector('[part~="button"]'),c=getComputedStyle(part||el),h=getComputedStyle(el);fields[id]={...rect(el),radius:c.borderRadius,background:c.backgroundColor,filter:c.backdropFilter,effect:c.filter,shadow:c.boxShadow,scale:c.scale,color:c.color,border:c.borderWidth,host:part?h.backgroundColor:null,hostBorder:part?h.borderWidth:null,html:el.outerHTML.slice(0,220)};
      }
      const checkbox=document.querySelector('#editBookmarkPanel_showForNewBookmarks .checkbox-check');
      const arrow=document.querySelector('#editBMPanel_foldersExpander .button-icon');
      return {state:p.state,rect:rect(p),nativeRadius:getComputedStyle(p).getPropertyValue('--panel-border-radius').trim(),background:s.backgroundColor,radius:s.borderRadius,shadow:s.boxShadow,border:s.borderWidth,filter:s.backdropFilter,host:getComputedStyle(p).backgroundColor,hostBorder:getComputedStyle(p).borderWidth,separator:getComputedStyle(document.getElementById('editBookmarkHeaderSeparator')).display,fields,arrow:arrow?{...rect(arrow),margin:getComputedStyle(arrow).margin,html:arrow.outerHTML}:null,checkbox:checkbox?{...rect(checkbox),radius:getComputedStyle(checkbox).borderRadius,background:getComputedStyle(checkbox).backgroundImage,html:checkbox.outerHTML}:document.getElementById('editBookmarkPanel_showForNewBookmarks').shadowRoot?.innerHTML};
    `);
    for(const scheme of [1,0]) {
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});window.SafariGoldenGate.write('liquid-glass',true);return true;`);
      await openBookmark();await sleep(150);
      const paint=await bookmarkPaint(),fields=paint.fields;
      if(process.argv.includes('--bookmark-baseline')||process.argv.includes('--bookmark-inspect')) {
        console.log('Bookmark geometry:',scheme,JSON.stringify(paint));
        console.log('Bookmark layers:',await execute(`const p=document.getElementById('editBookmarkPanel');return [...p.querySelectorAll('*'),...p.shadowRoot.querySelectorAll('*')].map(el=>{const s=getComputedStyle(el);return {tag:el.localName,id:el.id,cls:el.getAttribute('class'),background:s.backgroundColor,shadow:s.boxShadow,border:s.borderWidth,radius:s.borderRadius,padding:s.padding,filter:s.filter,backdrop:s.backdropFilter,minWidth:s.minWidth,width:s.width,font:s.fontSize,transform:s.transform};}).filter(el=>el.shadow!=='none'||el.border!=='0px'||['editBookmarkPanelContent','editBookmarkPanelBottomContent'].includes(el.id)||['panel-subview-body','panel-footer','box-inherit button-box','button-icon'].includes(el.cls));`));
        await execute('document.getElementById("editBookmarkPanelRemoveButton").click();return true;');await sleep(150);continue;
      }
      console.log('Bookmark form:',scheme,JSON.stringify({rect:paint.rect,radius:paint.radius,filter:paint.filter,input:fields.editBMPanel_namePicker.background,expanderCenter:fields.editBMPanel_foldersExpander.cy-fields.editBMPanel_folderMenuList.cy,arrowCenter:paint.arrow.cy-fields.editBMPanel_foldersExpander.cy,arrowX:paint.arrow.cx-fields.editBMPanel_foldersExpander.cx}));
      assert.equal(paint.state,'open');assert.equal(paint.radius,paint.nativeRadius,'Use Firefox native panel radius');
      assert.equal(paint.host,'rgba(0, 0, 0, 0)');assert.equal(paint.separator,'none');
      assert.equal(paint.filter,'none');assert.equal(paint.shadow,'none');
      assert.equal(paint.hostBorder,'0px');assert.equal(paint.border,'1px','Only the native content slot has a border');
      const panelCss=fs.readFileSync(path.join(project,'chrome/golden-gate-bookmark-dialog.css'),'utf8');
      const outerPanelRule=panelCss.slice(panelCss.indexOf('  #editBookmarkPanel:not'),panelCss.indexOf('\n  }',panelCss.indexOf('  #editBookmarkPanel:not')));
      assert.doesNotMatch(outerPanelRule,/(?:^|\n)\s*(?:min-|max-)?width\s*:/,'No theme-imposed popup width constraints');
      assert.ok(paint.rect.height<295,'Remove duplicated vertical padding');
      for(const id of ['editBMPanel_namePicker','editBMPanel_folderMenuList','editBMPanel_foldersExpander','editBookmarkPanelDoneButton','editBookmarkPanelRemoveButton']) {
        assert.equal(fields[id].height,32,id+' has the shared control height');
        assert.equal(fields[id].shadow,'none',id+' has no layered glow');
        if(fields[id].host!==null){assert.equal(fields[id].host,'rgba(0, 0, 0, 0)');assert.equal(fields[id].hostBorder,'0px');}
      }
      for(const id of ['editBMPanel_namePicker','editBMPanel_folderMenuList']) assert.match(fields[id].filter,/blur\(3px\)/,id+' retains optional field glass');
      for(const id of ['editBMPanel_foldersExpander','editBookmarkPanelDoneButton','editBookmarkPanelRemoveButton']) {assert.equal(fields[id].filter,'none');assert.equal(fields[id].effect,'none');assert.equal(fields[id].scale,'none');}
      assert.equal(fields.editBMPanel_namePicker.radius,'16px');
      assert.equal(fields.editBookmarkPanelDoneButton.background,'rgb(0, 122, 255)');
      assert.equal(fields.editBookmarkPanelRemoveButton.background,scheme===1?'rgb(244, 244, 244)':'rgb(58, 58, 60)','Cancel remains opaque and neutral');
      assert.equal(paint.checkbox.width,20);assert.equal(paint.checkbox.height,20);assert.equal(paint.checkbox.radius,'6px');
      assert.match(paint.checkbox.background,/macos-checkmark-white.svg/);
      assert.match(fs.readFileSync(path.join(project,'chrome/assets/icons/macos-checkmark-white.svg'),'utf8'),/stroke="#fff"/,'Checkbox tick is unconditionally white');
      assert.ok(Math.abs(fields.editBMPanel_folderMenuList.cy-fields.editBMPanel_foldersExpander.cy)<.5,'Folder arrow is vertically centered');
      assert.ok(Math.abs(paint.arrow.cy-fields.editBMPanel_foldersExpander.cy)<.5,'Actual arrow glyph is centered vertically inside the circle');
      assert.ok(Math.abs(paint.arrow.cx-fields.editBMPanel_foldersExpander.cx)<.5,'Actual arrow glyph is centered horizontally inside the circle');
      assert.ok(Math.abs(fields.editBookmarkPanelDoneButton.cy-fields.editBookmarkPanelRemoveButton.cy)<.5,'Footer buttons share one baseline');
      await execute('window.SafariGoldenGate.write("liquid-glass",false);return true;');
      const plain=await bookmarkPaint();
      assert.equal(plain.radius,paint.nativeRadius);assert.equal(plain.filter,'none');
      assert.equal(plain.background,scheme===1?'rgb(255, 255, 255)':'rgb(40, 40, 40)');
      assert.equal(plain.fields.editBMPanel_namePicker.filter,'none');
      assert.equal(plain.fields.editBookmarkPanelRemoveButton.filter,'none');
      await execute('window.SafariGoldenGate.write("liquid-glass",true);return true;');
      await execute('document.getElementById("editBMPanel_folderMenuList").open=true;return true;');await sleep(150);
      const folders=await execute(`const p=document.querySelector('#editBMPanel_folderMenuList menupopup'),s=getComputedStyle(p.shadowRoot.querySelector('[part~="content"]'));return {state:p.state,host:getComputedStyle(p).backgroundColor,radius:s.borderRadius,filter:s.backdropFilter,rows:[...p.children].filter(el=>el.localName==='menuitem'&&!el.hidden).map(el=>({label:el.getAttribute('label'),active:el.hasAttribute('_moz-menuactive'),background:getComputedStyle(el).backgroundColor,image:getComputedStyle(el).backgroundImage,radius:getComputedStyle(el).borderRadius}))};`);
      assert.equal(folders.state,'open');assert.equal(folders.filter,'none');
      assert.equal(folders.host,'rgba(0, 0, 0, 0)');
      for(const row of folders.rows) {assert.equal(row.radius,'14px');assert.equal(row.image,'none');if(!row.active)assert.equal(row.background,'rgba(0, 0, 0, 0)','No alternating silver fills');}
      await execute('document.getElementById("editBMPanel_folderMenuList").open=false;document.getElementById("editBMPanel_foldersExpander").click();return true;');await sleep(200);
      assert.equal(await execute('return document.getElementById("editBMPanel_folderTreeRow").hidden;'),false,'Folder tree still expands');
      assert.equal(await execute('return getComputedStyle(document.getElementById("editBMPanel_newFolderButton")).height;'),'32px');
      const expanded=await bookmarkPaint();
      assert.ok(Math.abs(expanded.arrow.cy-expanded.fields.editBMPanel_foldersExpander.cy)<.5,'Up arrow stays vertically centered after expansion');
      assert.ok(Math.abs(expanded.arrow.cx-expanded.fields.editBMPanel_foldersExpander.cx)<.5,'Up arrow stays horizontally centered after expansion');
      await execute('document.getElementById("editBMPanel_foldersExpander").click();document.getElementById("editBookmarkPanel_showForNewBookmarks").click();return true;');
      assert.equal(await execute('return document.getElementById("editBookmarkPanel_showForNewBookmarks").checked;'),false,'Native checkbox toggles off');
      assert.equal(await execute('return getComputedStyle(document.querySelector("#editBookmarkPanel_showForNewBookmarks .checkbox-check")).backgroundImage;'),'none');
      await execute('document.getElementById("editBookmarkPanel_showForNewBookmarks").click();document.getElementById("editBookmarkPanelRemoveButton").click();return true;');await sleep(200);
      const fetchBookmark=async()=>(await command('WebDriver:ExecuteAsyncScript',{script:`const done=arguments[arguments.length-1];window.PlacesUtils.bookmarks.fetch({url:${JSON.stringify(bookmarkUrl)}}).then(b=>done(b?{title:b.title,parentGuid:b.parentGuid}:null),e=>done({error:String(e)}));`,args:[],newSandbox:true})).value;
      assert.equal(await fetchBookmark(),null,'Cancel does not create a bookmark');
      await openBookmark();
      await execute(`const input=document.getElementById('editBMPanel_namePicker');input.value='Golden Gate QA ${scheme}';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));document.getElementById('editBookmarkPanelDoneButton').click();return true;`);
      await sleep(250);assert.equal((await fetchBookmark())?.title,'Golden Gate QA '+scheme,'Native save still writes the edited title');
      await openBookmark();
      const existing=await bookmarkPaint();assert.equal(existing.fields.editBookmarkPanelRemoveButton.background,'rgb(255, 59, 48)','Existing-bookmark Remove is destructive');
      assert.equal(existing.fields.editBookmarkPanelRemoveButton.color,'rgb(255, 255, 255)');
      await execute('document.getElementById("editBookmarkPanelRemoveButton").click();return true;');await sleep(250);
      assert.equal(await fetchBookmark(),null,'Native remove still deletes only the disposable bookmark');
    }
    console.log(process.argv.includes('--bookmark-baseline')||process.argv.includes('--bookmark-inspect')?'INSPECT: bookmark geometry captured.':'PASS: compact bookmark dialog both palettes, optional input glass, crisp buttons, centered glyphs, white checkbox, folder tree/list, save, cancel and remove.');
  } else {
  // Exercise the real native page context menu, not an HTML facsimile.
  for(let i=0;i<40;i++){if(await execute('return !!window.gBrowserInit.delayedStartupFinished;'))break;await sleep(50);}
  const showAppMenu = async () => {
    await execute('window.PanelUI.show();return true;');
    for(let i=0;i<30;i++) {
      if(await execute('return document.getElementById("appMenu-popup")?.state==="open";')) return;
      await sleep(30);
    }
    throw new Error('Application menu did not open');
  };
  for(const scheme of [1,0]) {
    await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});Services.prefs.setIntPref('ui.prefersReducedMotion',0);window.SafariGoldenGate.write('menu-animation',true);return true;`);await sleep(150);
    await showAppMenu();
    const motion=await execute(`const p=document.getElementById('appMenu-popup'),s=p.shadowRoot.querySelector('[part~="content"]');const a=s.getAnimations()[0];return {state:p.state,transform:getComputedStyle(s).transform,hostBackground:getComputedStyle(p).backgroundColor,frames:a?.effect.getKeyframes(),duration:a?.effect.getTiming().duration};`);
    console.log('Application menu motion:',scheme,JSON.stringify({transform:motion.transform,hostBackground:motion.hostBackground}));
    assert.equal(motion.duration,460,'Glisse-adapted opening is active');
    assert.notEqual(motion.transform,'none','Native surface actually follows the animated transform');
    assert.equal(motion.hostBackground,'rgba(0, 0, 0, 0)','No static rectangular card behind the morph');
    assert.equal(motion.frames.length,37);
    assert.ok(motion.frames.every(frame=>!String(frame.transform).includes('NaN')));
    await sleep(550);
    const menuPaint=await execute(`const p=document.getElementById('appMenu-popup'),node=p.shadowRoot.querySelector('[part~="content"]'),s=getComputedStyle(node),row=document.getElementById('appMenu-settings-button');return {node:node.outerHTML.slice(0,220),background:s.backgroundColor,radius:s.borderRadius,border:s.borderWidth,borderColor:s.borderColor,filter:s.backdropFilter,color:s.color,rowRadius:getComputedStyle(row).borderRadius};`);
    console.log('Application menu paint:',scheme,JSON.stringify(menuPaint));
    if(scheme===0) {
      assert.equal(menuPaint.background,'rgba(40, 40, 40, 0.92)');
      assert.equal(menuPaint.radius,'20px');assert.equal(menuPaint.borderColor,'rgba(0, 0, 0, 0)');
      assert.equal(menuPaint.color,'rgb(255, 255, 255)');assert.equal(menuPaint.rowRadius,'14px');
      assert.match(menuPaint.filter,/blur\(12px\)/);
      assert.equal(await execute(`const row=document.getElementById('appMenu-settings-button');row.setAttribute('_moz-menuactive','true');const paint=getComputedStyle(row).backgroundColor;row.removeAttribute('_moz-menuactive');return paint;`),'rgba(235, 235, 245, 0.13)','Dark menu uses the rounded Glisse highlight');
      await execute('window.SafariGoldenGate.write("liquid-glass",false);return true;');
      const plain=await execute(`const s=getComputedStyle(document.getElementById('appMenu-popup').shadowRoot.querySelector('[part~="content"]'));return {filter:s.backdropFilter,color:s.backgroundColor};`);
      assert.equal(plain.filter,'none');assert.equal(plain.color,'rgb(40, 40, 40)','Glass off retains an opaque dark card');
      await execute('window.SafariGoldenGate.write("liquid-glass",true);return true;');
    } else {assert.equal(menuPaint.radius,'20px','Light ellipsis menu uses the context-menu card');assert.equal(menuPaint.rowRadius,'14px');assert.match(menuPaint.filter,/blur\(12px\)/);}
    assert.equal(await execute('return getComputedStyle(document.getElementById("appMenu-popup").shadowRoot.querySelector(\'[part~="content"]\')).transform;'),'none','Resting menu retains native geometry');
    await command('WebDriver:PerformActions',{actions:[{type:'key',id:'keyboard',actions:[{type:'keyDown',value:'\uE00C'},{type:'keyUp',value:'\uE00C'}]}]});
    await sleep(300);
    assert.equal(await execute('return document.getElementById("appMenu-popup").state;'),'closed','Escape closes after reverse animation');
  }
  await execute('window.SafariGoldenGate.write("menu-animation",false);return true;');
  await showAppMenu();
  assert.equal(await execute('return document.getElementById("appMenu-popup").shadowRoot.querySelector(\'[part~="content"]\').getAnimations().length;'),0);
  await execute('document.getElementById("appMenu-popup").hidePopup();window.SafariGoldenGate.write("menu-animation",true);Services.prefs.setIntPref("ui.prefersReducedMotion",1);return true;');
  await sleep(150);await showAppMenu();
  assert.equal(await execute('return document.getElementById("appMenu-popup").shadowRoot.querySelector(\'[part~="content"]\').getAnimations().length;'),0,'Reduced motion bypasses morphing');
  await execute('document.getElementById("appMenu-popup").hidePopup();Services.prefs.setIntPref("ui.prefersReducedMotion",0);return true;');
  await sleep(150);await showAppMenu();
  await execute('document.getElementById("appMenu-popup").hidePopup();return true;');
  await sleep(300);
  assert.equal(await execute('return document.getElementById("appMenu-popup").state;'),'closed','Rapid dismissal never leaves an invisible open panel');
  console.log('PASS: application-menu morph, reverse dismissal, both palettes, setting, reduced motion and rapid dismissal.');
  await execute('window.gBrowser.selectedTab = window.gBrowser.tabs[0]; window.gBrowser.selectedBrowser.focus(); return true;');
  for (const scheme of [1, 0]) {
    await execute(`Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", ${scheme}); return true;`);
    await command("WebDriver:PerformActions", {actions:[{type:"pointer", id:"mouse", parameters:{pointerType:"mouse"}, actions:[{type:"pointerMove", origin:"viewport", x:300, y:300}, {type:"pointerDown", button:2}, {type:"pointerUp", button:2}]}]});
    await sleep(600);
    const menu = await execute(`
      const popup = document.getElementById("contentAreaContextMenu");
      const content = popup.shadowRoot.querySelector('[part~="content"]');
      if (!content) return {state:popup.state, shadow:popup.shadowRoot.innerHTML};
      const s = getComputedStyle(content), h = getComputedStyle(popup);
      const nav = getComputedStyle(document.getElementById("context-navigation"));
      return {state:popup.state, radius:s.borderRadius, padding:s.padding, background:s.backgroundColor,
        filter:s.backdropFilter, host:h.backgroundColor, hostBorder:h.borderWidth, pillFilter:nav.backdropFilter,
        rowRadius:getComputedStyle(document.getElementById("context-selectall")).borderRadius};
    `);
    console.log("Native context menu:", scheme, JSON.stringify(menu));
    assert.equal(menu.state, "open");
    const separators = await execute('return [...document.querySelectorAll("#contentAreaContextMenu menuseparator")].map(el=>({id:el.id, display:getComputedStyle(el).display, height:el.getBoundingClientRect().height}));');
    assert.ok(separators.every(el=>el.height===0), "Page menu and submenu separators occupy no space");
    assert.equal(menu.radius, "20px");
    assert.equal(menu.padding, "6px");
    assert.equal(menu.host, "rgba(0, 0, 0, 0)");
    assert.equal(menu.hostBorder, "0px");
    assert.equal(menu.rowRadius, "14px");
    assert.match(menu.filter, /blur\(12px\)/);
    assert.match(menu.pillFilter, scheme === 1 ? /blur\(3px\)/ : /blur\(12px\)/);
    const highlight = await execute(`
      const row=document.getElementById("context-selectall");
      const old=row.getAttribute("_moz-menuactive"); row.setAttribute("_moz-menuactive","true");
      const style=getComputedStyle(row), nav=document.getElementById("context-navigation");
      const result={background:style.backgroundColor, radius:style.borderRadius,
        rowContentX:row.getBoundingClientRect().x+parseFloat(style.paddingLeft),
        pillX:nav.getBoundingClientRect().x,
        labelX:row.shadowRoot?.querySelector("label")?.getBoundingClientRect().x};
      if(old===null) row.removeAttribute("_moz-menuactive"); else row.setAttribute("_moz-menuactive",old);
      return result;
    `);
    console.log("Context highlight/alignment:", JSON.stringify(highlight));
    assert.notEqual(highlight.background, "rgba(0, 0, 0, 0)", "Active item has a visible rounded highlight");
    assert.equal(highlight.radius, "14px");
    assert.ok(Math.abs(highlight.rowContentX-highlight.pillX)<1, "Pill aligns with menu row content");
    await execute('window.SafariGoldenGate.write("liquid-glass", false); return true;');
    assert.equal(await execute('return getComputedStyle(document.getElementById("contentAreaContextMenu").shadowRoot.querySelector(\'[part~="content"]\')).backdropFilter;'), "none");
    const flatContext = await execute(`const p=document.getElementById('contentAreaContextMenu'),s=getComputedStyle(p.shadowRoot.querySelector('[part~="content"]'));return {radius:s.borderRadius,padding:s.padding,background:s.backgroundColor,rowRadius:getComputedStyle(document.getElementById('context-selectall')).borderRadius};`);
    assert.equal(flatContext.radius,'20px','Master off does not remove Context Menu styling');
    assert.equal(flatContext.padding,'6px');assert.equal(flatContext.rowRadius,'14px');
    assert.equal(flatContext.background,scheme===1?'rgb(255, 255, 255)':'rgb(40, 40, 40)');
    await execute('window.SafariGoldenGate.write("context-macos",false);return true;');
    assert.equal(await execute('return getComputedStyle(document.getElementById("contentAreaContextMenu").shadowRoot.querySelector(\'[part~="content"]\')).borderRadius;'),'8px','Traditional mode still restores the original menu');
    await execute('window.SafariGoldenGate.write("context-macos",true);return true;');
    await execute('window.SafariGoldenGate.write("liquid-glass", true); return true;');
    await execute('window.SafariGoldenGate.write("liquid-glass-context-menu", false); return true;');
    assert.equal(await execute('return getComputedStyle(document.getElementById("contentAreaContextMenu").shadowRoot.querySelector(\'[part~="content"]\')).borderRadius;'), "20px", "Disabling frost preserves the macOS layout");
    assert.equal(await execute('return getComputedStyle(document.getElementById("contentAreaContextMenu").shadowRoot.querySelector(\'[part~="content"]\')).backdropFilter;'),'none','Individual switch disables frost, not layout');
    await execute('window.SafariGoldenGate.write("liquid-glass-context-menu", true); return true;');
    await command("WebDriver:PerformActions", {actions:[{type:"key", id:"keyboard", actions:[{type:"keyDown", value:"\uE00C"}, {type:"keyUp", value:"\uE00C"}]}]});
    await sleep(200);
    assert.equal(await execute('return document.getElementById("contentAreaContextMenu").state;'), "closed");
  }
  // Local fixture only: no network sites, personal data, or clipboard changes.
  fixtureServer = http.createServer((req,res)=>{
    if(req.url==='/image.svg') {res.setHeader('Content-Type','image/svg+xml'); res.end('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="blue"/></svg>');return;}
    if(req.url==='/movie.webm') {res.writeHead(404);res.end();return;}
    res.setHeader("Content-Type","text/html; charset=utf-8");
    res.end('<!doctype html><title>Context QA</title><body style="padding:40px;font:20px sans-serif"><p id="text">Selected ordinary words for menu testing.</p><p id="url"></p><input id="input" value="Editable text"><p><a id="link" href="/target">A native link</a></p><img id="image" src="/image.svg"><a href="/target"><img id="linked-image" src="/image.svg"></a><video id="video" src="/movie.webm" controls width="200" height="100"></video></body>');
  });
  await new Promise(resolve=>fixtureServer.listen(0,"127.0.0.1",resolve));
  const fixtureUrl = 'http://127.0.0.1:' + fixtureServer.address().port + '/';
  await command("Marionette:SetContext", {value:"content"});
  await command("WebDriver:Navigate", {url:fixtureUrl});
  // Keep entries on both sides of the current page so both history buttons work.
  await command("WebDriver:Navigate", {url:fixtureUrl+'#history-one'});
  await command("WebDriver:Navigate", {url:fixtureUrl+'#history-two'});
  await command("WebDriver:Back");
  await command("Marionette:SetContext", {value:"chrome"});
  // Real chrome-context clicks: both kinds of tabs and toolbar/edit controls.
  const chromeTargets = [
    ['tab','.tabbrowser-tab[selected]'], ['pinned-tab','.tabbrowser-tab[selected]'],
    ['url','#urlbar-input'], ['security','#identity-icon-box'],
    ['sidebar','#sidebar-button'], ['reload','#reload-button'], ['new-tab','#new-tab-button, #tabs-newtab-button'],
    ['back','#back-button'], ['forward','#forward-button'],
  ];
  for (const scheme of [1,0]) {
    await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});return true;`);
    await sleep(200);
    for (const [name,selector] of chromeTargets) {
      await execute('window.gURLBar.handleRevert();window.gBrowser.selectedBrowser.focus();return true;');
      await sleep(100);
      // Loopback pages may suppress identity controls. Expose only this native
      // button in the disposable profile to exercise its actual context target.
      if(name==='security') await execute('document.getElementById("identity-icon-box").style.setProperty("display","flex","important");return true;');
      if(name==='pinned-tab') {await execute('window.gBrowser.pinTab(window.gBrowser.selectedTab);return true;');await sleep(250);}
      const point=await execute(`const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0;}),r=el?.getBoundingClientRect();return r?{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}:null;`);
      assert.ok(point,name+' is visible for a real right-click');
      await command('WebDriver:PerformActions',{actions:[{type:'pointer',id:'mouse',parameters:{pointerType:'mouse'},actions:[{type:'pointerMove',origin:'viewport',...point},{type:'pointerDown',button:2},{type:'pointerUp',button:2}]}]});
      await sleep(250);
      const chromeMenu=await execute(`
        const p=[...document.querySelectorAll('menupopup')].find(p=>p.state==='open');
        if(!p)return {open:false};
        const s=getComputedStyle(p.shadowRoot.querySelector('[part~="content"]'));
        const row=[...p.children].find(el=>['menuitem','menu'].includes(el.localName)&&!el.hidden&&getComputedStyle(el).display!=='none');
        const h=getComputedStyle(p),r=row&&getComputedStyle(row);
        return {id:p.id,open:true,mark:p.getAttribute('data-gg-context-surface'),radius:s.borderRadius,padding:s.padding,filter:s.backdropFilter,color:s.color,background:s.backgroundColor,host:h.backgroundColor,hostBorder:h.borderWidth,rowRadius:r?.borderRadius,commands:[...p.children].map(el=>el.id)};
      `);
      console.log('Chrome context:',scheme,name,JSON.stringify({...chromeMenu,commands:chromeMenu.commands?.length}));
      assert.equal(chromeMenu.open,true,name+' opens a native menu');
      assert.equal(chromeMenu.mark,'macos',name+' receives the macOS visual');
      assert.equal(chromeMenu.radius,'20px');assert.equal(chromeMenu.padding,'6px');
      assert.equal(chromeMenu.host,'rgba(0, 0, 0, 0)');assert.equal(chromeMenu.hostBorder,'0px');
      assert.equal(chromeMenu.rowRadius,'14px');assert.match(chromeMenu.filter,/blur\(12px\)/);
      const popupId=JSON.stringify(chromeMenu.id);
      assert.notEqual(await execute(`const p=document.getElementById(${popupId}),row=[...p.children].find(el=>['menuitem','menu'].includes(el.localName)&&!el.hidden&&!el.disabled&&getComputedStyle(el).display!=='none');row.setAttribute('_moz-menuactive','true');const color=getComputedStyle(row).backgroundColor;row.removeAttribute('_moz-menuactive');return color;`),'rgba(0, 0, 0, 0)','Native row has the Glisse hover highlight');
      await execute('window.SafariGoldenGate.write("liquid-glass",false);return true;');
      assert.equal(await execute(`return getComputedStyle(document.getElementById(${popupId}).shadowRoot.querySelector('[part~="content"]')).backdropFilter;`),'none');
      assert.equal(await execute(`return getComputedStyle(document.getElementById(${popupId}).shadowRoot.querySelector('[part~="content"]')).borderRadius;`),'20px');
      await execute('window.SafariGoldenGate.write("context-macos",false);return true;');
      assert.equal(await execute(`return document.getElementById(${popupId}).hasAttribute('data-gg-context-surface');`),false);
      assert.deepEqual(await execute(`return [...document.getElementById(${popupId}).children].map(el=>el.id);`),chromeMenu.commands,'Native functions and their order stay unchanged');
      await execute(`document.getElementById(${popupId}).hidePopup();window.SafariGoldenGate.write('context-macos',true);window.SafariGoldenGate.write('liquid-glass',true);return true;`);
      if(name==='security') await execute('document.getElementById("identity-icon-box").style.removeProperty("display");return true;');
      await sleep(150);
      if(name==='pinned-tab') {await execute('window.gBrowser.unpinTab(window.gBrowser.selectedTab);return true;');await sleep(200);}
    }
  }
  console.log('PASS: native UI context menus, regular/pinned tabs, both palettes, glass setting and unchanged native commands.');
  const select = async kind => {
    await command("Marionette:SetContext", {value:"content"});
    const point = (await command("WebDriver:ExecuteScript", {script:`
      const el=document.getElementById(${JSON.stringify(kind)});
      if(el.id==='url') el.textContent=${JSON.stringify(fixtureUrl + 'target')};
      const range=document.createRange(); range.selectNodeContents(el);
      getSelection().removeAllRanges(); getSelection().addRange(range);
      const r=el.getBoundingClientRect(); return {x:Math.ceil(r.x+10),y:Math.ceil(r.y+r.height/2)};
    `,args:[],newSandbox:true})).value;
    await command("WebDriver:PerformActions", {actions:[{type:"pointer",id:"mouse",parameters:{pointerType:"mouse"},actions:[{type:"pointerMove",origin:"viewport",...point},{type:"pointerDown",button:2},{type:"pointerUp",button:2}]}]});
    await command("Marionette:SetContext", {value:"chrome"}); await sleep(400);
  };
  const menuState = () => execute(`
    const popup=document.getElementById('contentAreaContextMenu');
    const visible=el=>!el.hidden&&getComputedStyle(el).display!=='none'&&el.getBoundingClientRect().height>0;
    return {selection:!!window.gContextMenu?.isContentSelected, plainLink:!!window.gContextMenu?.onPlainTextLink,
      main:[...popup.children].filter(el=>['menu','menuitem'].includes(el.localName)&&visible(el)).map(el=>el.id),
      links:[...document.querySelectorAll('#golden-gate-selection-links-popup > *')].filter(el=>!el.hidden).map(el=>el.id),
      removed:['context-bookmarklink','context-savelink','context-stripOnShareLink','context-copy-link-to-highlight','context-copy-clean-link-to-highlight','context-inspect','context-inspect-a11y','context-viewsource','context-viewpartialsource-selection'].filter(id=>{const el=document.getElementById(id);return el&&visible(el);})};
  `);
  const closeMenu = async () => { await execute('document.getElementById("contentAreaContextMenu").hidePopup(); return true;'); await sleep(200); };
  for(const scheme of [1,0]) {
    await execute(`Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override",${scheme}); return true;`);
    await select('text');
    const textMenu = await menuState(); console.log('Text selection:',JSON.stringify(textMenu));
    assert.equal(textMenu.selection,true);
    assert.ok(textMenu.main.includes('context-copy'));
    assert.equal(textMenu.removed.length,0);
    assert.equal(textMenu.main.includes('golden-gate-selection-links'),false,'Ordinary words never invent a link');
    await closeMenu();
    await select('url');
    const urlMenu=await menuState(); console.log('URL selection:',JSON.stringify(urlMenu));
    assert.equal(urlMenu.plainLink,true);
    assert.ok(urlMenu.main.includes('context-openlinkincurrent'));
    assert.ok(urlMenu.main.includes('context-openlinkintab'));
    assert.ok(urlMenu.main.includes('golden-gate-selection-links'));
    assert.ok(urlMenu.links.includes('context-openlink'));
    assert.equal(urlMenu.removed.length,0);
    assert.equal(await execute('document.getElementById("golden-gate-selection-links").openMenu(true); return true;'),true);
    await sleep(200);
    assert.equal(await execute('return document.getElementById("golden-gate-selection-links-popup").state;'),'open','Native Links submenu opens');
    assert.equal(await execute('const context=window.gContextMenu, original=context.openLink; let called=false; try { context.openLink=()=>{called=true;}; document.getElementById("context-openlink").doCommand(); return called; } finally { context.openLink=original; }'),true,'Moved item still dispatches its native command');
    await execute('document.getElementById("golden-gate-selection-links-popup").hidePopup(); return true;');
    await execute('window.SafariGoldenGate.write("context-macos",false); return true;');
    assert.equal(await execute('return !!document.getElementById("golden-gate-selection-links");'),false,'Traditional mode restores native parents live');
    assert.equal(await execute('return document.getElementById("context-openlink").parentNode.id;'),'contentAreaContextMenu');
    await execute('window.SafariGoldenGate.write("context-macos",true); return true;');
    assert.equal(await execute('return document.getElementById("context-openlink").parentNode.id;'),'golden-gate-selection-links-popup');
    await closeMenu();
    assert.equal(await execute('return document.getElementById("context-openlink").parentNode.id;'),'contentAreaContextMenu','Closing restores original nodes');
  }
  await command("Marionette:SetContext", {value:"content"});
  await command("WebDriver:ExecuteScript", {script:'getSelection().removeAllRanges(); document.activeElement.blur();',args:[],newSandbox:true});
  await command("WebDriver:PerformActions", {actions:[{type:"pointer",id:"mouse",parameters:{pointerType:"mouse"},actions:[{type:"pointerMove",origin:"viewport",x:400,y:400},{type:"pointerDown",button:2},{type:"pointerUp",button:2}]}]});
  await command("Marionette:SetContext", {value:"chrome"}); await sleep(300);
  assert.equal(await execute('return document.getElementById("context-inspect-a11y").getAttribute("data-gg-context-hidden");'),'true');
  await execute('window.SafariGoldenGate.write("context-hide-accessibility",false); window.SafariGoldenGate.write("context-pill",false); return true;');
  assert.equal(await execute('return document.getElementById("context-inspect-a11y").hasAttribute("data-gg-context-hidden");'),false);
  assert.equal(await execute('return getComputedStyle(document.getElementById("context-navigation")).display;'),'none','Pill can be switched off independently');
  await execute('window.SafariGoldenGate.write("context-hide-accessibility",true); window.SafariGoldenGate.write("context-pill",true); return true;');
  assert.notEqual(await execute('return getComputedStyle(document.getElementById("context-navigation")).display;'),'none');
  await closeMenu();
  const rightClick = async id => {
    await command('Marionette:SetContext',{value:'content'});
    const point=(await command('WebDriver:ExecuteScript',{script:`getSelection().removeAllRanges(); const el=document.getElementById(${JSON.stringify(id)}); el.scrollIntoView({block:'center'}); if(el.localName==='input') {el.focus();el.select();} const r=el.getBoundingClientRect(); return {x:Math.ceil(r.x+10),y:Math.ceil(r.y+10)};`,args:[],newSandbox:true})).value;
    await command('WebDriver:PerformActions',{actions:[{type:'pointer',id:'mouse',parameters:{pointerType:'mouse'},actions:[{type:'pointerMove',origin:'viewport',...point},{type:'pointerDown',button:2},{type:'pointerUp',button:2}]}]});
    await command('Marionette:SetContext',{value:'chrome'}); await sleep(350);
  };
  const groupContents = id => execute(`return [...document.getElementById(${JSON.stringify('golden-gate-'+id+'-popup')}).children].map(el=>el.id);`);
  await execute(`for(const name of ['images','linked-images','videos','editable']) Services.prefs.setBoolPref('safari-golden-gate.context.'+name+'.organize',false);return true;`);
  for(const scheme of [1,0]) {
    await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});return true;`);
    for(const id of ['image','linked-image','video','input']) {
      await rightClick(id);
      console.log('Media/editable menu:',id,await execute('return {image:window.gContextMenu?.onImage,video:window.gContextMenu?.onVideo,editable:window.gContextMenu?.onTextInput,link:window.gContextMenu?.onLink};'));
      for(const inspect of ['context-inspect','context-inspect-a11y']) assert.equal(await execute(`return document.getElementById('${inspect}').getAttribute('data-gg-context-hidden');`),'true');
      if(id==='image'||id==='linked-image') {
        assert.ok((await groupContents('image-others')).includes('context-sendimage'));
        for(const item of ['context-viewimage','context-saveimage','context-copyimage-contents','context-copyimage','context-take-screenshot','context-use-mini-window']) assert.equal(await execute(`return document.getElementById('${item}').parentNode.id;`),'contentAreaContextMenu');
        if(id==='linked-image') {
          const links=await groupContents('image-links');
          for(const item of ['context-openlinkinsplitview','context-copylink','context-sendlinktodevice']) assert.ok(links.includes(item));
          assert.ok((await groupContents('image-others')).includes('context-translate-selection'));
        }
      } else if(id==='video') {
        const controls=await groupContents('video-controls'), sharing=await groupContents('video-sharing');
        for(const item of ['context-media-playbackrate','context-media-loop','context-media-mute','context-media-unmute','context-viewvideo','context-video-saveimage']) assert.ok(controls.includes(item));
        for(const item of ['context-savevideo','context-copyvideourl','context-sendvideo','frame']) assert.ok(sharing.includes(item));
      } else {
        const controls=await groupContents('editable-controls');
        for(const item of ['context-undo','context-redo','context-cut','context-copy','context-paste','context-delete','context-selectall']) assert.ok(controls.includes(item));
        for(const item of ['spell-add-to-dictionary','spell-check-enabled','spell-dictionaries']) assert.equal(await execute(`return document.getElementById('${item}').parentNode.id;`),'contentAreaContextMenu');
        const spelling = await execute(`
          const row=document.getElementById('spell-check-enabled'), old=row.getAttribute('checked');
          row.setAttribute('checked','true'); const icon=row.querySelector('.menu-icon');
          const s=getComputedStyle(icon), r=getComputedStyle(row);
          const result={content:s.content,width:s.width,height:s.height,gap:s.marginInlineEnd,padding:r.paddingInlineStart,visibility:s.visibility};
          row.removeAttribute('checked'); result.unchecked=getComputedStyle(icon).visibility;
          if(old!==null) row.setAttribute('checked',old);
          return result;
        `);
        assert.match(spelling.content,/macos-checkmark\.svg/);
        assert.equal(spelling.width,'14px'); assert.equal(spelling.height,'14px');
        assert.equal(spelling.gap,'6px'); assert.equal(spelling.padding,'8px');
        assert.equal(spelling.visibility,'visible'); assert.equal(spelling.unchecked,'hidden');
      }
      const group = id==='image'||id==='linked-image' ? 'image-others' : id==='video' ? 'video-controls' : 'editable-controls';
      await execute(`document.getElementById('golden-gate-${group}').openMenu(true);return true;`);
      await sleep(100);
      assert.equal(await execute(`return document.getElementById('golden-gate-${group}-popup').state;`),'open');
      if(id==='image'||id==='linked-image') assert.equal(await execute('const context=window.gContextMenu, original=context.sendMedia;let called=false;try{context.sendMedia=()=>{called=true;};document.getElementById("context-sendimage").doCommand();return called;}finally{context.sendMedia=original;}'),true,'Email image still reaches its native command');
      if(id==='video') assert.equal(await execute('const context=window.gContextMenu, original=context.mediaCommand;let called=false;try{context.mediaCommand=()=>{called=true;};document.getElementById("context-media-mute").doCommand();return called;}finally{context.mediaCommand=original;}'),true,'Mute still reaches its native command');
      await execute(`document.getElementById('golden-gate-${group}-popup').hidePopup();return true;`);
      const feature = {image:'context-images','linked-image':'context-linked-images',video:'context-videos',input:'context-editable'}[id];
      assert.equal(await execute(`try{window.SafariGoldenGate.write('${feature}',false);return false;}catch{return true;}`),true,'Retired per-content settings cannot disable fixed macOS arrangements');
      assert.equal(await execute(`return !!document.getElementById('golden-gate-${group}');`),true,'Media/editable arrangement stays active even with an old false preference');
      await execute('window.SafariGoldenGate.write("context-macos",false);return true;');
      assert.equal(await execute('return document.querySelectorAll("#contentAreaContextMenu [id^=golden-gate-]").length;'),0,'Traditional mode removes generated groups');
      await execute('window.SafariGoldenGate.write("context-macos",true);return true;');
      await closeMenu();
    }
  }
  await execute('window.SafariGoldenGate.open(window); return true;');
  await sleep(500);
  await execute('const doc=window.gBrowser.selectedBrowser.contentDocument; const select=doc.getElementById("setting-context-macos"); select.value="traditional"; select.dispatchEvent(new doc.defaultView.Event("change",{bubbles:true})); return true;');
  for(const id of ['context-pill','context-hide-accessibility','context-selection','liquid-glass-context-menu']) assert.equal(await execute(`return window.gBrowser.selectedBrowser.contentDocument.getElementById('setting-${id}').disabled;`),true,'Traditional disables '+id);
  assert.equal(await execute(`const d=window.gBrowser.selectedBrowser.contentDocument;return !d.getElementById('context-content-settings')&&['context-images','context-linked-images','context-videos','context-editable'].every(id=>!d.getElementById('setting-'+id));`),true,'Media/editable section and its switches are removed, not merely hidden');
  await execute('const doc=window.gBrowser.selectedBrowser.contentDocument; const select=doc.getElementById("setting-context-macos"); select.value="macos"; select.dispatchEvent(new doc.defaultView.Event("change",{bubbles:true})); return true;');
  assert.equal(await execute('return window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-context-pill").disabled;'),false);
  console.log("PASS: context menu palettes, selection/link grouping, restored native nodes, traditional/macOS settings, glass and URL regression checks.");
  }
} finally {
  if (socket && owned) { try { await command("Marionette:Quit", { flags: ["eAttemptQuit"] }); } catch {} }
  socket?.destroy();
  fixtureServer?.closeAllConnections(); fixtureServer?.close();
  if (!owned) child.kill();
  for (const waiter of pending.values()) clearTimeout(waiter.timer);
  for (let attempt=0;attempt<40&&!exited;attempt++) await sleep(100);
  child.unref();
  const resolvedQA=fs.realpathSync(qa),tempRoot=fs.realpathSync(os.tmpdir());
  if(path.dirname(resolvedQA).toLowerCase()!==tempRoot.toLowerCase()||!path.basename(resolvedQA).startsWith('golden-gate-toolbar-glass-qa-'))throw new Error('Unsafe QA cleanup path');
  if(exited&&!process.argv.includes('--keep-qa'))fs.rmSync(resolvedQA,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  else console.log("QA files retained at:",qa);
}
