#include "AetherionTableGameMode.h"
#include "AetherionTableScreen.h"
#include "AetherionCampaignObserver.h"
#include "AetherionUiLibrary.h"
#include "Blueprint/UserWidget.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"

AAetherionTableGameMode::AAetherionTableGameMode()
{
 PlayerControllerClass = AAetherionTableController::StaticClass();
}

void AAetherionTableController::BeginPlay()
{
 Super::BeginPlay();
 if (!IsLocalController()) return;
#if WITH_EDITOR
 // Explicit editor-only visual fixture. It never supplies production game state.
 if (FParse::Param(FCommandLine::Get(), TEXT("AetherionTablePreview")))
 {
  if (UAetherionCampaignObserver* Observer = GetGameInstance()->GetSubsystem<UAetherionCampaignObserver>())
  {
   FAetherionTableView View;
   View.CampaignId = TEXT("editor-visual-fixture");
   View.SeatId = TEXT("preview-seat");
   View.Revision = 1;
   View.bCurtain = false;
   View.bCanAct = true;
   View.TurnName = FText::AsCultureInvariant(TEXT("Mira"));
   View.Narration = FText::AsCultureInvariant(TEXT("A lantern glows beside the old stone gate."));
   FAetherionTableAction Action;
   Action.Order = TEXT("PREVIEW_ONLY");
   Action.Label = UAetherionUiLibrary::UiText(TEXT("ST_UI_SharedPhone"), TEXT("ConfirmAction"));
   View.Actions.Add(Action);
   Observer->ApplyObserverView(View);
  }
 }
#endif
 Screen = CreateWidget<UAetherionTableScreen>(this, UAetherionTableScreen::StaticClass());
 if (!Screen) return;
 Screen->AddToViewport();
 bShowMouseCursor = true;
 FInputModeGameAndUI Mode;
 Mode.SetWidgetToFocus(Screen->TakeWidget());
 Mode.SetHideCursorDuringCapture(false);
 SetInputMode(Mode);
}

void AAetherionTableController::EndPlay(const EEndPlayReason::Type Reason)
{
 if (Screen) Screen->RemoveFromParent();
 Super::EndPlay(Reason);
}
