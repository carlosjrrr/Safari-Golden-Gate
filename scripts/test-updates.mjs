// Isolated tests of production release-checking logic. No network or profiles.
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const scope = {};
vm.runInNewContext(fs.readFileSync(new URL("../chrome/golden-gate/content/updates.js", import.meta.url), "utf8"), scope);
vm.runInNewContext(fs.readFileSync(new URL("../chrome/golden-gate/content/release.js", import.meta.url), "utf8"), scope);
const { create, compareVersions, releaseInfo } = scope.GoldenGateUpdateCore;
const config = scope.GoldenGateRelease;
const endpoint = `https://api.github.com/repos/${config.repository}/releases/latest`;
let checks = 0;
function check(value, description) { assert.ok(value, description); checks++; }
function rejected(action) { assert.throws(action); checks++; }
function harness(overrides = {}) {
  const store = new Map(overrides.store || []);
  let time = 1700000000000, auto = false, connected = true, requests = 0, notifications = 0;
  let reply = { status: 200, url: endpoint, text: JSON.stringify({ tag_name: "v9.0.0", draft: false, prerelease: false }) };
  let transport = async () => reply;
  const checker = create({ config, get: (key, fallback) => store.get(key) ?? fallback, put: (key, value) => store.set(key, value),
    request: url => { check(url === endpoint, "Only the pinned repository endpoint is requested"); requests++; return transport(); },
    enabled: () => auto, online: () => connected, now: () => time,
    notify: async () => { notifications++; return overrides.notifyResult ?? true; },
  });
  return { checker, store, get requests() { return requests; }, get notifications() { return notifications; },
    enable(value = true) { auto = value; }, offline() { connected = false; }, advance(ms = 31000) { time += ms; },
    reply(value) { reply = { ...reply, ...value }; }, transport(value) { transport = value; },
  };
}
check(compareVersions("v1.10.0", "1.9.9") > 0, "Numeric rather than lexical comparison");
check(compareVersions("1.0.0", "v1.0.0") === 0, "Version prefix normalized");
check(compareVersions("1.0.9", "1.1.0") < 0, "Older release comparison");
for (const invalid of ["1.0", "v1.2.3-beta.1", "1.02.3", "<script>", "1.2.3/../../evil", "1.2.99999999999999999999999"])
  rejected(() => compareVersions(invalid, "1.0.0"));
for (const data of [null, {}, { tag_name: "v1.0.0", draft: true, prerelease: false }, { tag_name: "v1.0.0", draft: false, prerelease: true }])
  rejected(() => releaseInfo(data, config));
const safe = releaseInfo({ tag_name: "v9.0.0", draft: false, prerelease: false, html_url: "https://evil.example/", body: "<script>evil()</script>" }, config);
check(safe.releaseUrl === `https://github.com/${config.repository}/releases/tag/v9.0.0`, "Remote URLs and markup ignored");
rejected(() => create({ config: { version: "1.0.0", repository: "../evil" } }));

const disabled = harness();
await disabled.checker.check({ automatic: true });
check(disabled.requests === 0, "Opt-out makes no automatic requests");
await disabled.checker.check();
check(disabled.requests === 1 && disabled.checker.state.available, "Manual check works while automatic checks are disabled");
check(disabled.notifications === 0, "Manual result does not open an unsolicited notification");
check(disabled.checker.state.latestVersion === "9.0.0", "New release version displayed");
await disabled.checker.check();
check(disabled.requests === 1 && disabled.checker.state.error.includes("30"), "Repeated manual requests are throttled");
check(disabled.checker.state.available, "A valid cached upgrade survives a temporary error");

const automatic = harness(); automatic.enable();
await automatic.checker.check({ automatic: true });
check(automatic.requests === 1 && automatic.notifications === 1, "Automatic new release notification");
await automatic.checker.check({ automatic: true });
check(automatic.requests === 1, "Daily automatic throttle");
automatic.advance(86400000);
await automatic.checker.check({ automatic: true });
check(automatic.requests === 2 && automatic.notifications === 1, "Same version is not notified twice");
const restarted = harness({ store: automatic.store }); restarted.enable();
restarted.advance(86400000);
await restarted.checker.check({ automatic: true });
check(restarted.requests === 0 && restarted.checker.state.available, "Cache and daily throttle survive restart");
const closedWindow = harness({ notifyResult: false }); closedWindow.enable();
await closedWindow.checker.check({ automatic: true });
check(!closedWindow.store.has("last-notified"), "Unshown notification is not marked delivered");

const offline = harness(); offline.offline();
await offline.checker.check();
check(offline.requests === 0 && offline.checker.state.error.includes("offline"), "Offline manual failure without HTTP request");
const noRelease = harness(); noRelease.reply({ status: 404 });
await noRelease.checker.check();
check(noRelease.checker.state.phase === "no-release" && !noRelease.checker.state.available, "No published release handled");
for (const tag of ["v1.0.0", "v" + config.version]) {
  const current = harness(); current.reply({ text: JSON.stringify({ tag_name: tag, draft: false, prerelease: false }) });
  await current.checker.check();
  check(current.checker.state.phase === "current" && !current.checker.state.available, "No downgrade or same-version upgrade offered");
}
for (const response of [{ status: 403 }, { status: 429 }, { status: 500 }, { text: "not JSON" }, { text: " ".repeat(1024 * 1024 + 1) },
  { url: "http://api.github.com/" }, { text: JSON.stringify({ tag_name: "v9.0.0-beta", draft: false, prerelease: false }) }]) {
  const invalid = harness(); invalid.reply(response);
  await invalid.checker.check();
  check(invalid.checker.state.phase === "error" && !invalid.checker.state.available, "Invalid response safely rejected");
}
const failed = harness(); failed.enable(); failed.transport(async () => { throw new Error("timeout"); });
await failed.checker.check({ automatic: true });
await failed.checker.check({ automatic: true });
check(failed.requests === 1 && failed.checker.state.phase === "error", "Failed automatic checks are also throttled");

const concurrent = harness(); let complete;
concurrent.transport(() => new Promise(resolve => { complete = resolve; }));
const first = concurrent.checker.check(), second = concurrent.checker.check();
check(first === second, "Concurrent checks share a single request");
await Promise.resolve();
complete({ status: 200, url: endpoint, text: JSON.stringify({ tag_name: "v9.0.0", draft: false, prerelease: false }) });
await first;
check(concurrent.requests === 1, "Only one concurrent request sent");

const destroyed = harness(); let finish;
destroyed.transport(() => new Promise(resolve => { finish = resolve; }));
const pending = destroyed.checker.check(); await Promise.resolve(); destroyed.checker.destroy();
finish({ status: 200, url: endpoint, text: JSON.stringify({ tag_name: "v9.0.0", draft: false, prerelease: false }) });
await pending;
check(!destroyed.store.has("release"), "Shutdown suppresses late results");
const observer = harness(); let events = 0;
const unsubscribe = observer.checker.subscribe(() => { events++; });
await observer.checker.check(); unsubscribe(); const before = events;
observer.advance(); await observer.checker.check();
check(events === before && before === 2, "Settings listeners unsubscribe cleanly");
console.log(`PASS: ${checks} update checks; no network calls, personal profiles, or external writes.`);
