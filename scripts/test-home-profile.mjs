// No Firefox process, accounts, profile files, network or persistent writes.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../chrome/golden-gate/content/GoldenGateHomeParent.sys.mjs", import.meta.url), "utf8")
  .replace(/^import .*;\r?\n/gm, "").replace("export class GoldenGateHomeParent", "class GoldenGateHomeParent");
const running = {};
const directory = matches => ({ equals: dir => matches && dir === running });
const prefs = new Map();
let local = null, toolkit = { currentProfile: null, profiles: [] }, account = { status: "off" }, accountError = false;
const sandbox = {
  JSWindowActorParent: class {},
  Services: {
    prefs: {
      getStringPref: (name, fallback) => prefs.has(name) ? prefs.get(name) : fallback,
      getBoolPref: (name, fallback) => prefs.has(name) ? prefs.get(name) : fallback,
      getIntPref: (name, fallback) => prefs.has(name) ? prefs.get(name) : fallback,
    },
    dirsvc: { get: () => running },
    appinfo: { contentThemeDerivedColorSchemeIsDark: false },
  },
  ChromeUtils: { importESModule: () => ({ SelectableProfileService: { get currentProfile() { return local; } } }) },
  UIState: { STATUS_NOT_CONFIGURED: "off", get() { if (accountError) throw Error("Unavailable cache"); return account; } },
  Cc: { "@mozilla.org/toolkit/profile-service;1": { getService: () => toolkit } },
  Ci: { nsIToolkitProfileService: {}, nsIFile: {} },
  fetch: async url => {
    assert.match(url, /^chrome:\/\/browser\/content\/profiles\/assets\//);
    return { text: async () => '<svg xmlns="http://www.w3.org/2000/svg"><path fill="context-fill" stroke="context-stroke" /></svg>' };
  },
  TextEncoder, btoa, Blob,
};
vm.createContext(sandbox);
vm.runInContext(source + "\nglobalThis.TestParent = GoldenGateHomeParent;globalThis.readPortraitBlob = readPortraitBlob;", sandbox);
const actor = new sandbox.TestParent();
actor.allowed = () => true;

const fresh = actor.state([]);
assert.equal(fresh.layout, "lock-screen");assert.equal(fresh.clockSize, "small");assert.equal(fresh.clockStyle, "serif-bold");
assert.equal(fresh.showProfile, true);assert.equal(fresh.profileShortcuts, true);
assert.equal((await actor.profile()).name, "Seu Firefox");
assert.equal((await actor.profile()).src, "", "No identity/photo gets a neutral placeholder");
toolkit.currentProfile = { name: "Local QA Profile", rootDir: directory(true) };
assert.equal((await actor.profile()).name, "Local QA Profile", "Legacy current profile supplies its own name");
toolkit.currentProfile = { name: "Wrong profile", rootDir: directory(false) };
toolkit.profiles = [toolkit.currentProfile, { name: "Matched QA Profile", rootDir: directory(true) }];
assert.equal((await actor.profile()).name, "Matched QA Profile", "Never display another profile's identity");
local = { name: "Modern QA Profile", hasCustomAvatar: false, getAvatarPath: () => "chrome://browser/content/profiles/assets/80_default-favicon.svg", theme: { themeBg: "#007aff", themeFg: "#fff" } };
assert.equal((await actor.profile()).name, "Modern QA Profile");
assert.match((await actor.profile()).src, /^data:image\/svg\+xml;base64,/);
accountError = true;
assert.equal((await actor.profile()).name, "Modern QA Profile", "A missing account cache never hides the local profile");
accountError = false;
local = { name: "QA Missing Photo", hasCustomAvatar: true, getAvatarFile: async () => { throw Error("Missing local image"); } };
assert.equal((await actor.profile()).name, "QA Missing Photo");assert.equal((await actor.profile()).src, "");
account = { status: "signed-in", displayName: "QA Account", avatarIsDefault: true };
assert.equal((await actor.profile()).name, "QA Account", "Connected Firefox account remains first priority");
account = { status: "off" };local = null;toolkit = { currentProfile: null, profiles: [] };
assert.equal((await actor.profile()).name, "Seu Firefox", "Signing out without local metadata keeps a neutral identity");
prefs.set("safari-golden-gate.home.layout", "default");
assert.equal(actor.state([]).layout, "default", "Explicit older Home choice is preserved");assert.equal(await actor.profile(), null);
prefs.set("safari-golden-gate.home.layout", "lock-screen");
prefs.set("safari-golden-gate.home.lock-screen.clock-size", "medium");prefs.set("safari-golden-gate.home.lock-screen.clock-style", "light");
prefs.set("safari-golden-gate.home.lock-screen.profile-shortcuts", false);
assert.equal(actor.state([]).clockSize, "medium");assert.equal(actor.state([]).clockStyle, "light");assert.equal(actor.state([]).profileShortcuts, false);
prefs.set("safari-golden-gate.home.lock-screen.show-profile", false);assert.equal(await actor.profile(), null);
actor.allowed = () => false;assert.equal(actor.state([]).layout, "default");assert.equal(await actor.profile(), null);
const smallImage = new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "image/png" } });
const blob = await sandbox.readPortraitBlob(smallImage);
assert.equal(blob.size, 3);assert.equal(blob.type, "image/png");
let cancelled = false;
const endlessImage = new Response(new ReadableStream({
  pull(controller) { controller.enqueue(new Uint8Array(1024 * 1024)); },
  cancel() { cancelled = true; },
}));
assert.equal(await sandbox.readPortraitBlob(endlessImage), null);
assert.equal(cancelled, true, "Unknown-length avatar streams are cancelled at the memory cap");
assert.equal(await sandbox.readPortraitBlob(new Response(null)), null);
console.log("PASS v2 defaults, saved choices, local/account identity, privacy isolation and bounded avatar streaming without network access.");
