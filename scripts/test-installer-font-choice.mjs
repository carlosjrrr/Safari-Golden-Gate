// Read-only test of the actual bootstrap's one-time installer preference logic.
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const bootstrap = fs.readFileSync(new URL("../chrome/golden-gate/content/bootstrap.js", import.meta.url), "utf8");
const boundary = bootstrap.indexOf("  // Every optional feature belongs here");
assert.ok(boundary > 0, "Bootstrap initialization boundary missing");
const initialization = bootstrap.slice(0, boundary) + "})();";
const prefs = new Map();
let choice = { revision: "install-1", sfPro: true };
let writes = 0;
const context = {
  Components: { interfaces: {}, utils: { reportError(error) { throw error; } } },
  Services: {
    scriptloader: { loadSubScript(url, scope) {
      assert.equal(url, "chrome://golden-gate/content/installation.js");
      scope.GoldenGateInstallation = choice;
    } },
    prefs: {
      getStringPref: (key, fallback) => prefs.get(key) ?? fallback,
      setBoolPref(key, value) { prefs.set(key, value); writes++; },
      setStringPref: (key, value) => prefs.set(key, value),
    },
  },
};
const font = "safari-golden-gate.font.sf-pro";
vm.runInNewContext(initialization, context);
assert.equal(prefs.get(font), true);
assert.equal(writes, 1);
prefs.set(font, false); // User changes the setting after installation.
vm.runInNewContext(initialization, context);
assert.equal(prefs.get(font), false);
assert.equal(writes, 1);
choice = { revision: "install-2", sfPro: false };
vm.runInNewContext(initialization, context);
assert.equal(prefs.get(font), false);
assert.equal(writes, 2);
prefs.set(font, true);
vm.runInNewContext(initialization, context);
assert.equal(prefs.get(font), true);
assert.equal(writes, 2);
choice = { revision: "", sfPro: null }; // Manual installation: no forced choice.
vm.runInNewContext(initialization, context);
assert.equal(prefs.get(font), true);
assert.equal(writes, 2);
console.log("PASS: installer font choice applies once; later theme settings persist.");
