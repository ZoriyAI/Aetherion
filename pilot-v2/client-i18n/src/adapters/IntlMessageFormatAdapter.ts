import IntlMessageFormat from "intl-messageformat";
import { TYPE } from "@formatjs/icu-messageformat-parser";
import type {
  BundleValidationResult,
  FormatterError,
  MessageArguments,
  MessageBundle,
  MessageFormatterPort,
  MessageFormattingResult,
  MessageLocale,
} from "../MessageFormatterPort.js";

type MessageAst = ReturnType<IntlMessageFormat["getAst"]>;
const locales: readonly MessageLocale[] = ["ru-RU", "en-US"];

/** The sole owner of the FormatJS dependency; ICU values remain opaque presentation data. */
export class IntlMessageFormatAdapter implements MessageFormatterPort {
  validate(bundle: MessageBundle): BundleValidationResult {
    if (!this.sameKeySets(bundle)) return { status: "rejected", error: "KEY_SET_MISMATCH" };
    try {
      for (const locale of locales) {
        for (const message of Object.values(bundle[locale])) {
          if (typeof message.value !== "string") return { status: "rejected", error: "INVALID_PATTERN" };
          if (message.kind === "icu") this.formatter(message.value, locale);
          else if (message.kind !== "literal") return { status: "rejected", error: "INVALID_PATTERN" };
        }
      }
      return { status: "valid" };
    } catch {
      return { status: "rejected", error: "INVALID_PATTERN" };
    }
  }

  format(bundle: MessageBundle, locale: MessageLocale, key: string, arguments_: MessageArguments): MessageFormattingResult {
    const validation = this.validate(bundle);
    if (validation.status === "rejected") return validation;
    if (!locales.includes(locale)) return { status: "rejected", error: "INVALID_ARGUMENT" };
    if (!Object.hasOwn(bundle[locale], key)) return { status: "rejected", error: "MISSING_MESSAGE" };
    const message = bundle[locale][key]!;
    if (message.kind === "literal") return { status: "formatted", value: message.value };
    try {
      const formatter = this.formatter(message.value, locale);
      const error = this.validateArguments(formatter.getAst(), arguments_);
      if (error !== undefined) return { status: "rejected", error };
      const value = formatter.format({ ...arguments_ });
      return typeof value === "string"
        ? { status: "formatted", value }
        : { status: "rejected", error: "INVALID_ARGUMENT" };
    } catch {
      return { status: "rejected", error: "INVALID_ARGUMENT" };
    }
  }

  private formatter(pattern: string, locale: MessageLocale): IntlMessageFormat {
    return new IntlMessageFormat(pattern, locale, undefined, { ignoreTag: true });
  }

  private sameKeySets(bundle: MessageBundle): boolean {
    const declaredLocales = Object.keys(bundle).toSorted();
    const requiredLocales = [...locales].toSorted();
    if (declaredLocales.length !== requiredLocales.length ||
      declaredLocales.some((locale, index) => locale !== requiredLocales[index])) return false;
    if (locales.some((locale) => typeof bundle[locale] !== "object" || bundle[locale] === null)) return false;
    const first = Object.keys(bundle["ru-RU"]).toSorted();
    const second = Object.keys(bundle["en-US"]).toSorted();
    return first.length === second.length && first.every((key, index) => key === second[index]);
  }

  private validateArguments(ast: MessageAst, arguments_: MessageArguments): FormatterError | undefined {
    for (const element of ast) {
      if (element.type === TYPE.literal || element.type === TYPE.pound) continue;
      if (!Object.hasOwn(arguments_, element.value)) return "MISSING_ARGUMENT";
      const value = arguments_[element.value];
      if (typeof value !== "string" && typeof value !== "number") return "INVALID_ARGUMENT";
      if (typeof value === "number" && !Number.isSafeInteger(value)) return "INVALID_ARGUMENT";
      if ([TYPE.number, TYPE.date, TYPE.time, TYPE.plural].includes(element.type) && typeof value !== "number") return "INVALID_ARGUMENT";
      if (element.type === TYPE.select && typeof value !== "string") return "INVALID_ARGUMENT";
      if (element.type === TYPE.select || element.type === TYPE.plural) {
        for (const option of Object.values(element.options)) {
          const error = this.validateArguments(option.value, arguments_);
          if (error !== undefined) return error;
        }
      }
    }
    return undefined;
  }
}
