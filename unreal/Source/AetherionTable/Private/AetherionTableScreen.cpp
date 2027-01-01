#include "AetherionTableScreen.h"
#include "AetherionCampaignObserver.h"
#include "AetherionCampaignTransport.h"
#include "AetherionLocaleSubsystem.h"
#include "AetherionUiLibrary.h"
#include "Blueprint/WidgetTree.h"
#include "Components/Border.h"
#include "Components/CanvasPanel.h"
#include "Components/CanvasPanelSlot.h"
#include "Components/ComboBoxString.h"
#include "Components/EditableTextBox.h"
#include "Components/Image.h"
#include "Components/ScrollBox.h"
#include "Components/TextBlock.h"
#include "Components/VerticalBox.h"
#include "Components/VerticalBoxSlot.h"
#include "Engine/Texture2D.h"
#include "ImageUtils.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Styling/SlateTypes.h"

namespace
{
 const TCHAR* TableClassIds[] = {
  TEXT("BARBARIAN"), TEXT("BARD"), TEXT("CLERIC"), TEXT("DRUID"), TEXT("FIGHTER"), TEXT("MONK"),
  TEXT("PALADIN"), TEXT("RANGER"), TEXT("ROGUE"), TEXT("SORCERER"), TEXT("WARLOCK"), TEXT("WIZARD")
 };
 const TCHAR* TableClassLabels[] = {
  TEXT("TableClassBarbarian"), TEXT("TableClassBard"), TEXT("TableClassCleric"), TEXT("TableClassDruid"),
  TEXT("TableClassFighter"), TEXT("TableClassMonk"), TEXT("TableClassPaladin"), TEXT("TableClassRanger"),
  TEXT("TableClassRogue"), TEXT("TableClassSorcerer"), TEXT("TableClassWarlock"), TEXT("TableClassWizard")
 };

 FText Label(const TCHAR* Key)
 {
  return UAetherionUiLibrary::UiText(FName(TEXT("ST_UI_SharedPhone")), Key);
 }

 void Place(UCanvasPanelSlot* Slot, FVector2D Min, FVector2D Max)
 {
  Slot->SetAnchors(FAnchors(Min.X, Min.Y, Max.X, Max.Y));
  Slot->SetOffsets(FMargin(0));
 }
}

void UAetherionOrderButton::SendOrder()
{
 OnOrder.Broadcast(OrderId);
}

TSharedRef<SWidget> UAetherionTableScreen::RebuildWidget()
{
 if (!WidgetTree->RootWidget) CreateTree();
 return Super::RebuildWidget();
}

UTexture2D* UAetherionTableScreen::LoadArt(const FString& Filename)
{
 TArray<uint8> Bytes;
 if (!FFileHelper::LoadFileToArray(Bytes, *(FPaths::ProjectContentDir() / TEXT("TableArt") / Filename)))
 {
  UE_LOG(LogTemp, Error, TEXT("AetherionTable: cannot load %s"), *Filename);
  return nullptr;
 }
 return FImageUtils::ImportBufferAsTexture2D(Bytes);
}

void UAetherionTableScreen::CreateTree()
{
 Canvas = WidgetTree->ConstructWidget<UCanvasPanel>();
 WidgetTree->RootWidget = Canvas;
 Background = WidgetTree->ConstructWidget<UImage>();
 Background->SetVisibility(ESlateVisibility::HitTestInvisible);
 Place(Canvas->AddChildToCanvas(Background), FVector2D::ZeroVector, FVector2D(1, 1));
 DesktopArt = LoadArt(TEXT("CompanionDesktop.jpg"));
 MobileArt = LoadArt(TEXT("CompanionMobile.png"));
 TurnSealArt = LoadArt(TEXT("TurnSeal.png"));
 ButtonNormal = LoadArt(TEXT("ButtonNormal.png"));
 ButtonHover = LoadArt(TEXT("ButtonHover.png"));
 ButtonPressed = LoadArt(TEXT("ButtonPressed.png"));
 ButtonDisabled = LoadArt(TEXT("ButtonDisabled.png"));
 Panel = WidgetTree->ConstructWidget<UBorder>();
 Panel->SetBrushColor(FLinearColor(0.075f, 0.038f, 0.018f, 0.96f));
 Panel->SetPadding(FMargin(12));
 Canvas->AddChildToCanvas(Panel);
 Content = WidgetTree->ConstructWidget<UVerticalBox>();
 UScrollBox* Scroll = WidgetTree->ConstructWidget<UScrollBox>();
 Scroll->AddChild(Content);
 Panel->SetContent(Scroll);
 Arrange(false);
}

void UAetherionTableScreen::Arrange(bool bMobile)
{
 bPortrait = bMobile;
 Place(CastChecked<UCanvasPanelSlot>(Panel->Slot),
  bMobile ? FVector2D(.05, .40) : FVector2D(.04, .35),
  bMobile ? FVector2D(.95, .96) : FVector2D(.48, .96));
 UTexture2D* Art = bMobile ? MobileArt.Get() : DesktopArt.Get();
 if (Art) Background->SetBrushFromTexture(Art, false);
}

void UAetherionTableScreen::NativeConstruct()
{
 Super::NativeConstruct();
 if (UGameInstance* Game = GetGameInstance())
  if (UAetherionCampaignObserver* Observer = Game->GetSubsystem<UAetherionCampaignObserver>())
   Observer->OnViewChanged.AddUniqueDynamic(this, &UAetherionTableScreen::Refresh);
 Refresh();
}

void UAetherionTableScreen::NativeDestruct()
{
 if (UGameInstance* Game = GetGameInstance())
  if (UAetherionCampaignObserver* Observer = Game->GetSubsystem<UAetherionCampaignObserver>())
   Observer->OnViewChanged.RemoveDynamic(this, &UAetherionTableScreen::Refresh);
 Super::NativeDestruct();
}

void UAetherionTableScreen::NativeTick(const FGeometry& Geometry, float DeltaTime)
{
 Super::NativeTick(Geometry, DeltaTime);
 const FVector2D Size = Geometry.GetLocalSize();
 if (Size.X > 0 && Size.Y > 0 && (Size.Y > Size.X) != bPortrait) Arrange(Size.Y > Size.X);
}

void UAetherionTableScreen::CaptureLobbyDraft()
{
 if (!CountBox) return;
 if (PremiseBox) DraftPremise = PremiseBox->GetText().ToString();
 if (StarterBox && StarterBox->GetSelectedIndex() != INDEX_NONE)
  DraftStarter = StarterBox->GetSelectedIndex();
 if (DraftHeroes.Num() < 4) DraftHeroes.SetNum(4);
 for (int32 Index = 0; Index < HeroNameBoxes.Num() && Index < DraftHeroes.Num(); ++Index)
 {
  if (HeroNameBoxes[Index]) DraftHeroes[Index].Name = HeroNameBoxes[Index]->GetText().ToString();
  if (HeroSkinBoxes.IsValidIndex(Index) && HeroSkinBoxes[Index])
   DraftHeroes[Index].Skin = HeroSkinBoxes[Index]->GetText().ToString();
  if (HeroBasisBoxes.IsValidIndex(Index) && HeroBasisBoxes[Index])
  {
   const int32 ClassIndex = HeroBasisBoxes[Index]->GetSelectedIndex() - 1;
   DraftHeroes[Index].Basis = ClassIndex >= 0 && ClassIndex < UE_ARRAY_COUNT(TableClassIds)
    ? TableClassIds[ClassIndex] : TEXT("");
  }
 }
}

void UAetherionTableScreen::CaptureSheetDraft()
{
 if (ActiveSheetDraft.IsEmpty()) return;
 SheetForm.Capture(SheetDrafts.FindOrAdd(ActiveSheetDraft));
 ActiveSheetDraft.Empty();
}

void UAetherionTableScreen::ChangeHeroCount(FString SelectedItem, ESelectInfo::Type SelectionType)
{
 const int32 NewCount = FCString::Atoi(*SelectedItem);
 if (NewCount < 1 || NewCount > 4 || NewCount == DraftCount) return;
 CaptureLobbyDraft();
 DraftCount = NewCount;
 if (DraftStarter >= DraftCount) DraftStarter = 0;
 // The old starter widget still describes the previous count.
 CountBox = nullptr;
 bLobbyInvalid = false;
 Refresh();
}

void UAetherionTableScreen::Refresh()
{
 if (!Content) return;
 CaptureLobbyDraft();
 CaptureSheetDraft();
 Content->ClearChildren();
 IntentBox = nullptr;
 OriginBox = nullptr;
 PremiseBox = nullptr;
 CountBox = nullptr;
 StarterBox = nullptr;
 HeroNameBoxes.Reset();
 HeroSkinBoxes.Reset();
 HeroBasisBoxes.Reset();
 UGameInstance* Game = GetGameInstance();
 UAetherionCampaignObserver* Observer = Game ? Game->GetSubsystem<UAetherionCampaignObserver>() : nullptr;
 const FAetherionTableView* View = Observer ? &Observer->GetView() : nullptr;

 auto AddText = [this](const FText& Text)
 {
  UTextBlock* Block = WidgetTree->ConstructWidget<UTextBlock>();
  Block->SetText(Text);
  Block->SetAutoWrapText(true);
  Block->SetColorAndOpacity(FSlateColor(FLinearColor(1.f, .88f, .67f)));
  Content->AddChildToVerticalBox(Block)->SetPadding(FMargin(2, 3));
 };
 auto AddButton = [this](const FText& Text, bool bEnabled)
 {
  UAetherionOrderButton* Button = WidgetTree->ConstructWidget<UAetherionOrderButton>();
  UTextBlock* Caption = WidgetTree->ConstructWidget<UTextBlock>();
  Caption->SetText(Text);
  Caption->SetAutoWrapText(true);
  Button->SetContent(Caption);
  if (ButtonNormal && ButtonHover && ButtonPressed && ButtonDisabled)
  {
   FButtonStyle Style = Button->GetStyle();
   auto Brush = [](FSlateBrush& Target, UTexture2D* Texture)
   {
    Target.DrawAs = ESlateBrushDrawType::Image;
    Target.SetResourceObject(Texture);
    Target.SetImageSize(FVector2D(64, 32));
   };
   Brush(Style.Normal, ButtonNormal);
   Brush(Style.Hovered, ButtonHover);
   Brush(Style.Pressed, ButtonPressed);
   Brush(Style.Disabled, ButtonDisabled);
   Button->SetStyle(Style);
  }
  else Button->SetBackgroundColor(FLinearColor(.66f, .43f, .21f));
  Button->SetIsEnabled(bEnabled);
  Content->AddChildToVerticalBox(Button)->SetPadding(FMargin(1, 3));
  return Button;
 };
 UAetherionCampaignTransport* Transport = Game ? Game->GetSubsystem<UAetherionCampaignTransport>() : nullptr;
 const bool Preview = FParse::Param(FCommandLine::Get(), TEXT("AetherionTablePreview"));
 if (!Preview && Transport && (!Transport->IsConnected() || Transport->IsBusy() || !Transport->GetFault().IsEmpty()))
 {
  if (Transport->IsBusy()) AddText(UAetherionUiLibrary::UiText(TEXT("ST_UI_Common"), TEXT("Reconnecting")));
  else
  {
   AddText(UAetherionUiLibrary::GetNetworkUnavailable());
   OriginBox = WidgetTree->ConstructWidget<UEditableTextBox>();
   OriginBox->SetHintText(FText::FromString(TEXT("http://192.168.1.10:8080")));
   OriginBox->SetText(FText::FromString(Transport->GetOrigin()));
   Content->AddChildToVerticalBox(OriginBox);
   AddButton(UAetherionUiLibrary::UiText(TEXT("ST_UI_Common"), TEXT("Reconnect")), true)
    ->OnClicked.AddDynamic(this, &UAetherionTableScreen::ConnectTable);
   if (!Transport->GetOrigin().IsEmpty())
    AddButton(UAetherionUiLibrary::UiText(TEXT("ST_UI_Common"), TEXT("Continue")), true)
     ->OnClicked.AddDynamic(this, &UAetherionTableScreen::RetryTable);
  }
 }
 else if (!Preview && Transport && !Transport->HasCampaign())
 {
  auto Lobby = [](const TCHAR* Key) { return UAetherionUiLibrary::UiText(TEXT("ST_UI_Lobby"), Key); };
  auto SeatLabel = [&](int32 Index)
  {
   FFormatNamedArguments Args;
   Args.Add(TEXT("Number"), FText::AsNumber(Index + 1));
   return FText::Format(Lobby(TEXT("LobbyPlayerNumber")), Args);
  };
  if (DraftHeroes.Num() < 4) DraftHeroes.SetNum(4);
  AddText(Lobby(TEXT("WorldCreateTitle")));
  AddText(Lobby(TEXT("PlayerSeats")));
  CountBox = WidgetTree->ConstructWidget<UComboBoxString>();
  for (int32 Count = 1; Count <= 4; ++Count) CountBox->AddOption(FString::FromInt(Count));
  CountBox->SetSelectedIndex(DraftCount - 1);
  CountBox->OnSelectionChanged.AddDynamic(this, &UAetherionTableScreen::ChangeHeroCount);
  Content->AddChildToVerticalBox(CountBox);
  AddText(Lobby(TEXT("StarterLabel")));
  StarterBox = WidgetTree->ConstructWidget<UComboBoxString>();
  for (int32 Index = 0; Index < DraftCount; ++Index) StarterBox->AddOption(SeatLabel(Index).ToString());
  StarterBox->SetSelectedIndex(DraftStarter);
  Content->AddChildToVerticalBox(StarterBox);
  AddText(Lobby(TEXT("WorldPromptLabel")));
  PremiseBox = WidgetTree->ConstructWidget<UEditableTextBox>();
  PremiseBox->SetHintText(Lobby(TEXT("WorldPromptPlaceholder")));
  PremiseBox->SetText(FText::AsCultureInvariant(DraftPremise));
  Content->AddChildToVerticalBox(PremiseBox);
  for (int32 Index = 0; Index < DraftCount; ++Index)
  {
   AddText(SeatLabel(Index));
   AddText(Lobby(TEXT("HeroNameLabel")));
   UEditableTextBox* Name = WidgetTree->ConstructWidget<UEditableTextBox>();
   Name->SetText(FText::AsCultureInvariant(DraftHeroes[Index].Name));
   HeroNameBoxes.Add(Name);
   Content->AddChildToVerticalBox(Name);
   AddText(Lobby(TEXT("ClassLabel")));
   UComboBoxString* Basis = WidgetTree->ConstructWidget<UComboBoxString>();
   Basis->AddOption(Lobby(TEXT("ChooseClass")).ToString());
   int32 Selected = 0;
   for (int32 ClassIndex = 0; ClassIndex < UE_ARRAY_COUNT(TableClassIds); ++ClassIndex)
   {
    Basis->AddOption(Lobby(TableClassLabels[ClassIndex]).ToString());
    if (DraftHeroes[Index].Basis == TableClassIds[ClassIndex]) Selected = ClassIndex + 1;
   }
   Basis->SetSelectedIndex(Selected);
   HeroBasisBoxes.Add(Basis);
   Content->AddChildToVerticalBox(Basis);
   AddText(Lobby(TEXT("OptionalHeroSkin")));
   UEditableTextBox* Skin = WidgetTree->ConstructWidget<UEditableTextBox>();
   Skin->SetText(FText::AsCultureInvariant(DraftHeroes[Index].Skin));
   HeroSkinBoxes.Add(Skin);
   Content->AddChildToVerticalBox(Skin);
  }
  if (bLobbyInvalid) AddText(Lobby(TEXT("InvalidGroup")));
  AddButton(Lobby(TEXT("BeginTable")), true)->OnClicked.AddDynamic(this, &UAetherionTableScreen::CreateTable);
 }
 else if (!View || View->CampaignId.IsEmpty())
 {
  AddText(UAetherionUiLibrary::GetNetworkUnavailable());
 }
 else if (View->bCurtain)
 {
  // Decoration only: the localized curtain and reveal button retain their meaning.
  if (TurnSealArt)
  {
   UImage* Seal = WidgetTree->ConstructWidget<UImage>();
   Seal->SetBrushFromTexture(TurnSealArt, false);
   Seal->SetDesiredSizeOverride(FVector2D(64, 64));
   Seal->SetVisibility(ESlateVisibility::HitTestInvisible);
   UVerticalBoxSlot* SealSlot = Content->AddChildToVerticalBox(Seal);
   SealSlot->SetHorizontalAlignment(HAlign_Center);
   SealSlot->SetPadding(FMargin(0, 8));
  }
  AddText(Label(TEXT("PrivateCurtainHint")));
  AddButton(Label(TEXT("OpenCurtain")), true)->OnClicked.AddDynamic(this, &UAetherionTableScreen::Reveal);
 }
 else if (bReviewing)
 {
  AddText(Label(TEXT("ConfirmAction")));
  AddText(FText::AsCultureInvariant(ReviewIntent));
  AddButton(Label(TEXT("ConfirmAction")), true)->OnClicked.AddDynamic(this, &UAetherionTableScreen::ConfirmIntent);
  AddButton(Label(TEXT("CancelPlan")), true)->OnClicked.AddDynamic(this, &UAetherionTableScreen::CancelIntent);
 }
 else
 {
  AddText(Label(TEXT("AtTable")));
  AddText(View->TurnName);
  AddText(View->Narration);
  if (Transport && Transport->CanBuildSheet() && !Observer->IsPending())
  {
   const FString DraftKey = View->CampaignId + TEXT(":") + View->SeatId;
   FText Error;
   AddText(UAetherionUiLibrary::UiText(TEXT("ST_UI_Common"), TEXT("SoloPlaySkills")));
   if (SheetForm.Build(WidgetTree, Content, Transport->GetSheetBasis(), Transport->GetSheetOptions(),
    SheetDrafts.FindOrAdd(DraftKey), Error))
   {
    ActiveSheetDraft = DraftKey;
    SheetRevision = View->Revision;
    if (bSheetInvalid) AddText(UAetherionUiLibrary::UiText(TEXT("ST_UI_SharedPhone"), TEXT("PartyErrorCharacterChoice")));
    AddButton(UAetherionUiLibrary::UiText(TEXT("ST_UI_Common"), TEXT("Confirm")), true)
     ->OnClicked.AddDynamic(this, &UAetherionTableScreen::SaveSheet);
   }
   else AddText(Error);
  }
  if (View->bHasRest && View->bLongRest)
  {
   AddText(Label(TEXT("S4RestTitle")));
   AddText(Label(View->bRestInterrupted ? TEXT("S4RestResumable") : TEXT("S4RestResting")));
   FFormatNamedArguments Clock;
   Clock.Add(TEXT("Elapsed"), FText::AsNumber(View->RestedMinutes));
   Clock.Add(TEXT("Total"), FText::AsNumber(View->RequiredRestMinutes));
   AddText(FText::Format(Label(TEXT("S4RestMinutes")), Clock));
   FFormatNamedArguments Activity;
   Activity.Add(TEXT("Sleep"), FText::AsNumber(View->SleepMinutes));
   Activity.Add(TEXT("Light"), FText::AsNumber(View->LightMinutes));
   AddText(FText::Format(Label(TEXT("S4RestSleepLight")), Activity));
   FFormatNamedArguments Interruptions;
   Interruptions.Add(TEXT("Count"), FText::AsNumber(View->RestInterruptions));
   AddText(FText::Format(Label(TEXT("S4RestInterruptions")), Interruptions));
   if (View->bRestInterrupted)
   {
    const TCHAR* CauseKey = View->RestCause == TEXT("INITIATIVE") ? TEXT("S4RestCauseInitiative") :
     View->RestCause == TEXT("NON_CANTRIP") ? TEXT("S4RestCauseNonCantrip") :
     View->RestCause == TEXT("DAMAGE") ? TEXT("S4RestCauseDamage") : TEXT("S4RestCauseExertion");
    AddText(Label(CauseKey));
   }
  }
  else if (View->bHasRest)
  {
   FFormatNamedArguments RestArgs;
   RestArgs.Add(TEXT("Label"), UAetherionUiLibrary::UiText(TEXT("ST_UI_Lobby"), TEXT("TableSimplehealed")));
   RestArgs.Add(TEXT("Healed"), FText::AsNumber(View->RestHealed));
   RestArgs.Add(TEXT("Die"), UAetherionUiLibrary::UiText(TEXT("ST_UI_Lobby"), TEXT("TableSimpledie")));
   RestArgs.Add(TEXT("Face"), FText::AsNumber(View->RestFace));
   const FText RestStatus = FText::Format(
    FText::FromString(View->RestFace > 0
     ? TEXT("{Label}: {Healed} · {Die}: {Face}")
     : TEXT("{Label}: {Healed}")), RestArgs);
   AddText(RestStatus);
  }
  if (View->bCanAct)
  {
   for (const FAetherionTableAction& Action : View->Actions)
   {
    UAetherionOrderButton* Button = AddButton(Action.Label, !Observer->IsPending());
    Button->OrderId = Action.Order;
    Button->OnClicked.AddDynamic(Button, &UAetherionOrderButton::SendOrder);
    Button->OnOrder.AddDynamic(this, &UAetherionTableScreen::OnOrder);
   }
   if (View->bCanSpeak || Preview)
   {
    AddText(Label(TEXT("IntentLabel")));
    IntentBox = WidgetTree->ConstructWidget<UEditableTextBox>();
    IntentBox->SetHintText(Label(TEXT("IntentPlaceholder")));
    IntentBox->SetIsEnabled(!Observer->IsPending());
    Content->AddChildToVerticalBox(IntentBox);
    AddButton(Label(TEXT("DeclareAction")), !Observer->IsPending())->OnClicked.AddDynamic(this, &UAetherionTableScreen::SubmitIntent);
   }
  }
  if (View->bCanEditPremise && !Observer->IsPending())
  {
   AddText(UAetherionUiLibrary::UiText(TEXT("ST_UI_Lobby"), TEXT("WorldPromptLabel")));
   PremiseBox = WidgetTree->ConstructWidget<UEditableTextBox>();
   PremiseBox->SetText(View->Premise);
   Content->AddChildToVerticalBox(PremiseBox);
   AddButton(UAetherionUiLibrary::UiText(TEXT("ST_UI_Lobby"), TEXT("EditWorld")), true)
    ->OnClicked.AddDynamic(this, &UAetherionTableScreen::EditTablePremise);
  }

 }
 AddButton(UAetherionUiLibrary::UiText(FName(TEXT("ST_UI_Common")), TEXT("Language")), true)
  ->OnClicked.AddDynamic(this, &UAetherionTableScreen::ChangeLanguage);
}

void UAetherionTableScreen::SaveSheet()
{
 UGameInstance* Game = GetGameInstance();
 UAetherionCampaignTransport* Transport = Game ? Game->GetSubsystem<UAetherionCampaignTransport>() : nullptr;
 if (!Transport || !Transport->CanBuildSheet() || ActiveSheetDraft.IsEmpty()) return;
 const FString Key = ActiveSheetDraft;
 CaptureSheetDraft();
 TSharedPtr<FJsonObject> Input;
 FText Error;
 if (!FAetherionHeroSheetForm::MakeInput(SheetDrafts.FindChecked(Key), Transport->GetSheetBasis(),
  Transport->GetSheetOptions(), Input, Error))
 {
  bSheetInvalid = true;
  Refresh();
  return;
 }
 bSheetInvalid = false;
 Transport->SubmitSheet(Input, SheetRevision);
}

void UAetherionTableScreen::OnOrder(const FString& Order)
{
 if (UGameInstance* Game = GetGameInstance())
  if (UAetherionCampaignObserver* Observer = Game->GetSubsystem<UAetherionCampaignObserver>())
   Observer->RequestOrder(Order, FString());
}

void UAetherionTableScreen::SubmitIntent()
{
 ReviewIntent = IntentBox ? IntentBox->GetText().ToString().TrimStartAndEnd() : FString();
 if (ReviewIntent.IsEmpty() || ReviewIntent.Len() > 512) return;
 bReviewing = true;
 Refresh();
}

void UAetherionTableScreen::ConfirmIntent()
{
 const FString Intent = ReviewIntent;
 bReviewing = false;
 ReviewIntent.Empty();
 if (UGameInstance* Game = GetGameInstance())
  if (UAetherionCampaignObserver* Observer = Game->GetSubsystem<UAetherionCampaignObserver>())
   Observer->RequestOrder(FString(), Intent);
}

void UAetherionTableScreen::CancelIntent() { bReviewing = false; ReviewIntent.Empty(); Refresh(); }

void UAetherionTableScreen::ConnectTable()
{
 if (UGameInstance* Game = GetGameInstance())
  if (UAetherionCampaignTransport* Transport = Game->GetSubsystem<UAetherionCampaignTransport>())
   Transport->Connect(OriginBox ? OriginBox->GetText().ToString() : FString());
}

void UAetherionTableScreen::RetryTable()
{
 if (UGameInstance* Game = GetGameInstance())
  if (UAetherionCampaignTransport* Transport = Game->GetSubsystem<UAetherionCampaignTransport>()) Transport->Retry();
}

void UAetherionTableScreen::CreateTable()
{
 CaptureLobbyDraft();
 auto ValidLine = [](const FString& Value, int32 Limit)
 {
  const FString Trimmed = Value.TrimStartAndEnd();
  if (Trimmed.IsEmpty() || Trimmed.Len() > Limit) return false;
  for (TCHAR C : Trimmed) if (C < 32 || C == 127) return false;
  return true;
 };
 bool Valid = ValidLine(DraftPremise, 1000) && DraftStarter >= 0 && DraftStarter < DraftCount;
 TArray<FAetherionHeroDraft> Heroes;
 for (int32 Index = 0; Index < DraftCount; ++Index)
 {
  const FAetherionHeroDraft& Hero = DraftHeroes[Index];
  Valid = Valid && ValidLine(Hero.Name, 60) && !Hero.Basis.IsEmpty() &&
   (Hero.Skin.TrimStartAndEnd().IsEmpty() || ValidLine(Hero.Skin, 80));
  Heroes.Add(Hero);
 }
 if (!Valid)
 {
  bLobbyInvalid = true;
  Refresh();
  return;
 }
 bLobbyInvalid = false;
 if (UGameInstance* Game = GetGameInstance())
  if (UAetherionCampaignTransport* Transport = Game->GetSubsystem<UAetherionCampaignTransport>())
   Transport->CreateGroup(Heroes, DraftStarter, DraftPremise);
}

void UAetherionTableScreen::EditTablePremise()
{
 if (UGameInstance* Game = GetGameInstance())
  if (UAetherionCampaignTransport* Transport = Game->GetSubsystem<UAetherionCampaignTransport>())
   Transport->EditPremise(PremiseBox ? PremiseBox->GetText().ToString() : FString());
}

void UAetherionTableScreen::ChangeLanguage()
{
 UGameInstance* Game = GetGameInstance();
 UAetherionLocaleSubsystem* Locale = Game ? Game->GetSubsystem<UAetherionLocaleSubsystem>() : nullptr;
 if (!Locale) return;
 const FText Origin = OriginBox ? OriginBox->GetText() : FText::GetEmpty();
 const FText Premise = PremiseBox ? PremiseBox->GetText() : FText::GetEmpty();
 const FText Intent = IntentBox ? IntentBox->GetText() : FText::GetEmpty();
 const bool WasLobby = CountBox != nullptr;
 CaptureLobbyDraft();
 if (!Locale->SetLanguage(Locale->GetActiveBackendLocale() == TEXT("ru-RU") ? TEXT("en-US") : TEXT("ru-RU"))) return;
 Refresh();
 if (OriginBox) OriginBox->SetText(Origin);
 if (PremiseBox && !WasLobby) PremiseBox->SetText(Premise);
 if (IntentBox) IntentBox->SetText(Intent);
}

void UAetherionTableScreen::Reveal()
{
 if (UGameInstance* Game = GetGameInstance())
  if (UAetherionCampaignObserver* Observer = Game->GetSubsystem<UAetherionCampaignObserver>())
   Observer->RequestReveal();
}
