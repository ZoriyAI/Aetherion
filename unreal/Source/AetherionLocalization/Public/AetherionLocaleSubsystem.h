#pragma once
#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "AetherionLocaleSubsystem.generated.h"
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnAetherionCultureChanged, const FString&, BackendLocale);
UCLASS()
class AETHERIONLOCALIZATION_API UAetherionLocaleSubsystem : public UGameInstanceSubsystem
{
 GENERATED_BODY()
public:
 UPROPERTY(BlueprintAssignable, Category="Aetherion|Localization")
 FOnAetherionCultureChanged OnCultureChanged;
 UFUNCTION(BlueprintCallable, Category="Aetherion|Localization")
 bool SetLanguage(const FString& CultureCode, bool SaveToConfig = true);
 UFUNCTION(BlueprintPure, Category="Aetherion|Localization")
 FString GetActiveBackendLocale() const;
};
