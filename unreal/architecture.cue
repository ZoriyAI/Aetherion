package aetherion
project: "Aetherion"
purpose: "Native localization integration and verification only; not a game port"
cultures: ["en-US", "ru-RU"]
nativeCulture: "en-US"
modules: {
 AetherionLocalization: {type: "Runtime", dependencies: ["Core", "CoreUObject", "Engine"]}
 AetherionLocalizationEditor: {type: "Editor", dependencies: ["Core", "CoreUObject", "Engine", "UnrealEd", "Json", "AetherionLocalization"]}
}
tables: ["Common", "Lobby", "Combat", "SharedPhone"]
storage: {source: "../locales/canonical/ui.json", generatedTables: "Content/Localization/Tables", translations: "Content/Localization/Game", generatedBuild: ["Binaries", "Intermediate", "Saved"]}
