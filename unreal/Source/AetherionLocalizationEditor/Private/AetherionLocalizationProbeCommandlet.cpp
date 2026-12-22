#include "AetherionLocalizationProbeCommandlet.h"
#include "AetherionUiLibrary.h"
#include "AetherionLocaleSubsystem.h"
#include "Engine/GameInstance.h"
#include "Internationalization/Internationalization.h"
#include "Internationalization/Culture.h"
#include "Internationalization/TextLocalizationManager.h"
#include "Misc/Paths.h"
#include "Misc/FileHelper.h"
#include "Misc/CommandLine.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"

UAetherionLocalizationProbeCommandlet::UAetherionLocalizationProbeCommandlet()
{
 IsClient = false; IsServer = false; IsEditor = true; LogToConsole = true;
}
int32 UAetherionLocalizationProbeCommandlet::Main(const FString& Params)
{
 const FString StartupCulture = FInternationalization::Get().GetCurrentCulture()->GetName();
 // Editor commandlet startup can choose the engine's parent-language fallback.
 // Explicitly apply the requested game culture before testing the compiled target.
 FString RequestedCulture;
 if (FParse::Value(FCommandLine::Get(), TEXT("culture="), RequestedCulture))
  FInternationalization::Get().SetCurrentCulture(RequestedCulture);
 FTextLocalizationManager::Get().WaitForAsyncTasks();
 const FString Culture = FInternationalization::Get().GetCurrentCulture()->GetName();
 const bool Leet = Culture == TEXT("LEET");
 auto LoadCulture = [](const FString& Name)
 {
  FTextLocalizationManager::Get().WaitForAsyncTasks();
  const FString File = FPaths::ProjectContentDir() / TEXT("Localization/Game") / Name / TEXT("Game.locres");
  if (FPaths::FileExists(File)) FTextLocalizationManager::Get().UpdateFromLocalizationResource(File);
 };
 LoadCulture(Culture);
 TSharedRef<FJsonObject> Report = MakeShared<FJsonObject>();
 Report->SetStringField(TEXT("culture"), Culture);
 Report->SetStringField(TEXT("editorStartupCulture"), StartupCulture);
 const FText EndTurn = UAetherionUiLibrary::UiText(TEXT("ST_UI_Combat"), TEXT("EndTurn"));
 const FString Banner = UAetherionUiLibrary::BuildTurnBanner(TEXT("PlayerQA"), TEXT("HeroQA"), TEXT("DiegeticQA")).ToString();
 Report->SetStringField(TEXT("endTurn"), EndTurn.ToString());
 Report->SetStringField(TEXT("turnBanner"), Banner);
 Report->SetStringField(TEXT("networkError"), UAetherionUiLibrary::GetNetworkUnavailable().ToString());
 bool Ok = Banner.Contains(TEXT("PlayerQA")) && Banner.Contains(TEXT("HeroQA")) && Banner.Contains(TEXT("DiegeticQA"));
 if (Culture == TEXT("ru-RU")) Ok &= EndTurn.ToString() == TEXT("Завершить ход");
 else if (Culture == TEXT("en-US")) Ok &= EndTurn.ToString() == TEXT("End turn");
 else Ok &= Leet && EndTurn.ToString() != TEXT("End turn");
 TArray<TSharedPtr<FJsonValue>> Samples;
 const int32 Counts[] = {0,1,2,4,5,11,21};
 const TCHAR* Russian[] = {TEXT("0 ячеек"),TEXT("1 ячейка"),TEXT("2 ячейки"),TEXT("4 ячейки"),TEXT("5 ячеек"),TEXT("11 ячеек"),TEXT("21 ячейка")};
 for (int32 Index=0; Index<UE_ARRAY_COUNT(Counts); ++Index)
 {
  const FString Actual = UAetherionUiLibrary::FormatSpellSlots(Counts[Index]).ToString();
  if (Culture == TEXT("ru-RU")) Ok &= Actual == Russian[Index];
  else if (!Leet) Ok &= Actual == FString::FromInt(Counts[Index]) + (Counts[Index] == 1 ? TEXT(" slot") : TEXT(" slots"));
  Samples.Add(MakeShared<FJsonValueString>(Actual));
 }
 Report->SetArrayField(TEXT("spellSlots"), Samples);
 if (!Leet)
 {
  UGameInstance* Game = NewObject<UGameInstance>();
  UAetherionLocaleSubsystem* Locale = NewObject<UAetherionLocaleSubsystem>(Game);
  const bool English = Locale->SetLanguage(TEXT("en-US"), false); LoadCulture(TEXT("en-US"));
  const FString LiveEnglish = EndTurn.ToString();
  const bool RussianSet = Locale->SetLanguage(TEXT("ru-RU"), false); LoadCulture(TEXT("ru-RU"));
  const FString LiveRussian = EndTurn.ToString();
  const bool SwitchOk = English && RussianSet && LiveEnglish == TEXT("End turn") && LiveRussian == TEXT("Завершить ход") && Locale->GetActiveBackendLocale() == TEXT("ru-RU") && !Locale->SetLanguage(TEXT("de-DE"), false);
  Report->SetBoolField(TEXT("heldFTextRuntimeSwitch"), SwitchOk); Ok &= SwitchOk;
 }
 const bool BlueprintApi = UAetherionLocaleSubsystem::StaticClass()->FindFunctionByName(TEXT("SetLanguage")) != nullptr && UAetherionUiLibrary::StaticClass()->FindFunctionByName(TEXT("FormatSpellSlots")) != nullptr;
 Report->SetBoolField(TEXT("blueprintApiReflected"), BlueprintApi); Ok &= BlueprintApi;
 Report->SetBoolField(TEXT("pass"), Ok);
 Report->SetStringField(TEXT("boundary"), TEXT("Native commandlet loads compiled .locres explicitly, checks FText, formatting and subsystem. No UMG, network, cooked package or game port acceptance."));
 FString Json; const auto Writer = TJsonWriterFactory<>::Create(&Json); FJsonSerializer::Serialize(Report, Writer);
 FString Receipt; if (!FParse::Value(*Params, TEXT("Receipt="), Receipt)) return 2;
 if (!FFileHelper::SaveStringToFile(Json, *Receipt, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM)) return 3;
 UE_LOG(LogTemp, Display, TEXT("Aetherion localization probe culture=%s pass=%d"), *Culture, Ok);
 return Ok ? 0 : 1;
}
