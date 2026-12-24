# Client MessageFormatterPort

A presentation-only TypeScript port and its FormatJS adapter for Node 24. All public types are defined in `src/MessageFormatterPort.ts`; only `src/adapters/IntlMessageFormatAdapter.ts` imports formatter/parser packages. No game mechanic depends on message text.

`IntlMessageFormatAdapter.validate(bundle)` checks equal key sets for the required `ru-RU` and `en-US` bundles and validates authored ICU patterns. `format(bundle, locale, key, arguments)` returns a typed formatted/rejected result. Literal definitions pass unchanged. ICU argument values are never reparsed as templates. Missing keys/variables and invalid numeric/select argument types are explicit failures. Numeric values must be safe integers, matching the shared contract's integer quantities.

The contract test reads `../contracts/message-formatter.contract.json` directly. Kotlin and TypeScript consume that same file; there is no copied client fixture. The shared vectors cover RU 1/2/5 ход, EN plurals, nested gender/case select, variables, literal strings and missing-key/argument failures in both locales.

## CI

Run with Node 24 and npm 11 or newer:

```sh
cd pilot-v2/client-i18n
npm ci --ignore-scripts --no-fund
npm run check
npm audit --omit=dev
```

`npm run check` verifies the Node/ICU runtime, runs `tsc --noEmit`, compiles, executes the shared port-contract and edge tests, checks the adapter boundary through the TypeScript AST and runs the production license gate. CI needs the shared `pilot-v2/contracts/message-formatter.contract.json` file beside this module.


## Dependencies and notices

Every direct dependency has an exact version in `package.json`; `package-lock.json` records the resolved production/development graph and integrity. TypeScript 6.0.3 is intentional: the boundary checker uses its classic Compiler API. TypeScript 7.1.2's root entrypoint exposes version metadata, so it cannot be substituted without migrating the checker to its separate AST API.

`npm run check:licenses` uses the pinned license checker, verifies complete coverage against all production entries in the lockfile and checks actual installed versions/license metadata. Unknown, guessed, unapproved or missing license evidence fails the gate. The owner-approved SPDX identifiers are centralized in `../licenses/policy.json`; compound expressions require explicit review rather than guessed acceptance.

The gate reads actual package license/notice files and writes:

- `build/THIRD-PARTY-NOTICES.txt`: verbatim licenses, copyrights and additional notices for every production dependency.
- `build/production-licenses.json`: exact identities, SPDX identifiers and attribution sources.

The client distribution must include `THIRD-PARTY-NOTICES.txt` with its shipped artifacts. `build/` and `node_modules/` are excluded by this module's `.gitignore`; reports and installed dependencies are regenerated in CI.

Verified production graph:

| Package | Exact version | Actual license |
|---|---|---|
| intl-messageformat | 13.0.0 | BSD-3-Clause, Oath Inc. |
| @formatjs/icu-messageformat-parser | 3.5.23 | MIT, FormatJS |
| @formatjs/icu-skeleton-parser | 2.1.13 | MIT, FormatJS |
| @formatjs/fast-memoize | 3.1.8 | MIT, FormatJS |
