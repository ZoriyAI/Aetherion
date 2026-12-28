#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "GameFramework/SaveGame.h"
#include "Interfaces/IHttpRequest.h"
#include "AetherionCampaignTransport.generated.h"

class FJsonObject;
class UAetherionCampaignObserver;

UCLASS()
class UAetherionTransportSave : public USaveGame
{
 GENERATED_BODY()
public:
 UPROPERTY() FString Origin;
 UPROPERTY() FString Cookie;
 UPROPERTY() FString Pending;
 UPROPERTY() FString GameId;
};

UCLASS()
class AETHERIONTABLE_API UAetherionCampaignTransport : public UGameInstanceSubsystem
{
 GENERATED_BODY()
public:
 virtual void Initialize(FSubsystemCollectionBase& Collection) override;
 virtual void Deinitialize() override;
 UFUNCTION(BlueprintCallable, Category="Aetherion|Table") void Connect(const FString& Origin);
 UFUNCTION(BlueprintCallable, Category="Aetherion|Table") void Retry();
 UFUNCTION(BlueprintCallable, Category="Aetherion|Table") void CreateSolo(const FString& Name, const FString& Basis, const FString& Premise);
 UFUNCTION(BlueprintCallable, Category="Aetherion|Table") void EditPremise(const FString& Premise);
 bool IsBusy() const { return bBusy; }
 bool IsConnected() const { return bConnected; }
 const FString& GetOrigin() const { return Saved ? Saved->Origin : Empty; }
 const FString& GetFault() const { return Fault; }
 bool HasCampaign() const { return bHasCampaign; }
private:
 UPROPERTY() TObjectPtr<UAetherionTransportSave> Saved;
 UPROPERTY() TObjectPtr<UAetherionCampaignObserver> Observer;
 TMap<FString, TSharedPtr<FJsonObject>> Actions;
 FHttpRequestPtr Request;
 FString Fault;
 FString Empty;
 FString GameId;
 FString Seat;
 int64 Revision = 0;
 bool bBusy = false;
 bool bConnected = false;
 bool bHasCampaign = false;
 bool bCanSpeak = false;
 bool bBattleActive = false;
 bool Persist();
 void Bootstrap();
 void Post(const FString& Body);
 void Receive(int32 Code, const FString& Body);
 void Fail(const FString& Reason);
 void Publish(const TSharedPtr<FJsonObject>& Envelope);
 void SendCommand(const FString& Verb, const TSharedPtr<FJsonObject>& Input, const FString& CommandSeat);
 UFUNCTION() void OnOrder(const FString& Order, const FString& Intent, int64 ViewRevision);
 UFUNCTION() void OnReveal();
};
