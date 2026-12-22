#include "AetherionUiLibrary.h"
#include "Internationalization/Text.h"
#include "Internationalization/Culture.h"
#include "Internationalization/Internationalization.h"
#include "Internationalization/StringTableCore.h"
#include "Internationalization/StringTableRegistry.h"

namespace
{
 FText FormatCountText(FName TableId, const FString& Key, double Count, FFormatNamedArguments Args)
 {
  const FStringTableConstPtr Table = FStringTableRegistry::Get().FindStringTable(TableId);
  FString SelectedKey = Key;
  // An explicit zero sentence is a catalog policy, distinct from the CLDR zero category.
  if (Count == 0 && Table.IsValid() && Table->FindEntry(Key + TEXT("Zero")).IsValid())
   SelectedKey += TEXT("Zero");
  else if (FInternationalization::Get().GetCurrentLanguage()->GetName() == TEXT("LEET"))
  {
   // UE5.9 LEET changes the plural modifier grammar itself. Generated complete
   // native-language sentences keep that grammar out of the pseudo display text.
   // The real LEET culture still transforms the selected string-table FText.
   const FCulturePtr NativeCulture = FInternationalization::Get().GetCulture(TEXT("en-US"));
   check(NativeCulture.IsValid());
   const ETextPluralForm Form = NativeCulture->GetPluralForm(Count, ETextPluralType::Cardinal);
   SelectedKey += Form == ETextPluralForm::One ? TEXT("One") : TEXT("Other");
  }
  // Never repair or replace a broken LEET modifier, bypass localization, or fall
  // back to raw syntax when generated forms are missing. UE reports the missing key.
  return FText::Format(UAetherionUiLibrary::UiText(TableId, SelectedKey), Args);
 }
}
FText UAetherionUiLibrary::UiText(FName TableId, const FString& Key) { return FText::FromStringTable(TableId, Key); }
FText UAetherionUiLibrary::BuildTurnBanner(const FString& PlayerName, const FString& HeroName, const FString& DiegeticClassName)
{
 FFormatNamedArguments Args;
 Args.Add(TEXT("PlayerName"), FText::AsCultureInvariant(PlayerName));
 Args.Add(TEXT("HeroName"), FText::AsCultureInvariant(HeroName));
 Args.Add(TEXT("DiegeticClass"), FText::AsCultureInvariant(DiegeticClassName));
 return FText::Format(UiText(TEXT("ST_UI_Combat"), TEXT("TurnBanner")), Args);
}
FText UAetherionUiLibrary::FormatSpellSlots(int32 Count)
{
 FFormatNamedArguments Args;
 // A numeric FFormatArgumentValue preserves ICU plural selection. FText::AsNumber does not.
 Args.Add(TEXT("Count"), Count);
 return FormatCountText(TEXT("ST_UI_Combat"), TEXT("SpellSlotsRemaining"), Count, MoveTemp(Args));
}
FText UAetherionUiLibrary::FormatUiCount(FName TableId, const FString& Key, double Count, const TArray<FFormatArgumentData>& AdditionalArguments)
{
 FFormatNamedArguments Args;
 for (const FFormatArgumentData& Argument : AdditionalArguments)
  Args.Add(Argument.ArgumentName, Argument.ToArgumentValue());
 Args.Add(TEXT("Count"), Count);
 return FormatCountText(TableId, Key, Count, MoveTemp(Args));
}
FText UAetherionUiLibrary::FormatMovementAvailable(int32 Count)
{
 FFormatNamedArguments Args; Args.Add(TEXT("Count"), Count);
 return FormatCountText(TEXT("ST_UI_Combat"), TEXT("MovementAvailable"), Count, MoveTemp(Args));
}
FText UAetherionUiLibrary::FormatSeatPrompt(int32 SeatIndex)
{
 FFormatNamedArguments Args; Args.Add(TEXT("SeatIndex"), SeatIndex);
 return FText::Format(UiText(TEXT("ST_UI_SharedPhone"), TEXT("PttHoldPrompt")), Args);
}
FText UAetherionUiLibrary::FormatPrivateCurtain(const FString& PlayerName)
{
 FFormatNamedArguments Args; Args.Add(TEXT("PlayerName"), FText::AsCultureInvariant(PlayerName));
 return FText::Format(UiText(TEXT("ST_UI_SharedPhone"), TEXT("PrivateCurtainHandover")), Args);
}
FText UAetherionUiLibrary::GetNetworkUnavailable() { return UiText(TEXT("ST_UI_Common"), TEXT("NetworkUnavailable")); }
