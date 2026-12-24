import assert from "node:assert/strict";
assert.equal(Number(process.versions.node.split(".")[0]), 24, "client-i18n verification requires Node 24");
assert.ok(Intl.PluralRules.supportedLocalesOf(["ru-RU", "en-US"]).length === 2, "RU/EN ICU data is required");
console.log(`Runtime PASS: Node ${process.versions.node}, ICU ${process.versions.icu}`);
