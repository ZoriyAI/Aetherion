import assert from "node:assert/strict";
import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { init } from "license-checker-rseidelsohn";

const root = fileURLToPath(new URL("../", import.meta.url));
const policy = JSON.parse(await readFile(new URL("../../licenses/policy.json", import.meta.url), "utf8"));
const lock = JSON.parse(await readFile(path.join(root, "package-lock.json"), "utf8"));
const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const expected = Object.entries(lock.packages).filter(([location, entry]) => location && !entry.dev && !entry.devOptional);
assert.ok(expected.length > 0, "A production dependency tree must be present");
const expectedIds = new Set(await Promise.all(expected.map(async ([location, entry]) => {
  const installed = JSON.parse(await readFile(path.join(root, location, "package.json"), "utf8"));
  assert.equal(installed.version, entry.version, `${location}: installed version differs from lock`);
  assert.equal(installed.license, entry.license, `${location}: installed license differs from lock`);
  assert.ok(entry.integrity && entry.resolved, `${location}: missing package provenance`);
  return `${installed.name}@${installed.version}`;
})));

const packages = await new Promise((resolve, reject) => init({
  start: root, production: true, unknown: true,
  customFormat: { licenseText: "", copyright: "", licenseFile: "", repository: "" },
}, (error, result) => error ? reject(error) : resolve(result)));
const scanned = Object.entries(packages).filter(([id]) => id !== `${manifest.name}@${manifest.version}`);
assert.deepEqual(scanned.map(([id]) => id).sort(), [...expectedIds].sort(), "Scanner must cover every locked production package");

const notices = ["AETHERION client-i18n: third-party production dependency notices", ""];
const inventory = [];
for (const [id, info] of scanned) {
  assert.ok(typeof info.licenses === "string" && policy.allowedLicenses.includes(info.licenses), `${id}: unapproved license ${info.licenses}`);
  assert.ok(info.licenseFile && info.licenseText?.trim(), `${id}: actual license text is required`);
  const originalLicense = await readFile(info.licenseFile, "utf8");
  assert.ok(originalLicense.trim(), `${id}: empty license file`);
  const extraNoticeFiles = (await readdir(info.path)).filter((name) => /^(notice|copying|copyright)(\.|$)/i.test(name)).sort();
  const extraNotices = await Promise.all(extraNoticeFiles.map(async (name) =>
    `${name}\n${await readFile(path.join(info.path, name), "utf8")}`));
  notices.push(`=== ${id} ===`, `License: ${info.licenses}`, `Source: ${info.repository || "See package metadata"}`,
    `Attribution: ${info.copyright || "Included verbatim in the license below"}`, "", originalLicense, ...extraNotices, "");
  inventory.push({ id, license: info.licenses, licenseFile: path.relative(root, info.licenseFile),
    copyright: info.copyright || null, repository: info.repository || null, additionalNotices: extraNoticeFiles });
}
const output = path.join(root, "build");
await mkdir(output, { recursive: true });
await writeFile(path.join(output, "THIRD-PARTY-NOTICES.txt"), notices.join("\n"));
await writeFile(path.join(output, "production-licenses.json"), JSON.stringify(inventory, null, 2) + "\n");
console.log(`License gate PASS: ${inventory.length} production packages; build/THIRD-PARTY-NOTICES.txt generated`);
