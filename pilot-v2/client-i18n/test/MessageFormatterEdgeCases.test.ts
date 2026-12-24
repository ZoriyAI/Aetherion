import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IntlMessageFormatAdapter } from "../src/adapters/IntlMessageFormatAdapter.js";
import type { MessageBundle, MessageArguments, MessageFormatterPort } from "../src/MessageFormatterPort.js";

const port: MessageFormatterPort = new IntlMessageFormatAdapter();
const bundle: MessageBundle = {
  "ru-RU": { count: { kind: "icu", value: "{count, plural, one{# ход} other{# ходов}}" } },
  "en-US": { count: { kind: "icu", value: "{count, plural, one{# turn} other{# turns}}" } },
};

describe("MessageFormatter adapter edge cases", () => {
  for (const locale of ["ru-RU", "en-US"] as const) {
    for (const count of ["2", NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      it(`${locale} rejects noninteger or wrongly typed count ${count}`, () => {
        assert.deepEqual(port.format(bundle, locale, "count", { count }), {
          status: "rejected", error: "INVALID_ARGUMENT",
        });
      });
    }
  }
  it("missing arguments remain typed failures", () => {
    assert.deepEqual(port.format(bundle, "ru-RU", "count", {}), { status: "rejected", error: "MISSING_ARGUMENT" });
  });
  it("invalid ICU pattern is an explicit bundle failure", () => {
    const invalid: MessageBundle = {
      "ru-RU": { count: { kind: "icu", value: "{count" } },
      "en-US": bundle["en-US"],
    };
    assert.deepEqual(port.validate(invalid), { status: "rejected", error: "INVALID_PATTERN" });
  });
  it("checks required variables from unvisited select branches", () => {
    const value = "{choice, select, one{Visible} other{{hidden}}}";
    const nested: MessageBundle = {
      "ru-RU": { count: { kind: "icu", value } }, "en-US": { count: { kind: "icu", value } },
    };
    assert.deepEqual(port.format(nested, "ru-RU", "count", { choice: "one" }), {
      status: "rejected", error: "MISSING_ARGUMENT",
    });
  });
  it("checks select argument type before the formatter can coerce it", () => {
    const value = "{choice, select, one{Visible} other{Other}}";
    const select: MessageBundle = {
      "ru-RU": { count: { kind: "icu", value } }, "en-US": { count: { kind: "icu", value } },
    };
    const arguments_: MessageArguments = { choice: 1 };
    assert.deepEqual(port.format(select, "ru-RU", "count", arguments_), { status: "rejected", error: "INVALID_ARGUMENT" });
  });
  it("does not equate distinct key arrays containing a separator character", () => {
    const literal = { kind: "literal", value: "x" } as const;
    const mismatched: MessageBundle = {
      "ru-RU": { a: literal, b: literal }, "en-US": { "a\0b": literal },
    };
    assert.deepEqual(port.validate(mismatched), { status: "rejected", error: "KEY_SET_MISMATCH" });
  });
});
