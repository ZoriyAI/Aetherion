#include "AetherionTransportProbeCommandlet.h"
#include "AetherionCampaignObserver.h"
#include "AetherionCampaignTransport.h"
#include "Engine/GameInstance.h"
#include "HttpModule.h"
#include "HttpManager.h"
#include "HAL/PlatformProcess.h"
#include "HAL/PlatformTime.h"
#include "Misc/Parse.h"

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
  if (Transport->HasCampaign()) Pass = false;
  else
  {
   Transport->CreateSolo(TEXT("Mira"), TEXT("WIZARD"), TEXT("A fantasy village needs help finding a missing lantern."));
   Pass = Wait() && Transport->HasCampaign() && Observer->GetView().Revision > 0;
  UE_LOG(LogTemp, Display, TEXT("AETHERION_PROBE created=%s revision=%lld fault=%s"),
    Pass ? TEXT("true") : TEXT("false"), Observer->GetView().Revision, *Transport->GetFault());
   if (Pass)
   {
    Pass = Observer->RequestOrder(TEXT("accept"), FString()) && Wait();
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
