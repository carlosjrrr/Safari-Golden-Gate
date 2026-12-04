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
if (!firefox || !fs.existsSync(firefox)) throw new Error("Pass firefox.exe as the first argument.");
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const qa = fs.mkdtempSync(path.join(os.tmpdir(), "golden-gate-toolbar-glass-qa-"));
const profile = path.join(qa, "profile");
fs.mkdirSync(profile);
fs.cpSync(path.join(project, "chrome"), path.join(profile, "chrome"), { recursive: true });
// Capture the old appearance first, then load the new user sheet explicitly.
const qaChrome = path.join(profile, "chrome/userChrome.css");
let qaChromeContent = fs.readFileSync(qaChrome, "utf8").replace('@import "golden-gate-toolbar-glass.css";', "");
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
  if (!process.argv.includes("--context-only") && !process.argv.includes("--bookmarks-only") && !process.argv.includes("--translations-only") && !process.argv.includes("--native-panels-only") && !process.argv.includes("--close-dialog-only") && !process.argv.includes("--home-settings-only") && !process.argv.includes("--safari-home-only") && !process.argv.includes("--toolbar-divider-only")) {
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
  if (process.argv.includes("--context-only") || process.argv.includes("--bookmarks-only") || process.argv.includes("--translations-only") || process.argv.includes("--native-panels-only")) await execute('const file=Services.dirsvc.get("ProfD", Components.interfaces.nsIFile); file.append("chrome"); file.append("golden-gate-toolbar-glass.css"); window.windowUtils.loadSheetUsingURIString(Services.io.newFileURI(file).spec, Components.interfaces.nsIDOMWindowUtils.USER_SHEET); return true;');
  if (process.argv.includes('--toolbar-divider-only')) {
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
      ['sf-pro',true],['follow-firefox-appearance',true],['controls-27',true],['urlbar-width',218],['home-layout','lock-screen'],['lock-clock-size','small'],['lock-clock-style','serif-bold'],['lock-show-profile',true],['lock-profile-shortcuts',true],['liquid-glass',true],['liquid-glass-url',true],['liquid-glass-buttons',true],['liquid-glass-tabs',true],['context-macos',true],['liquid-glass-context-menu',true],['menu-animation',true],['context-pill',true],['context-hide-accessibility',true],['context-selection',true],['update-notifications',true],
    ],'Fresh profile gets every requested v2.0 default');
    assert.equal(await execute(`return window.SafariGoldenGate.updates.config.version;`),'2.0.0');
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
    const settingsValues=()=>execute(`return window.SafariGoldenGate.features.map(f=>[f.id,window.SafariGoldenGate.read(f.id)]);`);
    const valuesBeforeNavigation=await settingsValues();
    const sidebarPaint=()=>execute(`const d=window.gBrowser.selectedBrowser.contentDocument,w=d.defaultView,sidebar=d.querySelector('.settings-sidebar'),r=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height,bottom:b.bottom};};return {tabs:d.querySelectorAll('.settings-nav-item').length,selected:[...d.querySelectorAll('.settings-nav-item[aria-selected="true"]')].map(e=>e.id),visible:[...d.querySelectorAll('.settings-panel')].filter(e=>!e.hidden).map(e=>e.id),tabStops:[...d.querySelectorAll('.settings-nav-item')].filter(e=>e.tabIndex===0).map(e=>e.id),sidebar:r(sidebar),main:r(d.querySelector('main')),portfolio:r(d.getElementById('portfolio-link')),frost:w.getComputedStyle(sidebar).backdropFilter,icons:[...d.querySelectorAll('.settings-nav-item svg')].map(e=>({namespace:e.namespaceURI,color:w.getComputedStyle(e).color})),overflow:d.documentElement.scrollWidth>d.documentElement.clientWidth};`);
    assert.deepEqual((await sidebarPaint()).visible,['panel-appearance'],'Only the initial appearance section is shown');
    for(const width of [1100,480,320]) for(const scheme of [1,0]) {
      await command('WebDriver:SetWindowRect',{width,height:900});
      await execute(`Services.prefs.setIntPref('layout.css.prefers-color-scheme.content-override',${scheme});return true;`);
      for(const section of ['appearance','home','glass','context','updates']) {
        await execute(`window.gBrowser.selectedBrowser.contentDocument.getElementById('nav-${section}').click();return true;`);
        const paint=await sidebarPaint();
        assert.equal(paint.tabs,5);assert.deepEqual(paint.selected,['nav-'+section]);assert.deepEqual(paint.visible,['panel-'+section]);assert.deepEqual(paint.tabStops,['nav-'+section]);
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
    assert.deepEqual((await sidebarPaint()).selected,['nav-home'],'ArrowDown selects the next sidebar item');
    console.log('PASS five settings sections, single visible pane, blue local vector icons, native keyboard, glass opt-out, supplied portfolio link, narrow layout and unchanged theme choices.');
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
      assert.equal(paint.toggles,17,'Four retired media/editable controls are absent; other settings remain intact');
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
      const controls={};for(const el of p.querySelectorAll('button,menulist,textarea,.translations-panel-settings-gear-icon'))if(visible(el)){const c=getComputedStyle(el);controls[el.id||el.localName]={...rect(el),radius:c.borderRadius,background:c.backgroundColor,color:c.color,shadow:c.boxShadow,filter:c.backdropFilter,effect:c.filter,scale:c.scale};}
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
        const el=document.getElementById(id),c=getComputedStyle(el);fields[id]={...rect(el),radius:c.borderRadius,background:c.backgroundColor,filter:c.backdropFilter,effect:c.filter,shadow:c.boxShadow,scale:c.scale,color:c.color,border:c.borderWidth,html:el.outerHTML.slice(0,220)};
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
  child.unref();
  console.log("QA files retained at:", qa);
}
