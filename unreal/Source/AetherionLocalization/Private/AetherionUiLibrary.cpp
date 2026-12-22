#include "AetherionUiLibrary.h"
#include "Internationalization/Text.h"
#define LOCTEXT_NAMESPACE "Aetherion.Common"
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
 return FText::Format(UiText(TEXT("ST_UI_Combat"), TEXT("SpellSlotsRemaining")), Args);
}
FText UAetherionUiLibrary::FormatSeatPrompt(int32 SeatIndex)
{
 FFormatNamedArguments Args; Args.Add(TEXT("SeatIndex"), SeatIndex);
 return FText::Format(UiText(TEXT("ST_UI_SharedPhone"), TEXT("PttHoldPrompt")), Args);
}
FText UAetherionUiLibrary::FormatPrivateCurtain(const FString& PlayerName)
{
 FFormatNamedArguments Args; Args.Add(TEXT("PlayerName"), FText::AsCultureInvariant(PlayerName));
 return FText::Format(UiText(TEXT("ST_UI_SharedPhone"), TEXT("PrivateCurtainPrompt")), Args);
}
FText UAetherionUiLibrary::GetNetworkUnavailable() { return LOCTEXT("NetworkUnavailable", "No connection to the table server. Check Wi-Fi."); }
#undef LOCTEXT_NAMESPACE
