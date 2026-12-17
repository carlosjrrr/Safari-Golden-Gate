// Optional native smoke test. Uses a NEW temporary profile, never profiles.ini.
// Requires the existing Golden Gate AutoConfig loader and a free port 2831.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const firefox = process.argv[2];
const offlineFixture = process.argv.includes("--offline-fixture");
if (!firefox || !fs.existsSync(firefox)) throw new Error("Pass the desktop firefox.exe path as the first argument.");
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const qa = fs.mkdtempSync(path.join(os.tmpdir(), "golden-gate-updates-qa-"));
const profile = path.join(qa, "profile"); fs.mkdirSync(profile);
fs.cpSync(path.join(project, "chrome"), path.join(profile, "chrome"), { recursive: true });
fs.writeFileSync(path.join(profile, "prefs.js"), "// Isolated update QA profile\n");
fs.writeFileSync(path.join(profile, "user.js"), fs.readFileSync(path.join(project, "configuration", "user.js"), "utf8") +
  '\nuser_pref("marionette.port", 2831);\nuser_pref("browser.shell.checkDefaultBrowser", false);\nuser_pref("browser.aboutwelcome.enabled", false);\nuser_pref("browser.startup.homepage_override.mstone", "ignore");\n');
console.log("Isolated Firefox QA:", qa);
// Refuse to attach to any pre-existing automation session.
await new Promise((resolve, reject) => {
  const probe = net.createServer(); probe.once("error", reject);
  probe.listen(2831, "127.0.0.1", () => probe.close(resolve));
});
const child = spawn(firefox, ["-headless", "-no-remote", "--marionette", "-profile", profile, "about:blank"], { windowsHide: true, stdio: "ignore", env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" } });
child.on("error", error => console.error(error));
let socket, owned = false, id = 0, buffer = Buffer.alloc(0);
const pending = new Map();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function command(name, params = {}) {
  return new Promise((resolve, reject) => {
    const key = ++id;
    const timer = setTimeout(() => { pending.delete(key); reject(new Error("Command timed out: " + name)); }, 25000);
    pending.set(key, { resolve, reject, timer });
    const message = Buffer.from(JSON.stringify([0,key,name,params]));
    socket.write(Buffer.concat([Buffer.from(String(message.length) + ":"),message]));
  });
}
try {
  for (let attempt = 0; attempt < 80; attempt++) {
    socket = await new Promise(resolve => {
      const connection = net.createConnection(2831,"127.0.0.1");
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
      const size = Number(buffer.subarray(0,colon).toString());
      if (buffer.length < colon + 1 + size) break;
      const reply = JSON.parse(buffer.subarray(colon+1,colon+1+size).toString()); buffer = buffer.subarray(colon+1+size);
      if (!Array.isArray(reply) || reply[0] !== 1) continue;
      const waiter = pending.get(reply[1]); if (!waiter) continue;
      pending.delete(reply[1]); clearTimeout(waiter.timer);
      if (reply[2]) waiter.reject(new Error(JSON.stringify(reply[2]))); else waiter.resolve(reply[3]);
    }
  });
  await command("WebDriver:NewSession", { capabilities: { alwaysMatch: {} } });
  await command("Marionette:SetContext", { value: "chrome" });
  const execute = async script => (await command("WebDriver:ExecuteScript", { script, args: [], newSandbox: true })).value;
  const actualProfile = await execute('return Services.dirsvc.get("ProfD", Components.interfaces.nsIFile).path;');
  assert.equal(path.resolve(actualProfile).toLowerCase(), profile.toLowerCase()); owned = true;
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await execute("return !!window.SafariGoldenGate;")) break;
    await sleep(250);
  }
  assert.equal(await execute('return window.SafariGoldenGate.read("update-notifications");'), true);
  await execute("window.SafariGoldenGate.open(window); return true;");
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await execute('return !!window.gBrowser.selectedBrowser.contentDocument?.getElementById("setting-update-notifications");')) break;
    await sleep(250);
  }
  assert.equal(await execute('return window.gBrowser.selectedBrowser.contentDocument.getElementById("setting-update-notifications").checked;'),true,'The update-notification control reflects the enabled default');
  assert.equal(await execute('return window.gBrowser.selectedBrowser.contentDocument.getElementById("check-updates").textContent;'),"Verificar atualizações");
  await execute('window.gBrowser.selectedBrowser.contentDocument.getElementById("nav-updates").click();return true;');
  if (offlineFixture) await execute(`
    window.__goldenGateOriginalXHR = window.XMLHttpRequest;
    window.XMLHttpRequest = class {
      constructor(options) { window.__goldenGateRequestOptions = options; this.channel = { loadFlags: 0 }; }
      open(method,url) { this.responseURL = url; }
      setRequestHeader() {}
      send() { window.setTimeout(() => { this.status = 200; this.responseText = JSON.stringify({tag_name:"v"+window.SafariGoldenGate.updates.config.version,draft:false,prerelease:false}); this.onload(); },0); }
    };
    return true;
  `);
  const result = await command("WebDriver:ExecuteAsyncScript", {
    script: "const done=arguments[arguments.length-1]; window.SafariGoldenGate.updates.check().then(done);", args: [], newSandbox: true,
  });
  console.log(offlineFixture ? "Fixture release check:" : "Live release check:", JSON.stringify(result.value));
  assert.ok(["current","available","no-release"].includes(result.value.phase),result.value.error);
  assert.equal(await execute('return window.gBrowser.selectedBrowser.contentDocument.getElementById("check-updates").disabled;'),false);
  const handles = await command("WebDriver:GetWindowHandles");
  const allHandles = handles.value || handles;
  await command("WebDriver:SwitchToWindow", { handle: allHandles[allHandles.length-1] });
  await command("WebDriver:SetWindowRect", { width: 1100, height: 1100 });
  // Change appearance only in this temporary profile and render the actual UI.
  for (const [name, choice] of [["light",1],["dark",0]]) {
    await execute(`Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", ${choice}); return true;`);
    await sleep(150);
    await command("Marionette:SetContext", { value: "content" });
    const shot = await command("WebDriver:TakeScreenshot", { full: true });
    fs.writeFileSync(path.join(qa,`updates-${name}.png`),Buffer.from(shot.value,"base64"));
    await command("Marionette:SetContext", { value: "chrome" });
  }
  // Simulate a newer release only in this disposable browser process, to
  // exercise the real opt-in notification and UI without publishing anything.
  await execute(`
    window.__goldenGateOriginalXHR ||= window.XMLHttpRequest;
    window.XMLHttpRequest = class {
      constructor(options) { window.__goldenGateRequestOptions = options; this.channel = { loadFlags: 0 }; }
      open(method,url) { this.responseURL = url; }
      setRequestHeader() {}
      send() { window.setTimeout(() => { this.status = 200; this.responseText = JSON.stringify({tag_name:"v9.0.0",draft:false,prerelease:false}); this.onload(); },0); }
    };
    Services.prefs.setStringPref("safari-golden-gate.updates.last-attempt","0");
    window.SafariGoldenGate.write("update-notifications",true);
    return true;
  `);
  const simulated = await command("WebDriver:ExecuteAsyncScript", {
    script: "const done=arguments[arguments.length-1]; window.SafariGoldenGate.updates.check({automatic:true}).then(done);", args: [], newSandbox: true,
  });
  assert.equal(simulated.value.phase,"available");
  assert.equal(await execute('return window.__goldenGateRequestOptions.mozAnon;'),true);
  assert.equal(await execute('return !!window.PopupNotifications.getNotification("golden-gate-update",window.gBrowser.selectedBrowser);'),true);
  assert.equal(await execute('return Services.prefs.getStringPref("safari-golden-gate.updates.last-notified","");'),"v9.0.0");
  assert.equal(await execute('return window.gBrowser.selectedBrowser.contentDocument.getElementById("open-update").hidden;'),false);
  await execute('window.XMLHttpRequest=window.__goldenGateOriginalXHR; window.SafariGoldenGate.write("update-notifications",false); window.PopupNotifications.getNotification("golden-gate-update",window.gBrowser.selectedBrowser).remove(); return true;');
  console.log(offlineFixture
    ? "PASS: real Firefox update UI, enabled default, anonymous request options, both appearances and simulated current/newer releases; no live release query."
    : "PASS: real Firefox UI, enabled default, anonymous live query, both appearances, and simulated newer-release popup.");
} finally {
  if (socket && owned) {
    try { await command("Marionette:Quit", { flags: ["eAttemptQuit"] }); } catch (_) { /* Firefox may close the socket before its reply. */ }
  }
  socket?.destroy();
  if (!owned) child.kill(); // Only the child created by this isolated test.
  for (const waiter of pending.values()) clearTimeout(waiter.timer);
  child.unref();
  console.log("QA files retained at:",qa);
}
