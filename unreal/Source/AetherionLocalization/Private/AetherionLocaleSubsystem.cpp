#include "AetherionLocaleSubsystem.h"
#include "Internationalization/Internationalization.h"
#include "Internationalization/Culture.h"
#include "Kismet/KismetInternationalizationLibrary.h"
bool UAetherionLocaleSubsystem::SetLanguage(const FString& CultureCode, bool SaveToConfig)
{
 if (CultureCode != TEXT("ru-RU") && CultureCode != TEXT("en-US")) return false;
 if (!UKismetInternationalizationLibrary::SetCurrentCulture(CultureCode, SaveToConfig)) return false;
 OnCultureChanged.Broadcast(CultureCode);
 return true;
}
FString UAetherionLocaleSubsystem::GetActiveBackendLocale() const
{
 return FInternationalization::Get().GetCurrentCulture()->GetName().StartsWith(TEXT("ru")) ? TEXT("ru-RU") : TEXT("en-US");
}
