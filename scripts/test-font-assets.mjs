// Validate original OpenType family names and weights without installing fonts.
import fs from "node:fs";
import assert from "node:assert/strict";
const faces = { Light: 300, Semibold: 600, Bold: 700, Heavy: 800 };
let checked = 0;
for (const [face, weight] of Object.entries(faces)) {
  for (const italic of [false, true]) {
    const name = `SF-Pro-Text-${face}${italic ? "Italic" : ""}.otf`;
    const font = fs.readFileSync(new URL(`../installer/fonts/${name}`, import.meta.url));
    assert.equal(font.toString("ascii", 0, 4), "OTTO", name);
    const tables = new Map();
    for (let i = 0; i < font.readUInt16BE(4); i++) {
      const entry = 12 + i * 16;
      const offset = font.readUInt32BE(entry + 8), length = font.readUInt32BE(entry + 12);
      assert.ok(offset + length <= font.length, `${name}: invalid table bounds`);
      tables.set(font.toString("ascii", entry, entry + 4), font.subarray(offset, offset + length));
    }
    const os2 = tables.get("OS/2");
    assert.equal(os2.readUInt16BE(4), weight, `${name}: incorrect weight`);
    assert.equal(Boolean(os2.readUInt16BE(62) & 1), italic, `${name}: incorrect italic style`);
    const names = tables.get("name"), strings = names.readUInt16BE(4);
    let family = "";
    for (let i = 0; i < names.readUInt16BE(2); i++) {
      const entry = 6 + i * 12;
      if (names.readUInt16BE(entry) !== 3 || ![1, 16].includes(names.readUInt16BE(entry + 6))) continue;
      const length = names.readUInt16BE(entry + 8), offset = strings + names.readUInt16BE(entry + 10);
      const text = Buffer.from(names.subarray(offset, offset + length));
      family += text.swap16().toString("utf16le") + " ";
    }
    assert.match(family, /SF Pro Text/, `${name}: incorrect family`);
    checked++;
  }
}
const license = fs.readFileSync(new URL("../installer/fonts/SF-Pro-License.rtf", import.meta.url), "utf8");
assert.ok(license.startsWith("{\\rtf"), "Original font license is not readable RTF");
console.log(`PASS: ${checked} original SF Pro Text faces match their names, weights, and styles; original license readable.`);
