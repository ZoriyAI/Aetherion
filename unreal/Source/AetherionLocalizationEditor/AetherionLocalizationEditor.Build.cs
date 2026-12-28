using UnrealBuildTool;
public class AetherionLocalizationEditor : ModuleRules
{
 public AetherionLocalizationEditor(ReadOnlyTargetRules Target) : base(Target)
 {
  PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
  PublicDependencyModuleNames.AddRange(new[] {"Core", "CoreUObject", "Engine", "UnrealEd", "Json", "AetherionLocalization", "AetherionTable", "HTTP"});
 }
}
