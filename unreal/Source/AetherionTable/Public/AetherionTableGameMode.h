#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/PlayerController.h"
#include "AetherionTableGameMode.generated.h"

class UAetherionTableScreen;

UCLASS()
class AETHERIONTABLE_API AAetherionTableController : public APlayerController
{
 GENERATED_BODY()
protected:
 virtual void BeginPlay() override;
 virtual void EndPlay(const EEndPlayReason::Type Reason) override;
private:
 UPROPERTY() TObjectPtr<UAetherionTableScreen> Screen;
};

UCLASS()
class AETHERIONTABLE_API AAetherionTableGameMode : public AGameModeBase
{
 GENERATED_BODY()
public:
 AAetherionTableGameMode();
};
