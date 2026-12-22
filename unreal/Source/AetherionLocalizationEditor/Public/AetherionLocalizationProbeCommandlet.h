#pragma once
#include "CoreMinimal.h"
#include "Commandlets/Commandlet.h"
#include "AetherionLocalizationProbeCommandlet.generated.h"
UCLASS()
class UAetherionLocalizationProbeCommandlet : public UCommandlet
{
 GENERATED_BODY()
public:
 UAetherionLocalizationProbeCommandlet();
 virtual int32 Main(const FString& Params) override;
};
