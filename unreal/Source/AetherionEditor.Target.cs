using UnrealBuildTool;
public class AetherionEditorTarget : TargetRules
{
 public AetherionEditorTarget(TargetInfo Target) : base(Target)
 {
  Type = TargetType.Editor;
  DefaultBuildSettings = BuildSettingsVersion.Latest;
  IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
  ExtraModuleNames.AddRange(new[] {"AetherionLocalization", "AetherionLocalizationEditor", "AetherionTable"});
 }
}
