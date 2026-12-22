#pragma once
#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "AetherionUiLibrary.generated.h"

UCLASS()
class AETHERIONLOCALIZATION_API UAetherionUiLibrary : public UBlueprintFunctionLibrary
{
 GENERATED_BODY()
public:
 UFUNCTION(BlueprintPure, Category="Aetherion|Localization")
 static FText UiText(FName TableId, const FString& Key);
 UFUNCTION(BlueprintPure, Category="Aetherion|Localization")
 static FText BuildTurnBanner(const FString& PlayerName, const FString& HeroName, const FString& DiegeticClassName);
 UFUNCTION(BlueprintPure, Category="Aetherion|Localization")
 static FText FormatSpellSlots(int32 Count);
 UFUNCTION(BlueprintPure, Category="Aetherion|Localization")
 static FText FormatSeatPrompt(int32 SeatIndex);
 UFUNCTION(BlueprintPure, Category="Aetherion|Localization")
 static FText FormatPrivateCurtain(const FString& PlayerName);
 UFUNCTION(BlueprintPure, Category="Aetherion|Localization")
 static FText GetNetworkUnavailable();
};
