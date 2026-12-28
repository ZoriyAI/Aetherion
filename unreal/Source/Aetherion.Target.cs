using UnrealBuildTool;
public class AetherionTarget : TargetRules
{
 public AetherionTarget(TargetInfo Target) : base(Target)
 {
  Type = TargetType.Game;
  DefaultBuildSettings = BuildSettingsVersion.Latest;
  IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
  ExtraModuleNames.Add("AetherionLocalization");
  ExtraModuleNames.Add("AetherionTable");
 }
}
