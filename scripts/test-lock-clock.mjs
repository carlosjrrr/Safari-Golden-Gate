// Pure/unit coverage: never change the actual OS clock, zone or user profile.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { clockSnapshot } from "../chrome/golden-gate/content/GoldenGateLockClock.sys.mjs";

const originalZone = process.env.TZ;
try {
  process.env.TZ = "UTC";
  assert.deepEqual(clockSnapshot(new Date("2026-12-04T09:41:00Z")), {
    time: "09:41", date: "sexta-feira, 4 de dezembro", day: "2026-12-04", epoch: 1796377260000,
  });
  assert.equal(clockSnapshot(new Date("2026-12-04T23:59:59Z")).time, "23:59");
  assert.equal(clockSnapshot(new Date("2026-12-05T00:00:00Z")).day, "2026-12-05");
  assert.equal(clockSnapshot(new Date("2024-02-29T12:00:00Z")).date, "quinta-feira, 29 de fevereiro");
  const instant = new Date("2026-12-04T09:41:00Z");
  process.env.TZ = "America/Sao_Paulo";
  assert.equal(clockSnapshot(instant).time, "06:41");
  process.env.TZ = "Asia/Tokyo";
  assert.equal(clockSnapshot(instant).time, "18:41");
  process.env.TZ = "America/New_York";
  assert.equal(clockSnapshot(new Date("2026-03-08T06:59:59Z")).time, "01:59");
  assert.equal(clockSnapshot(new Date("2026-03-08T07:00:00Z")).time, "03:00");
  process.env.TZ = "UTC";
  const timers = new Map();
  let timerID = 0, computerTime = Date.parse("2026-12-04T09:41:00Z");
  const time = { textContent: "", dataset: {} }, date = { textContent: "" };
  const source = fs.readFileSync(new URL("../chrome/golden-gate/content/GoldenGateHomeChild.sys.mjs", import.meta.url), "utf8")
    .replace(/^import .*;\r?\n/m, "").replace("export class GoldenGateHomeChild", "class GoldenGateHomeChild");
  const sandbox = {
    JSWindowActorChild: class {},
    clockSnapshot: () => clockSnapshot(new Date(computerTime)),
  };
  vm.createContext(sandbox);
  vm.runInContext(source + "\nglobalThis.TestActor = GoldenGateHomeChild;", sandbox);
  const actor = new sandbox.TestActor();
  let paints = 0;
  actor.paintClockMasks = () => { paints++; }; // Geometry is covered in the native browser test.
  actor.state = { layout: "lock-screen" };
  actor.document = { hidden: false, getElementById: id => id === "gg-lock-time" ? time : date };
  actor.contentWindow = {
    setTimeout(fn, ms) { assert.equal(ms, 1000); timers.set(++timerID, fn); return timerID; },
    clearTimeout(id) { timers.delete(id); },
  };
  const tick = () => { const [id, fn] = timers.entries().next().value; timers.delete(id); fn(); };
  actor.updateClock();
  assert.equal(time.textContent, "09:41");assert.equal(timers.size, 1);
  assert.equal(paints, 1);
  computerTime += 1000;tick();
  assert.equal(paints, 1, "Unchanged minute/date never forces clock layout or canvas work");
  computerTime = Date.parse("2026-12-04T08:02:00Z");tick();
  assert.equal(time.textContent, "08:02", "Backward system-clock edits are read, not counted");
  assert.equal(paints, 2, "Changed minute repaints the clock");
  computerTime = Date.parse("2026-12-05T00:00:00Z");tick();
  assert.equal(date.dateTime, "2026-12-05");assert.equal(time.textContent, "00:00");
  actor.document.hidden = true;actor.handleEvent({ type: "visibilitychange" });
  assert.equal(timers.size, 0, "Hidden tabs do not keep polling");
  computerTime += 12 * 60 * 60 * 1000;
  actor.document.hidden = false;actor.handleEvent({ type: "visibilitychange" });
  assert.equal(time.textContent, "12:00", "Visible/woken tabs synchronize immediately");
  process.env.TZ = "America/Sao_Paulo";tick();
  assert.equal(time.textContent, "09:00", "A timezone change is picked up on the next tick");
  actor.handleEvent({ type: "focus" });assert.equal(timers.size, 1, "Focus never duplicates the timer");
  actor.handleEvent({ type: "pagehide" });assert.equal(timers.size, 0);
  actor.updateClock();actor.state.layout = "safari";tick();assert.equal(timers.size, 0);
  actor.state.layout = "lock-screen";actor.updateClock();actor.didDestroy();assert.equal(timers.size, 0);
  let formats = 0;
  const NativeDateTimeFormat = Intl.DateTimeFormat;
  try {
    Intl.DateTimeFormat = class extends NativeDateTimeFormat { constructor(...args) { super(...args); formats++; } };
    for (let seconds = 0; seconds < 60; seconds++) clockSnapshot(new Date(2027, 0, 2, 12, 0, seconds));
    assert.equal(formats, 1, "Date label formatter is not recreated every second");
    clockSnapshot(new Date(2027, 0, 3));assert.equal(formats, 2, "Midnight refreshes the label");
    assert.match(clockSnapshot(new Date(2027, 0, 3), "en-US").date, /January/);
    assert.equal(formats, 3, "Locale changes refresh the label");
  } finally { Intl.DateTimeFormat = NativeDateTimeFormat; }
  console.log("PASS local clock, midnight, leap day, forward/backward edits, live timezone/DST, visibility/wake, timer cleanup and bounded date/mask work.");
} finally {
  if (originalZone === undefined) delete process.env.TZ;
  else process.env.TZ = originalZone;
}
