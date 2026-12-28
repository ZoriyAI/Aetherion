#include "AetherionHeroSheetForm.h"
#include "AetherionUiLibrary.h"
#include "Blueprint/WidgetTree.h"
#include "Components/CheckBox.h"
#include "Components/ComboBoxString.h"
#include "Components/EditableTextBox.h"
#include "Components/HorizontalBox.h"
#include "Components/TextBlock.h"
#include "Components/VerticalBox.h"
#include "Dom/JsonObject.h"

namespace
{
 const TArray<FString> Abilities = {TEXT("strength"), TEXT("dexterity"), TEXT("constitution"),
  TEXT("intelligence"), TEXT("wisdom"), TEXT("charisma")};
 const TArray<FString> Skills = {TEXT("ACROBATICS"), TEXT("ANIMAL_HANDLING"), TEXT("ARCANA"),
  TEXT("ATHLETICS"), TEXT("DECEPTION"), TEXT("HISTORY"), TEXT("INSIGHT"), TEXT("INTIMIDATION"),
  TEXT("INVESTIGATION"), TEXT("MEDICINE"), TEXT("NATURE"), TEXT("PERCEPTION"), TEXT("PERFORMANCE"),
  TEXT("PERSUASION"), TEXT("RELIGION"), TEXT("SLEIGHT_OF_HAND"), TEXT("STEALTH"), TEXT("SURVIVAL")};
 const TArray<FString> Backgrounds = {TEXT("ACOLYTE"), TEXT("CRIMINAL"), TEXT("SAGE"), TEXT("SOLDIER")};
 const TArray<FString> Armors = {TEXT("NONE"), TEXT("PADDED"), TEXT("LEATHER"), TEXT("STUDDED_LEATHER"),
  TEXT("HIDE"), TEXT("CHAIN_SHIRT"), TEXT("SCALE_MAIL"), TEXT("BREASTPLATE"), TEXT("HALF_PLATE"),
  TEXT("RING_MAIL"), TEXT("CHAIN_MAIL"), TEXT("SPLINT"), TEXT("PLATE")};
 const TMap<FString, FString> SkillNames = {
  {TEXT("ACROBATICS"), TEXT("Acrobatics")}, {TEXT("ANIMAL_HANDLING"), TEXT("AnimalHandling")},
  {TEXT("ARCANA"), TEXT("Arcana")}, {TEXT("ATHLETICS"), TEXT("Athletics")},
  {TEXT("DECEPTION"), TEXT("Deception")}, {TEXT("HISTORY"), TEXT("History")},
  {TEXT("INSIGHT"), TEXT("Insight")}, {TEXT("INTIMIDATION"), TEXT("Intimidation")},
  {TEXT("INVESTIGATION"), TEXT("Investigation")}, {TEXT("MEDICINE"), TEXT("Medicine")},
  {TEXT("NATURE"), TEXT("Nature")}, {TEXT("PERCEPTION"), TEXT("Perception")},
  {TEXT("PERFORMANCE"), TEXT("Performance")}, {TEXT("PERSUASION"), TEXT("Persuasion")},
  {TEXT("RELIGION"), TEXT("Religion")}, {TEXT("SLEIGHT_OF_HAND"), TEXT("SleightOfHand")},
  {TEXT("STEALTH"), TEXT("Stealth")}, {TEXT("SURVIVAL"), TEXT("Survival")}};
 const TMap<FString, FString> ClassSkills = {
  {TEXT("BARBARIAN"), TEXT("ANIMAL_HANDLING ATHLETICS INTIMIDATION NATURE PERCEPTION SURVIVAL")},
  {TEXT("CLERIC"), TEXT("HISTORY INSIGHT MEDICINE PERSUASION RELIGION")},
  {TEXT("DRUID"), TEXT("ANIMAL_HANDLING ARCANA INSIGHT MEDICINE NATURE PERCEPTION RELIGION SURVIVAL")},
  {TEXT("FIGHTER"), TEXT("ACROBATICS ANIMAL_HANDLING ATHLETICS HISTORY INSIGHT INTIMIDATION PERSUASION PERCEPTION SURVIVAL")},
  {TEXT("MONK"), TEXT("ACROBATICS ATHLETICS HISTORY INSIGHT RELIGION STEALTH")},
  {TEXT("PALADIN"), TEXT("ATHLETICS INSIGHT INTIMIDATION MEDICINE PERSUASION RELIGION")},
  {TEXT("RANGER"), TEXT("ANIMAL_HANDLING ATHLETICS INSIGHT INVESTIGATION NATURE PERCEPTION STEALTH SURVIVAL")},
  {TEXT("ROGUE"), TEXT("ACROBATICS ATHLETICS DECEPTION INSIGHT INTIMIDATION INVESTIGATION PERCEPTION PERSUASION SLEIGHT_OF_HAND STEALTH")},
  {TEXT("SORCERER"), TEXT("ARCANA DECEPTION INSIGHT INTIMIDATION PERSUASION RELIGION")},
  {TEXT("WARLOCK"), TEXT("ARCANA DECEPTION HISTORY INTIMIDATION INVESTIGATION NATURE RELIGION")},
  {TEXT("WIZARD"), TEXT("ARCANA HISTORY INSIGHT INVESTIGATION MEDICINE NATURE RELIGION")}};
 const TMap<FString, FString> BackgroundSkills = {
  {TEXT("ACOLYTE"), TEXT("INSIGHT RELIGION")}, {TEXT("CRIMINAL"), TEXT("SLEIGHT_OF_HAND STEALTH")},
  {TEXT("SAGE"), TEXT("ARCANA HISTORY")}, {TEXT("SOLDIER"), TEXT("ATHLETICS INTIMIDATION")}};

 TArray<FString> Split(const FString& Words)
 {
  TArray<FString> Result;
  Words.ParseIntoArray(Result, TEXT(" "), true);
  return Result;
 }
 bool KnownBasis(const FString& Basis) { return Basis == TEXT("BARD") || ClassSkills.Contains(Basis); }
 TArray<FString> AllowedSkills(const FString& Basis)
 {
  if (Basis == TEXT("BARD")) return Skills;
  const FString* Found = ClassSkills.Find(Basis);
  return Found ? Split(*Found) : TArray<FString>();
 }
 int32 SkillCount(const FString& Basis)
 {
  return Basis == TEXT("BARD") || Basis == TEXT("RANGER") ? 3 : Basis == TEXT("ROGUE") ? 4 : 2;
 }
 TArray<FString> Orders(const FString& Basis)
 {
  if (Basis == TEXT("CLERIC")) return {TEXT("PROTECTOR"), TEXT("THAUMATURGE")};
  if (Basis == TEXT("DRUID")) return {TEXT("WARDEN"), TEXT("MAGICIAN")};
  return {TEXT("NONE")};
 }
 TArray<FString> Defenses(const FString& Basis)
 {
  TArray<FString> Result = {TEXT("STANDARD")};
  if (Basis == TEXT("BARBARIAN") || Basis == TEXT("MONK")) Result.Add(Basis);
  return Result;
 }
 FText CanonicalLabel(const FString& Key, const FAetherionHeroSheetOptions& Options)
 {
  if (const FText* Label = Options.Labels.Find(Key)) return *Label;
  if (Abilities.Contains(Key))
  {
   FString Name = Key;
   Name[0] = FChar::ToUpper(Name[0]);
   return UAetherionUiLibrary::UiText(TEXT("ST_UI_SharedPhone"), TEXT("Party") + Name);
  }
  if (const FString* Name = SkillNames.Find(Key))
   return UAetherionUiLibrary::UiText(TEXT("ST_UI_SharedPhone"), TEXT("PartyDetail") + *Name);
  if (Key == TEXT("background")) return UAetherionUiLibrary::UiText(TEXT("ST_UI_SharedPhone"), TEXT("PartyBackground"));
  if (Key == TEXT("classSkills")) return UAetherionUiLibrary::UiText(TEXT("ST_UI_Common"), TEXT("SoloPlaySkills"));
  if (Key == TEXT("expertise")) return UAetherionUiLibrary::UiText(TEXT("ST_UI_Common"), TEXT("SoloPlayExpertiseDescription"));
  if (Key == TEXT("shield")) return UAetherionUiLibrary::UiText(TEXT("ST_UI_Combat"), TEXT("Shield"));
  return FText::GetEmpty();
 }
 bool ValidSelection(const FString& Value, const TArray<FString>& Allowed) { return Allowed.Contains(Value); }
 bool ValidList(const TArray<FString>& Values, const TArray<FString>& Allowed, int32 Count)
 {
  if (Values.Num() != Count) return false;
  TSet<FString> Seen;
  for (const FString& Value : Values)
  {
   if (!Allowed.Contains(Value) || Seen.Contains(Value)) return false;
   Seen.Add(Value);
  }
  return true;
 }
 void SetError(FText& Error)
 {
  Error = UAetherionUiLibrary::UiText(TEXT("ST_UI_SharedPhone"), TEXT("PartyErrorCharacterChoice"));
 }
}

bool FAetherionHeroSheetForm::Build(UWidgetTree* Tree, UVerticalBox* Box, const FString& Basis,
 const FAetherionHeroSheetOptions& Options, const FAetherionHeroSheetDraft& Draft, FText& Error)
{
 TextFields.Reset(); Selections.Reset(); SelectionIds.Reset(); Flags.Reset(); Checks.Reset(); FeatureFields.Reset();
 Error = FText::GetEmpty();
 if (!Tree || !Box || !KnownBasis(Basis)) { SetError(Error); return false; }

 // Resolve all labels before adding widgets so a missing translation cannot create a partial form.
 TArray<FString> Needed = Abilities;
 Needed.Append(Backgrounds); Needed.Append(Armors); Needed.Append(AllowedSkills(Basis));
 if (Basis == TEXT("ROGUE")) Needed.Append(Skills);
 Needed.Append(Orders(Basis)); Needed.Append(Defenses(Basis));
 Needed.Append({TEXT("background"), TEXT("classSkills"), TEXT("armor"), TEXT("shield"), TEXT("defense"), TEXT("order")});
 if (Basis == TEXT("ROGUE")) Needed.Add(TEXT("expertise"));
 Needed.Append(Options.Spells); Needed.Append(Options.Masteries); Needed.Append(Options.FeatureKeys);
 if (Options.bCanPrepareCure) Needed.Add(TEXT("preparedCureWounds"));
 if (Options.bStartingGold) Needed.Append({TEXT("classGold"), TEXT("backgroundGold")});
 if (Options.Spells.Num()) Needed.Add(TEXT("spells"));
 if (Options.Masteries.Num()) Needed.Add(TEXT("masteries"));
 if (Options.FeatureKeys.Num()) Needed.Add(TEXT("featureAlias"));
 for (const FString& Key : Needed)
 {
  if (CanonicalLabel(Key, Options).IsEmpty())
  {
   Error = FText::FromString(FString::Printf(TEXT("Missing localized label: %s"), *Key));
   return false;
  }
 }
 auto AddLabel = [&](const FText& Text)
 {
  UTextBlock* Label = Tree->ConstructWidget<UTextBlock>();
  Label->SetText(Text); Label->SetAutoWrapText(true); Box->AddChildToVerticalBox(Label);
 };
 auto Label = [&](const FString& Key) { return CanonicalLabel(Key, Options); };
 for (const FString& Key : Abilities)
 {
  AddLabel(Label(Key));
  UEditableTextBox* Field = Tree->ConstructWidget<UEditableTextBox>();
  Field->SetText(FText::AsCultureInvariant(Draft.Values.FindRef(Key)));
  Box->AddChildToVerticalBox(Field); TextFields.Add(Key, Field);
 }
 auto Select = [&](const FString& Key, const TArray<FString>& Choices)
 {
  AddLabel(Label(Key));
  UComboBoxString* Combo = Tree->ConstructWidget<UComboBoxString>();
  Combo->AddOption(UAetherionUiLibrary::UiText(TEXT("ST_UI_Common"), TEXT("SoloChoose")).ToString());
  int32 Selected = 0;
  for (int32 Index = 0; Index < Choices.Num(); ++Index)
  {
   Combo->AddOption(Label(Choices[Index]).ToString());
   if (Draft.Values.FindRef(Key) == Choices[Index]) Selected = Index + 1;
  }
  Combo->SetSelectedIndex(Selected);
  Box->AddChildToVerticalBox(Combo); Selections.Add(Key, Combo); SelectionIds.Add(Key, Choices);
 };
 auto Check = [&](const FString& Group, const FString& Key, const FText& Text, bool bChecked)
 {
  UHorizontalBox* Row = Tree->ConstructWidget<UHorizontalBox>();
  UCheckBox* CheckBox = Tree->ConstructWidget<UCheckBox>();
  CheckBox->SetIsChecked(bChecked);
  Row->AddChildToHorizontalBox(CheckBox);
  UTextBlock* Caption = Tree->ConstructWidget<UTextBlock>(); Caption->SetText(Text);
  Row->AddChildToHorizontalBox(Caption); Box->AddChildToVerticalBox(Row);
  if (Group.IsEmpty()) Flags.Add(Key, CheckBox); else Checks.FindOrAdd(Group).Add(Key, CheckBox);
 };
 auto CheckGroup = [&](const FString& Key, const TArray<FString>& Choices)
 {
  AddLabel(Label(Key));
  for (const FString& Choice : Choices)
   Check(Key, Choice, Label(Choice), Draft.Lists.FindRef(Key).Contains(Choice));
 };
 Select(TEXT("background"), Backgrounds);
 CheckGroup(TEXT("classSkills"), AllowedSkills(Basis));
 if (Basis == TEXT("ROGUE")) CheckGroup(TEXT("expertise"), Skills);
 Select(TEXT("armor"), Armors);
 Check(FString(), TEXT("shield"), Label(TEXT("shield")), Draft.Flags.FindRef(TEXT("shield")));
 Select(TEXT("defense"), Defenses(Basis));
 Select(TEXT("order"), Orders(Basis));
 if (Options.bStartingGold)
 {
  auto GoldLabel = [&](const FString& Key, int64 Amount)
  {
   return FText::Format(FText::FromString(TEXT("{0} · {1} {2}")), Label(Key), FText::AsNumber(Amount),
    UAetherionUiLibrary::UiText(TEXT("ST_UI_SharedPhone"), TEXT("S4Copper")));
  };
  Check(FString(), TEXT("classGold"), GoldLabel(TEXT("classGold"), Options.ClassCp), Draft.Flags.FindRef(TEXT("classGold")));
  Check(FString(), TEXT("backgroundGold"), GoldLabel(TEXT("backgroundGold"), Options.BackgroundCp), Draft.Flags.FindRef(TEXT("backgroundGold")));
 }
 if (Options.bCanPrepareCure)
  Check(FString(), TEXT("preparedCureWounds"), Label(TEXT("preparedCureWounds")), Draft.Flags.FindRef(TEXT("preparedCureWounds")));
 if (Options.Spells.Num()) CheckGroup(TEXT("spells"), Options.Spells);
 if (Options.Masteries.Num()) CheckGroup(TEXT("masteries"), Options.Masteries);
 for (const FString& Key : Options.FeatureKeys)
 {
  AddLabel(FText::Format(FText::FromString(TEXT("{0} · {1}")), Label(TEXT("featureAlias")), Label(Key)));
  UEditableTextBox* Field = Tree->ConstructWidget<UEditableTextBox>();
  Field->SetText(FText::AsCultureInvariant(Draft.FeatureNames.FindRef(Key)));
  Box->AddChildToVerticalBox(Field); FeatureFields.Add(Key, Field);
 }
 return true;
}

void FAetherionHeroSheetForm::Capture(FAetherionHeroSheetDraft& Draft) const
{
 for (const auto& Pair : TextFields)
  if (Pair.Value.IsValid()) Draft.Values.Add(Pair.Key, Pair.Value->GetText().ToString());
 for (const auto& Pair : Selections)
 {
  if (!Pair.Value.IsValid()) continue;
  const TArray<FString>* Ids = SelectionIds.Find(Pair.Key);
  const int32 Index = Pair.Value->GetSelectedIndex() - 1;
  Draft.Values.Add(Pair.Key, Ids && Ids->IsValidIndex(Index) ? (*Ids)[Index] : FString());
 }
 for (const auto& Pair : Flags)
  if (Pair.Value.IsValid()) Draft.Flags.Add(Pair.Key, Pair.Value->IsChecked());
 for (const auto& Group : Checks)
 {
  TArray<FString> Values;
  for (const auto& Pair : Group.Value)
   if (Pair.Value.IsValid() && Pair.Value->IsChecked()) Values.Add(Pair.Key);
  Values.Sort();
  Draft.Lists.Add(Group.Key, MoveTemp(Values));
 }
 for (const auto& Pair : FeatureFields)
  if (Pair.Value.IsValid()) Draft.FeatureNames.Add(Pair.Key, Pair.Value->GetText().ToString().TrimStartAndEnd());
}

bool FAetherionHeroSheetForm::MakeInput(const FAetherionHeroSheetDraft& Draft, const FString& Basis,
 const FAetherionHeroSheetOptions& Options, TSharedPtr<FJsonObject>& Input, FText& Error)
{
 Input.Reset();
 Error = FText::GetEmpty();
 auto Invalid = [&]() { SetError(Error); return false; };
 if (!KnownBasis(Basis)) return Invalid();
 TSharedPtr<FJsonObject> Result = MakeShared<FJsonObject>();
 for (const FString& Key : Abilities)
 {
  const FString Text = Draft.Values.FindRef(Key).TrimStartAndEnd();
  if (Text.IsEmpty() || Text.Len() > 2) return Invalid();
  for (TCHAR C : Text) if (C < '0' || C > '9') return Invalid();
  const int32 Score = FCString::Atoi(*Text);
  if (Score < 1 || Score > 20) return Invalid();
  Result->SetNumberField(Key, Score);
 }
 const FString Background = Draft.Values.FindRef(TEXT("background"));
 const FString Armor = Draft.Values.FindRef(TEXT("armor"));
 const FString Defense = Draft.Values.FindRef(TEXT("defense"));
 const FString Order = Draft.Values.FindRef(TEXT("order"));
 if (!ValidSelection(Background, Backgrounds) || !ValidSelection(Armor, Armors) ||
  !ValidSelection(Defense, Defenses(Basis)) || !ValidSelection(Order, Orders(Basis))) return Invalid();
 const bool bShield = Draft.Flags.FindRef(TEXT("shield"));
 if ((Defense != TEXT("STANDARD") && Armor != TEXT("NONE")) || (Defense == TEXT("MONK") && bShield))
  return Invalid();
 const TArray<FString> ClassChoices = Draft.Lists.FindRef(TEXT("classSkills"));
 const TArray<FString> Expertise = Draft.Lists.FindRef(TEXT("expertise"));
 if (!ValidList(ClassChoices, AllowedSkills(Basis), SkillCount(Basis))) return Invalid();
 TArray<FString> Proficient = ClassChoices;
 if (const FString* Granted = BackgroundSkills.Find(Background)) Proficient.Append(Split(*Granted));
 if (!ValidList(Expertise, Proficient, Basis == TEXT("ROGUE") ? 2 : 0)) return Invalid();

 auto SetList = [&](const FString& Key, const TArray<FString>& Values)
 {
  TArray<TSharedPtr<FJsonValue>> Array;
  for (const FString& Value : Values) Array.Add(MakeShared<FJsonValueString>(Value));
  Result->SetArrayField(Key, Array);
 };
 SetList(TEXT("classSkills"), ClassChoices);
 SetList(TEXT("expertise"), Expertise);
 Result->SetStringField(TEXT("background"), Background);
 if (Armor == TEXT("NONE")) Result->SetField(TEXT("armor"), MakeShared<FJsonValueNull>());
 else Result->SetStringField(TEXT("armor"), Armor);
 Result->SetBoolField(TEXT("shield"), bShield);
 Result->SetStringField(TEXT("defense"), Defense);
 Result->SetStringField(TEXT("order"), Order);

 const bool bClassGold = Options.bStartingGold && Draft.Flags.FindRef(TEXT("classGold"));
 const bool bBackgroundGold = Options.bStartingGold && Draft.Flags.FindRef(TEXT("backgroundGold"));
 if (bClassGold && (Armor != TEXT("NONE") || bShield)) return Invalid();
 if (bClassGold) Result->SetBoolField(TEXT("classGold"), true);
 if (bBackgroundGold) Result->SetBoolField(TEXT("backgroundGold"), true);
 if (Options.bCanPrepareCure && Draft.Flags.FindRef(TEXT("preparedCureWounds")))
  Result->SetBoolField(TEXT("preparedCureWounds"), true);
 auto OptionalList = [&](const FString& Key, const TArray<FString>& Allowed, int32 Limit)
 {
  const TArray<FString> Values = Draft.Lists.FindRef(Key);
  if (Values.Num() > Limit || !ValidList(Values, Allowed, Values.Num())) return false;
  if (Values.Num()) SetList(Key, Values);
  return true;
 };
 if (!OptionalList(TEXT("spells"), Options.Spells, Options.Spells.Num()) ||
  !OptionalList(TEXT("masteries"), Options.Masteries, Options.MasteryLimit)) return Invalid();
 TSharedPtr<FJsonObject> Names = MakeShared<FJsonObject>();
 for (const FString& Key : Options.FeatureKeys)
 {
  const FString Name = Draft.FeatureNames.FindRef(Key).TrimStartAndEnd();
  if (Name.IsEmpty()) continue;
  if (Name.Len() > 60) return Invalid();
  for (TCHAR C : Name) if (C < 32 || C == 127) return Invalid();
  Names->SetStringField(Key, Name);
 }
 if (Names->Values.Num()) Result->SetObjectField(TEXT("featureNames"), Names);
 Input = Result;
 return true;
}
