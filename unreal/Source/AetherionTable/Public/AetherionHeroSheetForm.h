#pragma once

#include "CoreMinimal.h"

class UWidgetTree;
class UVerticalBox;
class UEditableTextBox;
class UComboBoxString;
class UCheckBox;
class FJsonObject;

// Keep one draft per seat in the caller. Capture before removing or rebuilding the form.
struct AETHERIONTABLE_API FAetherionHeroSheetDraft
{
 TMap<FString, FString> Values;
 TMap<FString, TArray<FString>> Lists;
 TMap<FString, bool> Flags;
 TMap<FString, FString> FeatureNames;
};

// Labels are localized FText, keyed by the field name or option ID. Supply labels for
// entries not covered by the existing Unreal string tables. Options come from the view.
struct AETHERIONTABLE_API FAetherionHeroSheetOptions
{
 TMap<FString, FText> Labels;
 TArray<FString> Spells;
 TArray<FString> Masteries;
 TArray<FString> FeatureKeys;
 int32 MasteryLimit = 0;
 bool bCanPrepareCure = false;
 bool bStartingGold = false;
 int64 ClassCp = 0;
 int64 BackgroundCp = 0;
};

// The caller owns the widget tree and draft. Build appends controls to the supplied box.
// A form instance tracks the controls of its most recent Build only.
class AETHERIONTABLE_API FAetherionHeroSheetForm
{
public:
 bool Build(UWidgetTree* Tree, UVerticalBox* Box, const FString& Basis,
  const FAetherionHeroSheetOptions& Options, const FAetherionHeroSheetDraft& Draft, FText& Error);
 void Capture(FAetherionHeroSheetDraft& Draft) const;
 static bool MakeInput(const FAetherionHeroSheetDraft& Draft, const FString& Basis,
  const FAetherionHeroSheetOptions& Options, TSharedPtr<FJsonObject>& Input, FText& Error);

private:
 TMap<FString, TWeakObjectPtr<UEditableTextBox>> TextFields;
 TMap<FString, TWeakObjectPtr<UComboBoxString>> Selections;
 TMap<FString, TArray<FString>> SelectionIds;
 TMap<FString, TWeakObjectPtr<UCheckBox>> Flags;
 TMap<FString, TMap<FString, TWeakObjectPtr<UCheckBox>>> Checks;
 TMap<FString, TWeakObjectPtr<UEditableTextBox>> FeatureFields;
};
