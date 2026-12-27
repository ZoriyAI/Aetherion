  // Read test expectations only in the editor probe. Display text comes from the compiled String Table.
  {
   FString Json;
   TSharedPtr<FJsonObject> Entries;
   if (!FFileHelper::LoadFileToString(Json, *(FPaths::ProjectDir() / TEXT("Pilot2Expected.json"))) ||
       !FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Json), Entries) || !Entries.IsValid())
    return 2;
   TMap<FString, FText> Held;
   for (const auto& Pair : Entries->Values)
    Held.Add(FString(*Pair.Key), UAetherionUiLibrary::UiText(TEXT("ST_UI_Pilot2"), FString(*Pair.Key)));
   FFormatNamedArguments Args;
   Args.Add(TEXT("Action"), Held.FindChecked(TEXT("Code.SACRED_FLAME")));
   Args.Add(TEXT("Target"), FText::AsCultureInvariant(TEXT("Мира QA")));
   Args.Add(TEXT("Cost"), Held.FindChecked(TEXT("Code.SACRED_FLAMECost")));
   const FText Control = FText::Format(Held.FindChecked(TEXT("Format.TargetAction")), Args);
   // Exercise the native widget data path without rendering or touching a campaign.
   UTexture2D* Plate = FImageUtils::ImportFileAsTexture2D(FPaths::ProjectDir() / TEXT("HearthBrass.png"));
   if (!Plate || Plate->GetSizeX() != 672 || Plate->GetSizeY() != 139) return 4;
   UButton* Button = NewObject<UButton>();
   UTextBlock* Caption = NewObject<UTextBlock>(Button);
   Caption->SetText(Held.FindChecked(TEXT("Label.reveal")));
   Button->SetContent(Caption);
   FSlateBrush Brush;
   Brush.SetResourceObject(Plate);
   Brush.DrawAs = ESlateBrushDrawType::Box;
   Brush.Margin = FMargin(.13f, .24f);
   FButtonStyle Style = Button->GetStyle();
   Style.SetNormal(Brush);
   Brush.TintColor = FLinearColor(1.15f, 1.1f, 1.f);
   Style.SetHovered(Brush);
   Brush.TintColor = FLinearColor(.72f, .72f, .72f);
   Style.SetPressed(Brush);
   Brush.TintColor = FLinearColor(.55f, .55f, .55f, .55f);
   Style.SetDisabled(Brush);
   Button->SetStyle(Style);
   const FButtonStyle& Actual = Button->GetStyle();
   for (const FSlateBrush* State : {&Actual.Normal, &Actual.Hovered, &Actual.Pressed, &Actual.Disabled})
    Check(State->GetResourceObject() == Plate && State->DrawAs == ESlateBrushDrawType::Box, TEXT("Pilot 2 nine-slice texture"));
   auto ApplyAvailability = [Button](bool Disabled, bool Pending) { Button->SetIsEnabled(!Disabled && !Pending); };
   ApplyAvailability(true, true);
   Check(!Button->GetIsEnabled(), TEXT("Pending must disable"));
   ApplyAvailability(true, false);
   Check(!Button->GetIsEnabled(), TEXT("Completing a request must preserve disabled state"));
   ApplyAvailability(false, true);
   Check(!Button->GetIsEnabled(), TEXT("Pending must block a legal action"));
   ApplyAvailability(false, false);
   Check(Button->GetIsEnabled(), TEXT("Idle legal action"));
   Report->SetNumberField(TEXT("pilotBrushStates"), 4);
   int32 Comparisons = 0;
   for (const TCHAR* Code : {TEXT("en-US"), TEXT("ru-RU"), TEXT("en-US")})
   {
    if (!Locale->SetLanguage(Code, false)) return 3;
    LoadCulture(Code);
    for (const auto& Pair : Entries->Values)
    {
     const FString Expected = Pair.Value->AsObject()->GetStringField(Code);
     const bool Matches = Held.FindChecked(FString(*Pair.Key)).ToString().Equals(Expected, ESearchCase::CaseSensitive);
     Check(Matches, FString::Printf(TEXT("Pilot 2 %s mismatch %s"), Code, *Pair.Key));
     ++Comparisons;
    }
    const FString Reveal = Caption->GetText().ToString();
    Check(Button->GetContent() == Caption && Reveal == Entries->GetObjectField(TEXT("Label.reveal"))->GetStringField(Code),
          TEXT("Pilot 2 held UMG handoff label"));
    Report->SetStringField(FString(TEXT("pilotReveal.")) + Code, Reveal);
    const bool Russian = FCString::Strcmp(Code, TEXT("ru-RU")) == 0;
    const FString ExpectedLabel = Russian ? TEXT("Священное пламя · Цель: Мира QA · ") : TEXT("Sacred Flame · Target: Мира QA · ");
    const FString ExpectedCost = Entries->GetObjectField(TEXT("Code.SACRED_FLAMECost"))->GetStringField(Code);
    Check(Control.ToString() == ExpectedLabel + ExpectedCost, TEXT("Pilot 2 held target button text"));
    Report->SetStringField(FString(TEXT("pilotButton.")) + Code, Control.ToString());
   }
   Report->SetNumberField(TEXT("pilotComparisons"), Comparisons);
  }
