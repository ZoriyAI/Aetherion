#include "AetherionLocalizationProbeCommandlet.h"
#include "AetherionUiLibrary.h"
#include "AetherionLocaleSubsystem.h"
#include "Engine/GameInstance.h"
#include "Internationalization/Internationalization.h"
#include "Internationalization/Culture.h"
#include "Internationalization/TextLocalizationManager.h"
#include "Internationalization/LocTesting.h"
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
 TArray<TSharedPtr<FJsonValue>> Failures;
 auto Check = [&](bool Passed, const FString& Description)
 {
  if (!Passed) Failures.Add(MakeShared<FJsonValueString>(Description));
  Ok &= Passed;
 };
 const int32 Counts[] = {0,1,2,4,5,11,14,21,22,25,101,111};
 TArray<TSharedPtr<FJsonValue>> Samples;
 TArray<TSharedPtr<FJsonValue>> RawSamples;
 bool RawPluralPass = true;
 for (const int32 Count : Counts)
 {
  Samples.Add(MakeShared<FJsonValueString>(UAetherionUiLibrary::FormatSpellSlots(Count).ToString()));
  FFormatNamedArguments Args; Args.Add(TEXT("Count"), Count);
  const FString Raw = FText::Format(UAetherionUiLibrary::UiText(TEXT("ST_UI_Combat"), TEXT("SpellSlotsRemaining")), Args).ToString();
  RawSamples.Add(MakeShared<FJsonValueString>(Raw));
  RawPluralPass &= !Raw.Contains(TEXT("|")) && !Raw.Contains(TEXT("{")) && !Raw.Contains(TEXT("}"));
 }
 Report->SetArrayField(TEXT("spellSlots"), Samples);
 Report->SetArrayField(TEXT("rawEngineSpellSlots"), RawSamples);
 Report->SetBoolField(TEXT("rawEnginePluralPass"), RawPluralPass);
 const bool RawGate = FParse::Param(*Params, TEXT("RawPluralGate"));
 if (RawGate) Check(RawPluralPass, TEXT("Raw engine plural modifier did not evaluate under the actual requested culture"));

 // The runner supplies canonical full sentences and independent category test vectors.
 // This never derives an expected result from the runtime's selected string-table key.
 FString CasesPath, CasesJson;
 TSharedPtr<FJsonObject> Cases;
 const bool CasesLoaded = FParse::Value(*Params, TEXT("Cases="), CasesPath)
  && FFileHelper::LoadFileToString(CasesJson, *CasesPath)
  && FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(CasesJson), Cases) && Cases.IsValid();
 Check(CasesLoaded, TEXT("Canonical plural cases were not supplied or could not be read"));
 TArray<TSharedPtr<FJsonValue>> CaseResults;
 bool PluralApiPass = CasesLoaded;
 if (CasesLoaded)
 {
  const TArray<TSharedPtr<FJsonValue>>* Rows = nullptr;
  const bool RowsPresent = Cases->TryGetArrayField(TEXT("cases"), Rows) && Rows && Rows->Num() > 0;
  Check(RowsPresent, TEXT("Canonical plural cases are empty"));
  PluralApiPass &= RowsPresent;
  if (RowsPresent) for (const TSharedPtr<FJsonValue>& Value : *Rows)
  {
   const TSharedPtr<FJsonObject> Row = Value->AsObject();
   const FString Key = Row->GetStringField(TEXT("key"));
   const FName TableId(*Row->GetStringField(TEXT("tableId")));
   const double Count = Row->GetNumberField(TEXT("count"));
   FFormatNamedArguments ExpectedArgs; ExpectedArgs.Add(TEXT("Count"), Count);
   TArray<FFormatArgumentData> Additional;
   const TSharedPtr<FJsonObject> Extra = Row->GetObjectField(TEXT("arguments"));
   for (const auto& Pair : Extra->Values)
   {
    FFormatArgumentData Argument; Argument.ArgumentName = Pair.Key;
    Argument.ArgumentValueType = EFormatArgumentType::Double;
    Argument.ArgumentValueDouble = Pair.Value->AsNumber();
    Additional.Add(Argument); ExpectedArgs.Add(Argument.ArgumentName, Argument.ToArgumentValue());
   }
   FString Expected = Row->GetStringField(TEXT("expected"));
   if (Leet)
   {
#if ENABLE_LOC_TESTING
    FString Pattern = Row->GetStringField(TEXT("pattern"));
    FInternationalization::Leetify(Pattern);
    Expected = FText::Format(FText::AsCultureInvariant(Pattern), ExpectedArgs).ToString();
#else
    Check(false, TEXT("LEET expectation requires ENABLE_LOC_TESTING"));
#endif
   }
   FText ActualText = UAetherionUiLibrary::FormatUiCount(TableId, Key, Count, Additional);
   // Exercise the stable domain API in addition to its generic fractional entry point.
   if (Count == FMath::FloorToDouble(Count) && TableId == TEXT("ST_UI_Combat"))
   {
    if (Key == TEXT("SpellSlotsRemaining")) ActualText = UAetherionUiLibrary::FormatSpellSlots(static_cast<int32>(Count));
    if (Key == TEXT("MovementAvailable")) ActualText = UAetherionUiLibrary::FormatMovementAvailable(static_cast<int32>(Count));
   }
   const FString Actual = ActualText.ToString();
   const bool Passed = Actual == Expected && !Actual.Contains(TEXT("|")) && !Actual.Contains(TEXT("{")) && !Actual.Contains(TEXT("}"));
   PluralApiPass &= Passed;
   Check(Passed, FString::Printf(TEXT("%s/%s count=%g actual=[%s] expected=[%s]"), *TableId.ToString(), *Key, Count, *Actual, *Expected));
   TSharedRef<FJsonObject> Result = MakeShared<FJsonObject>();
   Result->SetStringField(TEXT("tableId"), TableId.ToString()); Result->SetStringField(TEXT("key"), Key);
   Result->SetNumberField(TEXT("count"), Count); Result->SetStringField(TEXT("expected"), Expected);
   Result->SetStringField(TEXT("actual"), Actual); Result->SetBoolField(TEXT("pass"), Passed);
   CaseResults.Add(MakeShared<FJsonValueObject>(Result));
  }
 }
 Report->SetArrayField(TEXT("pluralCases"), CaseResults);
 Report->SetBoolField(TEXT("supportedPluralApiPass"), PluralApiPass);
 const FText HeldSlots = UAetherionUiLibrary::FormatSpellSlots(21);
 if (!Leet)
 {
  UGameInstance* Game = NewObject<UGameInstance>();
  UAetherionLocaleSubsystem* Locale = NewObject<UAetherionLocaleSubsystem>(Game);
  const bool English = Locale->SetLanguage(TEXT("en-US"), false); LoadCulture(TEXT("en-US"));
  const FString LiveEnglish = EndTurn.ToString();
  const FString SlotsEnglish = HeldSlots.ToString();
  const bool RussianSet = Locale->SetLanguage(TEXT("ru-RU"), false); LoadCulture(TEXT("ru-RU"));
  const FString LiveRussian = EndTurn.ToString();
  const FString SlotsRussian = HeldSlots.ToString();
  const bool SwitchOk = English && RussianSet && LiveEnglish == TEXT("End turn") && LiveRussian == TEXT("Завершить ход") && Locale->GetActiveBackendLocale() == TEXT("ru-RU") && !Locale->SetLanguage(TEXT("de-DE"), false);
  Report->SetBoolField(TEXT("heldFTextRuntimeSwitch"), SwitchOk); Check(SwitchOk, TEXT("Held static FText did not switch cultures"));
  const bool HeldPluralSwitch = SlotsEnglish == TEXT("21 slots") && SlotsRussian == TEXT("21 ячейка");
  Report->SetBoolField(TEXT("heldPluralFTextRuntimeSwitch"), HeldPluralSwitch);
  Check(HeldPluralSwitch, TEXT("Held ICU plural FText did not change from English other to Russian one"));
 }
 const bool BlueprintApi = UAetherionLocaleSubsystem::StaticClass()->FindFunctionByName(TEXT("SetLanguage")) != nullptr && UAetherionUiLibrary::StaticClass()->FindFunctionByName(TEXT("FormatSpellSlots")) != nullptr && UAetherionUiLibrary::StaticClass()->FindFunctionByName(TEXT("FormatUiCount")) != nullptr;
 Report->SetBoolField(TEXT("blueprintApiReflected"), BlueprintApi); Ok &= BlueprintApi;
 Report->SetArrayField(TEXT("failures"), Failures);
 Report->SetBoolField(TEXT("rawEngineGateRequested"), RawGate);
 Report->SetBoolField(TEXT("pass"), Ok);
 Report->SetStringField(TEXT("boundary"), TEXT("Native commandlet loads compiled .locres explicitly, checks FText, formatting and subsystem. No UMG, network, cooked package or game port acceptance."));
 FString Json; const auto Writer = TJsonWriterFactory<>::Create(&Json); FJsonSerializer::Serialize(Report, Writer);
 FString Receipt; if (!FParse::Value(*Params, TEXT("Receipt="), Receipt)) return 2;
 if (!FFileHelper::SaveStringToFile(Json, *Receipt, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM)) return 3;
 UE_LOG(LogTemp, Display, TEXT("Aetherion localization probe culture=%s pass=%d"), *Culture, Ok);
 return Ok ? 0 : 1;
}
