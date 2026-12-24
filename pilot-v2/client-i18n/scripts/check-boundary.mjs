import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const adapter = "src/adapters/IntlMessageFormatAdapter.ts";
const packages = ["intl-messageformat", "@formatjs/icu-messageformat-parser", "@formatjs/icu-skeleton-parser", "@formatjs/fast-memoize"];

function references(source, filename) {
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
  const found = [];
  function visit(node) {
    if (ts.isStringLiteralLike(node) && packages.some((name) => node.text === name || node.text.startsWith(`${name}/`))) {
      found.push(tree.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return found;
}

async function sources(directory) {
  const entries = await readdir(path.join(root, directory), { withFileTypes: true });
  const files = await Promise.all(entries.map((entry) => entry.isDirectory()
    ? sources(`${directory}/${entry.name}`)
    : Promise.resolve(/\.[cm]?[jt]sx?$/.test(entry.name) ? [`${directory}/${entry.name}`] : [])));
  return files.flat();
}

for (const probe of [
  "import x from 'intl-messageformat';", "export {x} from 'intl-messageformat';",
  "type X = import('intl-messageformat').IntlMessageFormat;", "const x = require('intl-messageformat');",
  "const x = await import('intl-messageformat');", "const id = `intl-messageformat`;",
]) assert.ok(references(probe, "probe.ts").length > 0, "Boundary must detect forbidden package references");

const files = [...await sources("src"), ...await sources("test")];
assert.ok(files.length > 1 && files.includes(adapter), "Boundary must inspect the real adapter and port");
let adapterReferences = 0;
for (const filename of files) {
  const hits = references(await readFile(path.join(root, filename), "utf8"), filename);
  if (filename === adapter) adapterReferences = hits.length;
  else assert.equal(hits.length, 0, `${filename}:${hits.join(",")}: formatter library is adapter-owned`);
}
assert.ok(adapterReferences > 0, "Adapter must use the production formatter package");
console.log(`Adapter boundary PASS: ${files.length} source/test files and six forbidden-import probes`);
