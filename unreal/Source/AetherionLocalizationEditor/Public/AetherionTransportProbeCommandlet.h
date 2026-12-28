#pragma once
#include "CoreMinimal.h"
#include "Commandlets/Commandlet.h"
#include "AetherionTransportProbeCommandlet.generated.h"

UCLASS()
class UAetherionTransportProbeCommandlet : public UCommandlet
{
 GENERATED_BODY()
public:
 UAetherionTransportProbeCommandlet();
 virtual int32 Main(const FString& Params) override;
};
