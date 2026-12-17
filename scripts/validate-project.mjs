/** Read-only release checks. Run with Node.js: node scripts/validate-project.mjs */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const relative = file => path.relative(root, file).split(path.sep).join("/");
const visited = new Set();
const problems = new Set();
const manifest = path.join(root, "chrome/golden-gate/chrome.manifest");
const roots = [
  "chrome/userChrome.css", "chrome/userContent.css",
  "chrome/golden-gate/content/bootstrap.js", "chrome/golden-gate/content/settings.xhtml",
  "configuration/firefox.cfg", "configuration/autoconfig.js", "configuration/user.js",
  "configuration/install-settings-windows.ps1", "README.md", "LICENSE", "CHANGELOG.md", "RELEASE_CHECKLIST.md",
];

function resolveReference(from, value) {
  value = value.trim();
  if (value.startsWith("chrome://golden-gate/content/")) {
    value = path.join("chrome/golden-gate/content", value.slice("chrome://golden-gate/content/".length));
    from = path.join(root, "root-placeholder");
  } else if (/^(?:[a-z][a-z\d+.-]*:|#|\/|\$|var\()/i.test(value)) return null;
  value = value.split(/[?#]/, 1)[0];
  if (!value) return null;
  const target = path.resolve(path.dirname(from), decodeURIComponent(value));
  if (target !== root && !target.startsWith(root + path.sep)) {
    problems.add(`Reference escapes project: ${relative(from)} -> ${value}`);
    return null;
  }
  return target;
}

function visit(file, from = null) {
  if (!fs.existsSync(file)) {
    problems.add(`Missing file: ${relative(file)}${from ? ` (from ${relative(from)})` : ""}`);
    return;
  }
  if (!fs.statSync(file).isFile() || visited.has(file)) return;
  visited.add(file);
  if (!/\.(?:css|js|mjs|xhtml|html|xml|svg|md|cfg|ps1)$/i.test(file)) return;
  let text = fs.readFileSync(file, "utf8");
  if (/\.(?:css|js|mjs)$/i.test(file)) text = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const references = [];
  if (/\.css$/i.test(file)) {
    for (const match of text.matchAll(/@import\s+["']([^"']+)["']|url\(\s*["']?([^\s"')]+)["']?\s*\)/g)) references.push(match[1] || match[2]);
  }
  if (/\.(?:xhtml|html|xml|svg|md)$/i.test(file)) {
    for (const match of text.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/g)) references.push(match[1]);
  }
  if (/\.md$/i.test(file)) {
    for (const match of text.matchAll(/\]\(([^\s)]+)\)/g)) if (/\.md(?:#.*)?$/i.test(match[1])) references.push(match[1]);
  }
  if (/\.(?:js|mjs|cfg)$/i.test(file)) {
    for (const match of text.matchAll(/["'](chrome:\/\/golden-gate\/content\/[^"']+)["']/g)) references.push(match[1]);
  }
  for (const reference of references) {
    const target = resolveReference(file, reference);
    if (target) visit(target, file);
  }
}

for (const entry of roots) visit(path.join(root, entry));
if (!fs.existsSync(manifest) || !/^content\s+golden-gate\s+content\//m.test(fs.readFileSync(manifest, "utf8"))) problems.add("Missing or invalid Golden Gate chrome manifest");
else visited.add(manifest);

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    // Generated packages and the independent video-authoring project are not
    // Firefox runtime sources. The motion project has its own lint/type checks.
    if (directory === root && entry.isDirectory() && [".git", "dist", "safox-motion"].includes(entry.name)) return [];
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });
}
const chromeFiles = walk(path.join(root, "chrome"));
const unused = chromeFiles.filter(file => !visited.has(file) && path.basename(file) !== ".gitignore");
for (const file of walk(root)) {
  const name = relative(file);
  if (name.startsWith(".git/") || name.startsWith("dist/")) continue;
  if (/\.(?:dmg|bak|backup|tmp|log)$/i.test(name) || path.basename(name) === ".golden-gate-session.json") problems.add(`Development/backup artifact in project: ${name}`);
  if (/\.(?:js|cfg)$/i.test(name)) {
    try { new vm.Script(fs.readFileSync(file, "utf8"), { filename: name }); }
    catch (error) { problems.add(`JavaScript syntax: ${name}: ${error.message}`); }
  }
  if (/\.mjs$/i.test(name)) {
    // Parse Firefox ES modules without executing their privileged imports.
    try { execFileSync(process.execPath, ["--check", file], { stdio: "pipe", windowsHide: true }); }
    catch (error) { problems.add(`Module syntax: ${name}: ${error.stderr?.toString() || error.message}`); }
  }
  if (/\.(?:css|js|mjs|xhtml|cfg|ps1)$/i.test(name)) {
    const source = fs.readFileSync(file, "utf8");
    if (/[A-Z]:[\\/]Users[\\/][^\\/\s"']+[\\/]/i.test(source)) problems.add(`Personal machine path in distributable: ${name}`);
  }
}
const settings = fs.readFileSync(path.join(root, "chrome/golden-gate/content/settings.js"), "utf8");
for (const id of ["sf-pro", "follow-firefox-appearance", "controls-27"]) if (!settings.includes(`"${id}"`)) problems.add(`Settings control missing: ${id}`);
for (const entry of ["LICENSE", "README.md"]) if (!fs.statSync(path.join(root, entry)).size) problems.add(`Empty required file: ${entry}`);
const version = /version:\s*"(\d+\.\d+\.\d+)"/.exec(fs.readFileSync(path.join(root, "chrome/golden-gate/content/release.js"), "utf8"))?.[1];
if (!version) problems.add("Missing runtime release version");
else {
  const installer = fs.readFileSync(path.join(root, "installer/Installer.cs"), "utf8");
  const windowsManifest = fs.readFileSync(path.join(root, "installer/app.manifest"), "utf8");
  if (!installer.includes(`AssemblyVersion("${version}.0")`)) problems.add("Installer assembly version differs from theme");
  if (!windowsManifest.includes(`assemblyIdentity version="${version}.0"`)) problems.add("Windows manifest version differs from theme");
  const manualVersion = /^# (?:Safari|Safox) Golden Gate (\d+\.\d+\.\d+)/.exec(fs.readFileSync(path.join(root, "installer/MANUAL-INSTALL.md"), "utf8"))?.[1];
  if (manualVersion !== version) problems.add("Manual package version differs from theme");
}

console.log(`Checked ${visited.size} reachable files (${chromeFiles.length} chrome files).`);
for (const file of unused) console.log(`UNREACHABLE ${relative(file)}`);
for (const problem of problems) console.error(`ERROR ${problem}`);
if (!problems.size && !unused.length) console.log("PASS: references and JavaScript syntax valid; no unreachable chrome files, personal paths, or release artifacts.");
process.exitCode = problems.size || unused.length ? 1 : 0;
