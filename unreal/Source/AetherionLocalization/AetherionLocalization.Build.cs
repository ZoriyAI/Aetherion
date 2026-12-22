using UnrealBuildTool;
public class AetherionLocalization : ModuleRules
{
 public AetherionLocalization(ReadOnlyTargetRules Target) : base(Target)
 {
  PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
  PublicDependencyModuleNames.AddRange(new[] {"Core", "CoreUObject", "Engine"});
 }
}
