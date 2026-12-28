#include "AetherionTransportProbeCommandlet.h"
#include "AetherionCampaignObserver.h"
#include "AetherionCampaignTransport.h"
#include "Engine/GameInstance.h"
#include "HttpModule.h"
#include "HttpManager.h"
#include "HAL/PlatformProcess.h"
#include "HAL/PlatformTime.h"
#include "Misc/Parse.h"
#include "Dom/JsonObject.h"
#include "Blueprint/WidgetTree.h"
#include "Components/VerticalBox.h"

UAetherionTransportProbeCommandlet::UAetherionTransportProbeCommandlet()
{
 IsClient = false; IsServer = false; IsEditor = true; LogToConsole = true;
}

int32 UAetherionTransportProbeCommandlet::Main(const FString& Params)
{
 FString Origin;
 if (!FParse::Value(*Params, TEXT("Origin="), Origin)) return 2;
 UGameInstance* Game = NewObject<UGameInstance>(GetTransientPackage());
 Game->AddToRoot();
 Game->Init();
 UAetherionCampaignTransport* Transport = Game->GetSubsystem<UAetherionCampaignTransport>();
 UAetherionCampaignObserver* Observer = Game->GetSubsystem<UAetherionCampaignObserver>();
 auto Wait = [Transport]()
 {
  const double Deadline = FPlatformTime::Seconds() + 525.0;
  do
  {
   FHttpModule::Get().GetHttpManager().Tick(.01f);
   FPlatformProcess::Sleep(.01f);
   if (!Transport->IsBusy()) return Transport->GetFault().IsEmpty();
  } while (FPlatformTime::Seconds() < Deadline);
  return false;
 };
 bool Pass = Transport && Observer;
 if (Pass)
 {
  Transport->Connect(Origin);
  Pass = Wait() && Transport->IsConnected();
  UE_LOG(LogTemp, Display, TEXT("AETHERION_PROBE connected=%s campaign=%s"),
   Pass ? TEXT("true") : TEXT("false"), Transport->HasCampaign() ? TEXT("true") : TEXT("false"));
 }
 if (Pass && FParse::Param(*Params, TEXT("Exercise")))
 {
  auto SaveSheet = [&]()
  {
   if (!Transport->CanBuildSheet()) return false;
   const FString Basis = Transport->GetSheetBasis();
   FAetherionHeroSheetDraft Draft;
   UWidgetTree* Tree = NewObject<UWidgetTree>(Game);
   UVerticalBox* Box = Tree->ConstructWidget<UVerticalBox>();
   FAetherionHeroSheetForm Form;
   FText FormError;
   if (!Form.Build(Tree, Box, Basis, Transport->GetSheetOptions(), Draft, FormError))
   {
    UE_LOG(LogTemp, Error, TEXT("AETHERION_PROBE form failed: %s"), *FormError.ToString());
    return false;
   }
   for (const TCHAR* Ability : {TEXT("strength"), TEXT("dexterity"), TEXT("constitution"),
    TEXT("intelligence"), TEXT("wisdom"), TEXT("charisma")}) Draft.Values.Add(Ability, TEXT("12"));
   Draft.Values.Add(TEXT("background"), TEXT("ACOLYTE"));
   Draft.Values.Add(TEXT("armor"), TEXT("NONE"));
   Draft.Values.Add(TEXT("defense"), TEXT("STANDARD"));
   Draft.Values.Add(TEXT("order"), Basis == TEXT("CLERIC") ? TEXT("PROTECTOR") : TEXT("NONE"));
   if (Basis == TEXT("WIZARD")) Draft.Lists.Add(TEXT("classSkills"), {TEXT("ARCANA"), TEXT("HISTORY")});
   else if (Basis == TEXT("FIGHTER")) Draft.Lists.Add(TEXT("classSkills"), {TEXT("ATHLETICS"), TEXT("PERCEPTION")});
   else if (Basis == TEXT("CLERIC")) Draft.Lists.Add(TEXT("classSkills"), {TEXT("MEDICINE"), TEXT("PERSUASION")});
   else if (Basis == TEXT("ROGUE"))
   {
    Draft.Lists.Add(TEXT("classSkills"), {TEXT("ACROBATICS"), TEXT("ATHLETICS"), TEXT("DECEPTION"), TEXT("STEALTH")});
    Draft.Lists.Add(TEXT("expertise"), {TEXT("ACROBATICS"), TEXT("ATHLETICS")});
   }
   else return false;
   TSharedPtr<FJsonObject> Input;
   FText Error;
   if (!FAetherionHeroSheetForm::MakeInput(Draft, Basis, Transport->GetSheetOptions(), Input, Error)) return false;
   const int64 Before = Observer->GetView().Revision;
   Transport->SubmitSheet(Input, Before);
   return Wait() && Observer->GetView().Revision > Before && !Transport->CanBuildSheet();
  };
  int32 Players = 1;
  FParse::Value(*Params, TEXT("Players="), Players);
  if (Players < 1 || Players > 4) Pass = false;
  if (Transport->HasCampaign()) Pass = false;
  if (Pass)
  {
   const TCHAR* Classes[] = {TEXT("WIZARD"), TEXT("FIGHTER"), TEXT("CLERIC"), TEXT("ROGUE")};
   TArray<FAetherionHeroDraft> Heroes;
   for (int32 Index = 0; Index < Players; ++Index)
   {
    FAetherionHeroDraft Hero;
    Hero.Name = FString::Printf(TEXT("Hero %d"), Index + 1);
    Hero.Basis = Classes[Index];
    Heroes.Add(Hero);
   }
   Transport->CreateGroup(Heroes, Players - 1, TEXT("A fantasy village needs help finding a missing lantern."));
   Pass = Wait() && Transport->HasCampaign() && Observer->GetView().Revision > 0;
  UE_LOG(LogTemp, Display, TEXT("AETHERION_PROBE created=%s revision=%lld fault=%s"),
    Pass ? TEXT("true") : TEXT("false"), Observer->GetView().Revision, *Transport->GetFault());
   if (Pass)
   {
    Pass = Observer->RequestOrder(TEXT("accept"), FString()) && Wait();
    const FString Starter = FString::Printf(TEXT("p%d"), Players);
    Pass = Pass && Observer->GetView().SeatId == Starter && !Observer->GetView().bCurtain;
    if (Pass) Pass = SaveSheet();
    if (Pass && Players > 1)
    {
     Pass = Observer->RequestOrder(TEXT("pass:p1"), FString()) && Wait() &&
      Observer->GetView().bCurtain && Observer->GetView().SeatId == TEXT("p1");
     if (Pass)
     {
      Observer->RequestReveal();
      Pass = Wait() && !Observer->GetView().bCurtain && Observer->GetView().SeatId == TEXT("p1");
      if (Pass) Pass = SaveSheet();
     }
    }
    UE_LOG(LogTemp, Display, TEXT("AETHERION_PROBE accepted=%s revision=%lld"),
     Pass ? TEXT("true") : TEXT("false"), Observer->GetView().Revision);
   }
  }
 }
 Game->Shutdown();
 Game->RemoveFromRoot();
 UE_LOG(LogTemp, Display, TEXT("AETHERION_PROBE pass=%s"), Pass ? TEXT("true") : TEXT("false"));
 return Pass ? 0 : 1;
}
