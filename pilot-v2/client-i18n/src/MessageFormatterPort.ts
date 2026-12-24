export type MessageLocale = "ru-RU" | "en-US";
export type MessageArgument = string | number;
export type MessageArguments = Readonly<Record<string, MessageArgument>>;

export interface MessageDefinition {
  readonly kind: "icu" | "literal";
  readonly value: string;
}

export type MessageBundle = Readonly<Record<MessageLocale, Readonly<Record<string, MessageDefinition>>>>;

export type FormatterError =
  | "MISSING_MESSAGE"
  | "MISSING_ARGUMENT"
  | "INVALID_ARGUMENT"
  | "KEY_SET_MISMATCH"
  | "INVALID_PATTERN";

export type BundleValidationResult =
  | { readonly status: "valid" }
  | { readonly status: "rejected"; readonly error: FormatterError };

export type MessageFormattingResult =
  | { readonly status: "formatted"; readonly value: string }
  | { readonly status: "rejected"; readonly error: FormatterError };

/** Presentation-only port: no package objects, parsing artifacts or game-rule types. */
export interface MessageFormatterPort {
  validate(bundle: MessageBundle): BundleValidationResult;
  format(
    bundle: MessageBundle,
    locale: MessageLocale,
    key: string,
    arguments_: MessageArguments,
  ): MessageFormattingResult;
}
