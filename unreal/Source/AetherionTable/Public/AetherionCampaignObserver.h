#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "AetherionCampaignObserver.generated.h"

// The transport supplies only the current seat's authorized projection.
USTRUCT(BlueprintType)
struct FAetherionTableAction
{
 GENERATED_BODY()
 UPROPERTY(EditAnywhere, BlueprintReadWrite) FString Order;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) FText Label;
};

USTRUCT(BlueprintType)
struct FAetherionTableView
{
 GENERATED_BODY()
 UPROPERTY(EditAnywhere, BlueprintReadWrite) FString CampaignId;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) FString SeatId;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) int64 Revision = 0;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bCurtain = true;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bCanAct = false;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bCanSpeak = false;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bCanEditPremise = false;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) FText Premise;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) FText TurnName;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) FText Narration;
 // Rest state is part of the authorized projection so a resumed table
 // can explain the last die result without deriving rules on the client.
 UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bHasRest = false;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bCanSpendRestDie = false;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) int32 RestHealed = 0;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) int32 RestFace = 0;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bLongRest = false;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bRestInterrupted = false;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bCanFinishLongRest = false;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) int32 RestedMinutes = 0;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) int32 SleepMinutes = 0;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) int32 LightMinutes = 0;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) int64 RequiredRestMinutes = 0;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) int32 RestInterruptions = 0;
 UPROPERTY(EditAnywhere, BlueprintReadWrite) FString RestCause;

 UPROPERTY(EditAnywhere, BlueprintReadWrite) TArray<FAetherionTableAction> Actions;
};

DECLARE_DYNAMIC_MULTICAST_DELEGATE(FOnTableViewChanged);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_ThreeParams(FOnTableOrderRequested,
 const FString&, Order, const FString&, Intent, int64, Revision);
DECLARE_DYNAMIC_MULTICAST_DELEGATE(FOnTableRevealRequested);

UCLASS()
class AETHERIONTABLE_API UAetherionCampaignObserver : public UGameInstanceSubsystem
{
 GENERATED_BODY()
public:
 UPROPERTY(BlueprintAssignable) FOnTableViewChanged OnViewChanged;
 UPROPERTY(BlueprintAssignable) FOnTableOrderRequested OnOrderRequested;
 UPROPERTY(BlueprintAssignable) FOnTableRevealRequested OnRevealRequested;

 UFUNCTION(BlueprintCallable, Category="Aetherion|Table")
 bool ApplyObserverView(const FAetherionTableView& View);

 UFUNCTION(BlueprintCallable, Category="Aetherion|Table")
 void RejectRequest();
 void ClearView();

 UFUNCTION(BlueprintCallable, Category="Aetherion|Table")
 bool RequestOrder(const FString& Order, const FString& Intent);

 UFUNCTION(BlueprintCallable, Category="Aetherion|Table")
 void RequestReveal();

 UFUNCTION(BlueprintPure, Category="Aetherion|Table")
 const FAetherionTableView& GetView() const { return Current; }

 UFUNCTION(BlueprintPure, Category="Aetherion|Table")
 bool IsPending() const { return bPending; }

private:
 UPROPERTY() FAetherionTableView Current;
 UPROPERTY() bool bPending = false;
};
