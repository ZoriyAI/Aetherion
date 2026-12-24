import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { IntlMessageFormatAdapter } from "../src/adapters/IntlMessageFormatAdapter.js";
import type {
  FormatterError,
  MessageArguments,
  MessageBundle,
  MessageFormatterPort,
  MessageLocale,
} from "../src/MessageFormatterPort.js";

interface FormatCase {
  readonly id: string;
  readonly locale: MessageLocale;
  readonly key: string;
  readonly arguments: MessageArguments;
  readonly expected?: string;
  readonly error?: FormatterError;
}

interface SharedContract {
  readonly schemaVersion: number;
  readonly locales: MessageLocale[];
  readonly messages: MessageBundle;
  readonly cases: FormatCase[];
  readonly invalidBundles: Array<{
    readonly id: string;
    readonly omit: { readonly locale: MessageLocale; readonly key: string };
    readonly error: FormatterError;
  }>;
}

const contract = JSON.parse(readFileSync(
  new URL("../../../contracts/message-formatter.contract.json", import.meta.url), "utf8",
)) as SharedContract;

/** A replacement adapter must run the identical shared Kotlin/TypeScript vectors. */
function messageFormatterPortContractTest(createPort: () => MessageFormatterPort): void {
  describe("MessageFormatterPortContractTest", () => {
    it("loads the authoritative shared contract and validates both locale key sets", () => {
      assert.equal(contract.schemaVersion, 1);
      assert.deepEqual(contract.locales.toSorted(), ["en-US", "ru-RU"]);
      assert.ok(contract.cases.length >= 28);
      assert.deepEqual(createPort().validate(contract.messages), { status: "valid" });
    });
    for (const vector of contract.cases) {
      it(vector.id, () => {
        const result = createPort().format(contract.messages, vector.locale, vector.key, vector.arguments);
        assert.deepEqual(result, vector.error === undefined
          ? { status: "formatted", value: vector.expected }
          : { status: "rejected", error: vector.error });
      });
    }
    for (const vector of contract.invalidBundles) {
      it(vector.id, () => {
        const altered = structuredClone(contract.messages);
        Reflect.deleteProperty(altered[vector.omit.locale], vector.omit.key);
        assert.deepEqual(createPort().validate(altered), { status: "rejected", error: vector.error });
      });
    }
  });
}

messageFormatterPortContractTest(() => new IntlMessageFormatAdapter());
