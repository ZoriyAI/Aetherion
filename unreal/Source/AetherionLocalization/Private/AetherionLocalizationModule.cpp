#include "Modules/ModuleManager.h"
#include "Internationalization/StringTableRegistry.h"

class FAetherionLocalizationModule final : public IModuleInterface
{
public:
 virtual void StartupModule() override
 {
  LOCTABLE_FROMFILE_GAME("ST_UI_Common", "Aetherion.Common", "Localization/Tables/ST_UI_Common.csv");
  LOCTABLE_FROMFILE_GAME("ST_UI_Lobby", "Aetherion.Lobby", "Localization/Tables/ST_UI_Lobby.csv");
  LOCTABLE_FROMFILE_GAME("ST_UI_Combat", "Aetherion.Combat", "Localization/Tables/ST_UI_Combat.csv");
  LOCTABLE_FROMFILE_GAME("ST_UI_SharedPhone", "Aetherion.SharedPhone", "Localization/Tables/ST_UI_SharedPhone.csv");
 }
 virtual void ShutdownModule() override
 {
  for (const TCHAR* Id : {TEXT("ST_UI_Common"), TEXT("ST_UI_Lobby"), TEXT("ST_UI_Combat"), TEXT("ST_UI_SharedPhone")})
   FStringTableRegistry::Get().UnregisterStringTable(FName(Id));
 }
};
IMPLEMENT_PRIMARY_GAME_MODULE(FAetherionLocalizationModule, AetherionLocalization, "Aetherion");
