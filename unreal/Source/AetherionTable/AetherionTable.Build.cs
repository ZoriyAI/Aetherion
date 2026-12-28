using UnrealBuildTool;
public class AetherionTable : ModuleRules
{
 public AetherionTable(ReadOnlyTargetRules Target) : base(Target)
 {
  PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
  PublicDependencyModuleNames.AddRange(new[] {"Core", "CoreUObject", "Engine", "UMG", "AetherionLocalization"});
  PrivateDependencyModuleNames.AddRange(new[] {"Slate", "SlateCore", "InputCore", "HTTP", "Json"});
 }
}
