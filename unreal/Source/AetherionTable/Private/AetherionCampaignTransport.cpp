#include "AetherionCampaignTransport.h"
#include "AetherionCampaignObserver.h"
#include "AetherionUiLibrary.h"
#include "Engine/GameInstance.h"
#include "Kismet/GameplayStatics.h"
#include "HttpModule.h"
#include "Interfaces/IHttpResponse.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"
#include "Internationalization/Internationalization.h"
#include "Internationalization/Culture.h"
#include "Misc/DefaultValueHelper.h"
#include "Internationalization/Regex.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "HAL/PlatformProcess.h"
#include "HAL/FileManager.h"
#include "Misc/Paths.h"
#include "Misc/SecureHash.h"
#if PLATFORM_LINUX
#include <sys/stat.h>
#endif

namespace
{
 FString SlotName()
 {
#if WITH_EDITOR
  if (FParse::Param(FCommandLine::Get(), TEXT("AetherionTransportProbe")))
   return FString::Printf(TEXT("AetherionTransportProbe_%u"), FPlatformProcess::GetCurrentProcessId());
#endif
  return TEXT("AetherionTableConnectionV1");
 }
 TSharedPtr<FJsonObject> ParseObject(const FString& Text)
 {
  TSharedPtr<FJsonObject> Object;
  const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Text);
  return FJsonSerializer::Deserialize(Reader, Object) ? Object : nullptr;
 }
 FString Encode(const TSharedPtr<FJsonObject>& Object)
 {
  FString Text;
  const TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&Text);
  FJsonSerializer::Serialize(Object.ToSharedRef(), Writer);
  return Text;
 }
 TSharedPtr<FJsonObject> Obj() { return MakeShared<FJsonObject>(); }
 FString Str(const TSharedPtr<FJsonObject>& Object, const TCHAR* Key)
 {
  FString Value;
  if (Object) Object->TryGetStringField(Key, Value);
  return Value;
 }
 bool ValidOrigin(const FString& Origin)
 {
  FRegexMatcher Match(FRegexPattern(TEXT("^http://[A-Za-z0-9.-]+:[0-9]{1,5}$")), Origin);
  return Match.FindNext();
 }
 bool HexId(const FString& Id)
 {
  if (Id.Len() != 32) return false;
  for (TCHAR C : Id) if (!(C >= '0' && C <= '9') && !(C >= 'a' && C <= 'f')) return false;
  return true;
 }
 FString ProfileSlot(const FString& Origin)
 {
  return SlotName() + TEXT("_") + FMD5::HashAnsiString(*Origin);
 }
 FText Ui(const TCHAR* Key) { return UAetherionUiLibrary::UiText(TEXT("ST_UI_Common"), Key); }
 FText Simple(const TCHAR* Key) { return UAetherionUiLibrary::UiText(TEXT("ST_UI_Lobby"), FString(TEXT("TableSimple")) + Key); }
 FText SimpleFormat(const TCHAR* Key, const TCHAR* Arg, const FText& Value)
 {
  FFormatNamedArguments Args;
  Args.Add(Arg, Value);
  return FText::Format(Simple(Key), Args);
 }
 FString LabelKey(const FString& Prefix, const FString& Key)
 {
  FString Result = Prefix;
  for (TCHAR Character : Key)
  {
   if ((Character >= 'A' && Character <= 'Z') || (Character >= 'a' && Character <= 'z') ||
    (Character >= '0' && Character <= '9')) Result.AppendChar(Character);
   else Result += FString::Printf(TEXT("X%02X"), static_cast<uint32>(Character));
  }
  return Result;
 }
 FText BattleLabel(const FString& Order, const TMap<FString, FString>& Members)
 {
  FString Action, Target;
  if (!Order.Split(TEXT(":"), &Action, &Target)) Action = Order;
  const FString Key = LabelKey(TEXT("TableAction"), Action);
  const FString* Name = Members.Find(Target);
  // Only use keys present in the generated table. Unknown orders remain explicitly labelled.
  FText Text;
  static const TSet<FString> Known = {
   TEXT("STRIKE"), TEXT("CURE_SELF"), TEXT("SECOND_WIND"), TEXT("ACTION_SURGE"), TEXT("LAY_ON_HANDS"),
   TEXT("SNEAK_ATTACK"), TEXT("SKIP_SNEAK"), TEXT("WEAPON"), TEXT("WEAPON_2H"), TEXT("APPROACH"),
   TEXT("RETREAT"), TEXT("DISENGAGE"), TEXT("DASH"), TEXT("DODGE"), TEXT("CUNNING_DASH"),
   TEXT("CUNNING_DISENGAGE"), TEXT("PATIENT_DEFENSE"), TEXT("PATIENT_DEFENSE_FOCUS"), TEXT("STEP_OF_WIND"),
   TEXT("STEP_OF_WIND_FOCUS"), TEXT("END_TURN"), TEXT("ACCEPT"), TEXT("DECLINE"), TEXT("DEATH_SAVE"),
   TEXT("CONCENTRATION_SAVE"), TEXT("STAND"), TEXT("TRUCE"), TEXT("INFLUENCE"), TEXT("INFLUENCE_MIND"),
   TEXT("HEALING_WORD"), TEXT("FIRE_BOLT"), TEXT("ELDRITCH_BLAST"), TEXT("POISON_SPRAY"), TEXT("SACRED_FLAME"),
   TEXT("CURE"), TEXT("SAP"), TEXT("VEX"), TEXT("SLOW"), TEXT("TOPPLE"), TEXT("PUSH5"), TEXT("PUSH10"),
   TEXT("SAP_2H"), TEXT("TOPPLE_2H"), TEXT("PUSH5_2H"), TEXT("PUSH10_2H")
  };
  Text = Known.Contains(Action) ? UAetherionUiLibrary::UiText(TEXT("ST_UI_Lobby"), Key) :
   UAetherionUiLibrary::UiText(TEXT("ST_UI_Lobby"), TEXT("TableActionOther"));
  if (!Target.IsEmpty() && Name)
  {
   FFormatNamedArguments Args;
   Args.Add(TEXT("Action"), Text);
   Args.Add(TEXT("Target"), FText::AsCultureInvariant(*Name));
   return FText::Format(UAetherionUiLibrary::UiText(TEXT("ST_UI_Lobby"), TEXT("TableActionTarget")), Args);
  }
  return Text;
 }
}

void UAetherionCampaignTransport::Initialize(FSubsystemCollectionBase& Collection)
{
 Super::Initialize(Collection);
 Observer = Collection.InitializeDependency<UAetherionCampaignObserver>();
 Observer->OnOrderRequested.AddDynamic(this, &UAetherionCampaignTransport::OnOrder);
 Observer->OnRevealRequested.AddDynamic(this, &UAetherionCampaignTransport::OnReveal);
 Saved = Cast<UAetherionTransportSave>(UGameplayStatics::LoadGameFromSlot(SlotName(), 0));
 if (!Saved) Saved = Cast<UAetherionTransportSave>(UGameplayStatics::CreateSaveGameObject(UAetherionTransportSave::StaticClass()));
 if (Saved) GameId = Saved->GameId;
 if (Saved && !Saved->Pending.IsEmpty() && GameId.IsEmpty())
  GameId = Str(ParseObject(Saved->Pending), TEXT("gameId"));
 FString StartupOrigin;
 if (FParse::Value(FCommandLine::Get(), TEXT("AetherionServerOrigin="), StartupOrigin))
  Connect(StartupOrigin);
}

void UAetherionCampaignTransport::Deinitialize()
{
 if (Request.IsValid()) Request->CancelRequest();
 if (Observer)
 {
  Observer->OnOrderRequested.RemoveDynamic(this, &UAetherionCampaignTransport::OnOrder);
  Observer->OnRevealRequested.RemoveDynamic(this, &UAetherionCampaignTransport::OnReveal);
 }
 Super::Deinitialize();
}

bool UAetherionCampaignTransport::Persist()
{
 if (!Saved) return false;
#if PLATFORM_LINUX
 // SaveGame contains the table's bearer cookie and possibly private pending text.
 const FString Directory = FPaths::ProjectSavedDir() / TEXT("SaveGames");
 if (!IFileManager::Get().MakeDirectory(*Directory, true) || chmod(TCHAR_TO_UTF8(*Directory), 0700) != 0)
  return false;
#endif
 if (!UGameplayStatics::SaveGameToSlot(Saved, SlotName(), 0)) return false;
#if PLATFORM_LINUX
 const FString File = Directory / (SlotName() + TEXT(".sav"));
 if (chmod(TCHAR_TO_UTF8(*File), 0600) != 0) return false;
#endif
 return true;
}

void UAetherionCampaignTransport::Connect(const FString& InOrigin)
{
 if (bBusy || !Saved) return;
 FString Origin = InOrigin.TrimStartAndEnd();
 Origin.RemoveFromEnd(TEXT("/"));
 if (!ValidOrigin(Origin)) { Fail(TEXT("Invalid address")); return; }
 if (!Saved->Origin.IsEmpty() && Saved->Origin != Origin && (!Saved->Cookie.IsEmpty() || !Saved->Pending.IsEmpty()))
 {
  // Preserve each origin's cookie and pending command before switching profiles.
  const FString PreviousSlot = ProfileSlot(Saved->Origin);
  if (!UGameplayStatics::SaveGameToSlot(Saved, PreviousSlot, 0))
  { Fail(TEXT("Cannot save connection")); return; }
#if PLATFORM_LINUX
  const FString PreviousFile = FPaths::ProjectSavedDir() / TEXT("SaveGames") / (PreviousSlot + TEXT(".sav"));
  if (chmod(TCHAR_TO_UTF8(*PreviousFile), 0600) != 0) { Fail(TEXT("Cannot save connection")); return; }
#endif
  UAetherionTransportSave* Profile = Cast<UAetherionTransportSave>(
   UGameplayStatics::LoadGameFromSlot(ProfileSlot(Origin), 0));
  Saved = Profile && Profile->Origin == Origin ? Profile :
   Cast<UAetherionTransportSave>(UGameplayStatics::CreateSaveGameObject(UAetherionTransportSave::StaticClass()));
  if (!Saved) { Fail(TEXT("Cannot save connection")); return; }
  GameId = Saved->GameId;
  if (GameId.IsEmpty() && !Saved->Pending.IsEmpty()) GameId = Str(ParseObject(Saved->Pending), TEXT("gameId"));
  Seat.Empty();
  Revision = 0;
  Actions.Empty();
  bConnected = false;
  bHasCampaign = false;
  bCanSpeak = false;
  bBattleActive = false;
  bCanBuildSheet = false;
  SheetBasis.Empty();
  SheetOptions = {};
  Observer->ClearView();
 }
 Saved->Origin = Origin;
 if (!Persist()) { Fail(TEXT("Cannot save connection")); return; }
 Bootstrap();
}

void UAetherionCampaignTransport::Bootstrap()
{
 if (bBusy || !Saved || !ValidOrigin(Saved->Origin)) return;
 bBusy = true;
 Fault.Empty();
 Observer->OnViewChanged.Broadcast();
 Request = FHttpModule::Get().CreateRequest();
 Request->SetURL(Saved->Origin + TEXT("/campaign"));
 Request->SetVerb(TEXT("GET"));
 Request->SetTimeout(30);
 if (!Saved->Cookie.IsEmpty()) Request->SetHeader(TEXT("Cookie"), Saved->Cookie);
 Request->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Response, bool Ok)
 {
  bBusy = false;
  if (!Ok || !Response.IsValid() || Response->GetResponseCode() != 200) { Fail(TEXT("Connection failed")); return; }
  const FString Header = Response->GetHeader(TEXT("Set-Cookie"));
  if (!Header.IsEmpty())
  {
   FString Cookie, Rest;
   Header.Split(TEXT(";"), &Cookie, &Rest);
   if (!Cookie.StartsWith(TEXT("aetherionEntry=")) || Cookie.Len() != 79) { Fail(TEXT("Invalid connection")); return; }
   Saved->Cookie = Cookie;
  }
  if (Saved->Cookie.IsEmpty() || !Persist()) { Fail(TEXT("Cannot save connection")); return; }
  bConnected = true;
  Post(Saved->Pending.IsEmpty() ? TEXT("{}") : Saved->Pending);
 });
 if (!Request->ProcessRequest()) { bBusy = false; Fail(TEXT("Connection failed")); }
}

void UAetherionCampaignTransport::Post(const FString& Body)
{
 if (!Saved || !bConnected) { Fail(TEXT("Connection required")); return; }
 bBusy = true;
 Fault.Empty();
 Observer->OnViewChanged.Broadcast();
 Request = FHttpModule::Get().CreateRequest();
 Request->SetURL(Saved->Origin + TEXT("/api/campaign"));
 Request->SetVerb(TEXT("POST"));
 Request->SetTimeout(520);
 Request->SetActivityTimeout(510);
 Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
 Request->SetHeader(TEXT("X-Preview"), TEXT("1"));
 Request->SetHeader(TEXT("Origin"), Saved->Origin);
 Request->SetHeader(TEXT("Cookie"), Saved->Cookie);
 Request->SetContentAsString(Body);
 Request->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Response, bool Ok)
 {
  bBusy = false;
  if (!Ok || !Response.IsValid()) { Fail(TEXT("Connection failed")); return; }
  Receive(Response->GetResponseCode(), Response->GetContentAsString());
 });
 if (!Request->ProcessRequest()) { bBusy = false; Fail(TEXT("Connection failed")); }
}

void UAetherionCampaignTransport::Receive(int32 Code, const FString& Body)
{
 if (Code == 400 || Code == 403 || Code == 409)
 {
  if (Saved && !Saved->Pending.IsEmpty()) { Saved->Pending.Empty(); Persist(); }
  bConnected = false;
  Fail(FString::Printf(TEXT("Request rejected (%d)"), Code));
  return;
 }
 if (Code != 200) { Fail(TEXT("Server unavailable")); return; }
 TSharedPtr<FJsonObject> Envelope = ParseObject(Body);
 double Status = 0;
 if (!Envelope || !Envelope->TryGetNumberField(TEXT("status"), Status) || Status != 200 || !Envelope->HasField(TEXT("view")))
 { Fail(TEXT("Invalid response")); return; }
 const FString IncomingId = Str(Envelope, TEXT("gameId"));
 if ((!IncomingId.IsEmpty() && !HexId(IncomingId)) || (!GameId.IsEmpty() && IncomingId != GameId))
 { Fail(TEXT("Campaign changed")); return; }
 const TSharedPtr<FJsonObject>* View;
 if (!Envelope->TryGetObjectField(TEXT("view"), View))
 {
  if (!Envelope->HasTypedField<EJson::Null>(TEXT("view")) || !IncomingId.IsEmpty() || (Saved && !Saved->Pending.IsEmpty()))
  { Fail(TEXT("Invalid response")); return; }
  bHasCampaign = false;
  Actions.Empty();
  Observer->OnViewChanged.Broadcast();
  return;
 }
 GameId = IncomingId;
 Publish(Envelope);
}

void UAetherionCampaignTransport::Fail(const FString& Reason)
{
 bBusy = false;
 Fault = Reason;
 if (Observer) Observer->RejectRequest();
}

void UAetherionCampaignTransport::Publish(const TSharedPtr<FJsonObject>& Envelope)
{
 const TSharedPtr<FJsonObject>* ViewPtr = nullptr;
 if (!Envelope->TryGetObjectField(TEXT("view"), ViewPtr) || !ViewPtr || !ViewPtr->IsValid() || !HexId(GameId))
 { Fail(TEXT("Invalid response")); return; }
 const TSharedPtr<FJsonObject> View = *ViewPtr;
 const FString Phase = Str(View, TEXT("phase"));
 const FString NewSeat = Str(View, TEXT("seat"));
 double Number = 0;
 if (!View->TryGetNumberField(TEXT("revision"), Number) || Number < 1 || Number > 9007199254740991.0
  || Number != FMath::FloorToDouble(Number) || !FRegexMatcher(FRegexPattern(TEXT("^p[1-4]$")), NewSeat).FindNext()
  || !(Phase == TEXT("HANDOFF") || Phase == TEXT("DRAFT") || Phase == TEXT("REJECTED") || Phase == TEXT("PLAY")))
 { Fail(TEXT("Invalid response")); return; }
 FAetherionTableView Projected;
 Projected.CampaignId = GameId;
 Projected.SeatId = NewSeat;
 Projected.Revision = static_cast<int64>(Number);
 Projected.bCurtain = Phase == TEXT("HANDOFF");
 TMap<FString, TSharedPtr<FJsonObject>> NewActions;
 bool bSpeak = false;
 bool NewBattleActive = false;
 bool NewCanBuildSheet = false;
 FString NewSheetBasis;
 FAetherionHeroSheetOptions NewSheetOptions;
 if (Projected.bCurtain)
 {
  if (View->Values.Num() != 3) { Fail(TEXT("Invalid handoff")); return; }
 }
 else
 {
  const TSharedPtr<FJsonObject>* Company = nullptr;
  const TArray<TSharedPtr<FJsonValue>>* Heroes = nullptr;
  if (!View->TryGetObjectField(TEXT("company"), Company) || !Company || !(*Company)->TryGetArrayField(TEXT("heroes"), Heroes))
  { Fail(TEXT("Invalid response")); return; }
  for (const TSharedPtr<FJsonValue>& Hero : *Heroes)
  {
   const TSharedPtr<FJsonObject>* H = nullptr;
   if (Hero->TryGetObject(H) && Str(*H, TEXT("seat")) == NewSeat)
   {
    Projected.TurnName = FText::AsCultureInvariant(Str(*H, TEXT("character")));
    NewSheetBasis = Str(*H, TEXT("basis"));
   }
  }
  if (Projected.TurnName.IsEmpty()) { Fail(TEXT("Invalid response")); return; }
  Projected.bCanEditPremise = Phase == TEXT("DRAFT") || Phase == TEXT("REJECTED");
  if (Projected.bCanEditPremise) Projected.Premise = FText::AsCultureInvariant(Str(*Company, TEXT("premise")));
  const TSharedPtr<FJsonObject>* Answer = nullptr;
  const TSharedPtr<FJsonObject>* World = nullptr;
  FString Narration;
  if (View->TryGetObjectField(TEXT("answer"), Answer)) Narration = Str(*Answer, TEXT("reply"));
  if (Narration.IsEmpty() && View->TryGetObjectField(TEXT("world"), World)) Narration = Str(*World, TEXT("opening"));
  Projected.Narration = FText::AsCultureInvariant(Narration);
  const TSharedPtr<FJsonObject>* RestProjection = nullptr;
  if (Phase == TEXT("PLAY") && View->TryGetObjectField(TEXT("rest"), RestProjection) && RestProjection && RestProjection->IsValid())
  {
   const TSharedPtr<FJsonObject>& R = *RestProjection;
   bool CanSpend = false;
   if (!R->TryGetBoolField(TEXT("canSpend"), CanSpend))
   { Fail(TEXT("Invalid rest projection")); return; }
   Projected.bHasRest = true;
   Projected.bCanSpendRestDie = CanSpend;
   if (R->HasField(TEXT("kind")))
   {
    const FString RestPhase = Str(R, TEXT("phase"));
    bool CanFinish = false;
    double Rested = 0, Asleep = 0, Light = 0, Required = 0, Interruptions = 0;
    auto Whole = [&R](const TCHAR* Key, double& Value, double Max)
    {
     return R->TryGetNumberField(Key, Value) && Value >= 0 && Value <= Max && Value == FMath::FloorToDouble(Value);
    };
    const FString Cause = Str(R, TEXT("cause"));
    const bool Interrupted = RestPhase == TEXT("INTERRUPTED");
    const bool KnownCause = Cause == TEXT("INITIATIVE") || Cause == TEXT("NON_CANTRIP") ||
     Cause == TEXT("DAMAGE") || Cause == TEXT("HOUR_OF_EXERTION");
    if (Str(R, TEXT("kind")) != TEXT("LONG") || (!Interrupted && RestPhase != TEXT("RESTING")) ||
     !R->TryGetBoolField(TEXT("canFinish"), CanFinish) ||
     !Whole(TEXT("rested"), Rested, 2147483647.0) || !Whole(TEXT("asleep"), Asleep, 2147483647.0) ||
     !Whole(TEXT("light"), Light, 120) || !Whole(TEXT("required"), Required, 128849019300.0) ||
     !Whole(TEXT("interruptions"), Interruptions, 2147483647.0) ||
     Rested != Asleep + Light || Required != 480 + 60 * Interruptions ||
     CanFinish != (!Interrupted && Rested >= Required && Asleep >= 360) ||
     (Interrupted ? !KnownCause : !R->HasTypedField<EJson::Null>(TEXT("cause"))))
    { Fail(TEXT("Invalid long rest projection")); return; }
    Projected.bLongRest = true;
    Projected.bRestInterrupted = Interrupted;
    Projected.bCanFinishLongRest = CanFinish;
    Projected.RestedMinutes = static_cast<int32>(Rested);
    Projected.SleepMinutes = static_cast<int32>(Asleep);
    Projected.LightMinutes = static_cast<int32>(Light);
    Projected.RequiredRestMinutes = static_cast<int64>(Required);
    Projected.RestInterruptions = static_cast<int32>(Interruptions);
    Projected.RestCause = Cause;
   }
   else
   {
    double Healed = 0, Face = 0;
    const bool HasFace = R->HasTypedField<EJson::Number>(TEXT("face"));
    if (!R->TryGetNumberField(TEXT("healed"), Healed) ||
     (!HasFace && !R->HasTypedField<EJson::Null>(TEXT("face"))) ||
     (HasFace && !R->TryGetNumberField(TEXT("face"), Face)) ||
     Healed < 0 || Healed > 1000000 || Healed != FMath::FloorToDouble(Healed) ||
     (HasFace && Face < 1) || Face > 20 || Face != FMath::FloorToDouble(Face))
    { Fail(TEXT("Invalid rest projection")); return; }
    Projected.RestHealed = static_cast<int32>(Healed);
    Projected.RestFace = static_cast<int32>(Face);
   }
  }

  auto Add = [&](const FString& Key, const FString& Verb, const TSharedPtr<FJsonObject>& Input, const FText& Label)
  {
   TSharedPtr<FJsonObject> Cmd = Obj();
   Cmd->SetStringField(TEXT("verb"), Verb);
   Cmd->SetObjectField(TEXT("input"), Input);
   NewActions.Add(Key, Cmd);
   FAetherionTableAction Action;
   Action.Order = Key;
   Action.Label = Label;
   Projected.Actions.Add(Action);
  };
  if (Phase == TEXT("DRAFT"))
  {
   Add(TEXT("accept"), TEXT("ACCEPT"), Obj(), Ui(TEXT("Confirm")));
   TSharedPtr<FJsonObject> Reject = Obj();
   Add(TEXT("reject"), TEXT("REJECT"), Reject, Ui(TEXT("Back")));
  }
  const TSharedPtr<FJsonObject>* Battle = nullptr;
  const bool HasBattle = View->TryGetObjectField(TEXT("battle"), Battle);
  bool Ended = true, Reaction = false;
  if (HasBattle)
  {
   (*Battle)->TryGetBoolField(TEXT("ended"), Ended);
   (*Battle)->TryGetBoolField(TEXT("reaction"), Reaction);
  }
  NewBattleActive = HasBattle && !Ended;
  const bool Blocked = View->HasTypedField<EJson::Object>(TEXT("activity")) ||
   View->HasTypedField<EJson::Object>(TEXT("rest")) || View->HasTypedField<EJson::Object>(TEXT("plan")) ||
   View->HasTypedField<EJson::Object>(TEXT("pending")) || View->HasTypedField<EJson::Object>(TEXT("rally")) ||
   View->HasTypedField<EJson::Object>(TEXT("finale")) || View->HasTypedField<EJson::Object>(TEXT("parley")) ||
   View->HasTypedField<EJson::Object>(TEXT("bardicOffer")) || View->HasTypedField<EJson::Object>(TEXT("tacticalMind")) ||
   View->HasTypedField<EJson::Object>(TEXT("parleyMind"));
  NewCanBuildSheet = Phase == TEXT("PLAY") && !Blocked &&
   !View->HasTypedField<EJson::Object>(TEXT("sheet")) && (!HasBattle || Ended);
  if (NewCanBuildSheet)
  {
   auto ReadList = [](const TSharedPtr<FJsonObject>& Object, const TCHAR* Key, TArray<FString>& Out)
   {
    const TArray<TSharedPtr<FJsonValue>>* Values = nullptr;
    if (Object && Object->TryGetArrayField(Key, Values))
     for (const TSharedPtr<FJsonValue>& Value : *Values)
     {
      FString Id;
      if (Value->TryGetString(Id)) Out.Add(Id);
     }
   };
   ReadList(View, TEXT("spellOptions"), NewSheetOptions.Spells);
   ReadList(View, TEXT("featureOptions"), NewSheetOptions.FeatureKeys);
   bool CanCure = false;
   View->TryGetBoolField(TEXT("canPrepareCure"), CanCure);
   NewSheetOptions.bCanPrepareCure = CanCure;
   const TSharedPtr<FJsonObject>* Training = nullptr;
   if (View->TryGetObjectField(TEXT("training"), Training))
   {
    double Limit = 0;
    if ((*Training)->TryGetNumberField(TEXT("limit"), Limit) && Limit >= 0 && Limit <= 10)
     NewSheetOptions.MasteryLimit = static_cast<int32>(Limit);
    const TArray<TSharedPtr<FJsonValue>>* Options = nullptr;
    if ((*Training)->TryGetArrayField(TEXT("options"), Options))
     for (const TSharedPtr<FJsonValue>& Value : *Options)
     {
      const TSharedPtr<FJsonObject>* Item = nullptr;
      if (Value->TryGetObject(Item))
      {
       const FString Id = Str(*Item, TEXT("id"));
       if (!Id.IsEmpty()) NewSheetOptions.Masteries.Add(Id);
      }
     }
   }
   const TSharedPtr<FJsonObject>* Gold = nullptr;
   double ClassCp = 0, BackgroundCp = 0;
   if (View->TryGetObjectField(TEXT("startingGold"), Gold) &&
    (*Gold)->TryGetNumberField(TEXT("classCp"), ClassCp) &&
    (*Gold)->TryGetNumberField(TEXT("backgroundCp"), BackgroundCp) &&
    ClassCp >= 0 && ClassCp <= 1000000 && BackgroundCp >= 0 && BackgroundCp <= 1000000)
   {
    NewSheetOptions.bStartingGold = true;
    NewSheetOptions.ClassCp = static_cast<int64>(ClassCp);
    NewSheetOptions.BackgroundCp = static_cast<int64>(BackgroundCp);
   }
   TArray<FString> Labels = {TEXT("ACOLYTE"), TEXT("CRIMINAL"), TEXT("SAGE"), TEXT("SOLDIER"),
    TEXT("NONE"), TEXT("PROTECTOR"), TEXT("THAUMATURGE"), TEXT("WARDEN"), TEXT("MAGICIAN"),
    TEXT("STANDARD"), TEXT("BARBARIAN"), TEXT("MONK"), TEXT("PADDED"), TEXT("LEATHER"),
    TEXT("STUDDED_LEATHER"), TEXT("HIDE"), TEXT("CHAIN_SHIRT"), TEXT("SCALE_MAIL"), TEXT("BREASTPLATE"),
    TEXT("HALF_PLATE"), TEXT("RING_MAIL"), TEXT("CHAIN_MAIL"), TEXT("SPLINT"), TEXT("PLATE"),
    TEXT("armor"), TEXT("defense"), TEXT("order"), TEXT("classGold"), TEXT("backgroundGold"),
    TEXT("spells"), TEXT("masteries"), TEXT("featureAlias"), TEXT("preparedCureWounds")};
   Labels.Append(NewSheetOptions.Spells);
   Labels.Append(NewSheetOptions.Masteries);
   Labels.Append(NewSheetOptions.FeatureKeys);
   for (const FString& Key : Labels)
    NewSheetOptions.Labels.Add(Key, UAetherionUiLibrary::UiText(TEXT("ST_UI_Lobby"), LabelKey(TEXT("SheetLabel"), Key)));
  }
  const TSharedPtr<FJsonObject>* BardicOffer = nullptr;
  const bool HasBardicOffer = Phase == TEXT("PLAY") && View->TryGetObjectField(TEXT("bardicOffer"), BardicOffer);
  if (HasBardicOffer)
  {
   double Sides = 0;
   if (!(*BardicOffer)->TryGetNumberField(TEXT("sides"), Sides) ||
    !(Sides == 6 || Sides == 8 || Sides == 10 || Sides == 12))
   { Fail(TEXT("Invalid inspiration projection")); return; }
   for (bool Use : {true, false})
   {
    TSharedPtr<FJsonObject> Input = Obj();
    Input->SetBoolField(TEXT("use"), Use);
    Add(Use ? TEXT("bardic-use") : TEXT("bardic-keep"), TEXT("BARDIC_DECISION"), Input,
     Use ? SimpleFormat(TEXT("BardicUse"), TEXT("Sides"), FText::AsNumber(Sides)) : Simple(TEXT("BardicKeep")));
   }
  }
  const TArray<TSharedPtr<FJsonValue>>* BardicTargets = nullptr;
  if (Phase == TEXT("PLAY") && !HasBardicOffer && View->TryGetArrayField(TEXT("canBardicTargets"), BardicTargets))
  {
   for (const TSharedPtr<FJsonValue>& Target : *BardicTargets)
   {
    const TSharedPtr<FJsonObject>* Recipient = nullptr;
    if (!Target->TryGetObject(Recipient)) { Fail(TEXT("Invalid inspiration target")); return; }
    const FString Id = Str(*Recipient, TEXT("id")), Name = Str(*Recipient, TEXT("name"));
    if (Id.IsEmpty() || Name.IsEmpty()) { Fail(TEXT("Invalid inspiration target")); return; }
    TSharedPtr<FJsonObject> Input = Obj();
    Input->SetStringField(TEXT("target"), Id);
    Input->SetBoolField(TEXT("perceivableAndWithin60Feet"), true);
    Add(TEXT("bardic-grant:") + Id, TEXT("BARDIC_INSPIRATION"), Input,
     SimpleFormat(TEXT("BardicGrant"), TEXT("Name"), FText::AsCultureInvariant(Name)));
   }
  }
  if (Phase == TEXT("PLAY") && HasBattle && !Ended && !HasBardicOffer)
  {
   TMap<FString, FString> Members;
   const TArray<TSharedPtr<FJsonValue>>* Rows = nullptr;
   if ((*Battle)->TryGetArrayField(TEXT("members"), Rows))
    for (const TSharedPtr<FJsonValue>& Row : *Rows)
    {
     const TSharedPtr<FJsonObject>* Member = nullptr;
     if (Row->TryGetObject(Member)) Members.Add(Str(*Member, TEXT("id")), Str(*Member, TEXT("name")));
    }
   const FString Next = Str(*Battle, TEXT("next"));
   if (Next == TEXT("npc") && !Reaction) Add(TEXT("npc"), TEXT("NPC_STEP"), Obj(), Ui(TEXT("Continue")));
   if (Next == NewSeat)
   {
    const TArray<TSharedPtr<FJsonValue>>* Legal = nullptr;
    if ((*Battle)->TryGetArrayField(TEXT("legal"), Legal))
     for (const TSharedPtr<FJsonValue>& Value : *Legal)
     {
      FString Order;
      if (!Value->TryGetString(Order) || Order.IsEmpty()) continue;
      TSharedPtr<FJsonObject> Input = Obj();
      if (Reaction)
      {
       if (Order == TEXT("ACCEPT") || Order == TEXT("DECLINE"))
        Input->SetBoolField(TEXT("accept"), Order == TEXT("ACCEPT"));
       else if (Order == TEXT("ACCEPT_WEAPON") || Order == TEXT("ACCEPT_WEAPON_2H"))
       {
        Input->SetBoolField(TEXT("accept"), true);
        Input->SetBoolField(TEXT("weapon"), true);
        if (Order.EndsWith(TEXT("_2H"))) Input->SetBoolField(TEXT("twoHands"), true);
       }
       else if (Order == TEXT("ACCEPT_SAP") || Order == TEXT("ACCEPT_VEX") || Order == TEXT("ACCEPT_SLOW") ||
        Order == TEXT("ACCEPT_TOPPLE") || Order == TEXT("ACCEPT_SAP_2H") || Order == TEXT("ACCEPT_TOPPLE_2H"))
       {
        FString Mastery = Order.Mid(7);
        Mastery.RemoveFromEnd(TEXT("_2H"));
        Input->SetBoolField(TEXT("accept"), true);
        Input->SetBoolField(TEXT("weapon"), true);
        Input->SetStringField(TEXT("mastery"), Mastery);
        if (Order.EndsWith(TEXT("_2H"))) Input->SetBoolField(TEXT("twoHands"), true);
       }
       else continue;
       Add(Order, TEXT("REACT"), Input, Order == TEXT("ACCEPT") || Order == TEXT("DECLINE") ?
        BattleLabel(Order, Members) : BattleLabel(Order.Mid(7), Members));
      }
      else
      {
       // Multi-target allocation needs an explicit form; do not expose raw allocations as buttons.
       if (Order.StartsWith(TEXT("MAGIC_MISSILE:"))) continue;
       Input->SetStringField(TEXT("order"), Order);
       Add(Order, TEXT("BATTLE"), Input, BattleLabel(Order, Members));
      }
     }
   }
  }
  if (Phase == TEXT("PLAY") && !Blocked && (!HasBattle || Ended))
  {
   Add(TEXT("continue"), TEXT("CONTINUE"), Obj(), Ui(TEXT("Continue")));
   for (const TSharedPtr<FJsonValue>& Hero : *Heroes)
   {
    const TSharedPtr<FJsonObject>* H = nullptr;
    if (!Hero->TryGetObject(H)) continue;
    const FString Other = Str(*H, TEXT("seat"));
    if (Other.IsEmpty() || Other == NewSeat) continue;
    TSharedPtr<FJsonObject> Input = Obj();
    Input->SetStringField(TEXT("next"), Other);
    Add(TEXT("pass:") + Other, TEXT("PASS"), Input,
     SimpleFormat(TEXT("passTo"), TEXT("Name"), FText::AsCultureInvariant(Str(*H, TEXT("character")))));
   }
  }
  const bool HasPlan = View->HasTypedField<EJson::Object>(TEXT("plan"));
  if (Phase == TEXT("PLAY") && HasPlan && !HasBardicOffer && View->HasTypedField<EJson::Object>(TEXT("sheet")) &&
   !View->HasTypedField<EJson::Object>(TEXT("tacticalMind")))
   Add(TEXT("roll"), TEXT("ROLL"), Obj(), Simple(TEXT("roll")));
  if (Phase == TEXT("PLAY") && !HasBardicOffer && View->HasTypedField<EJson::Object>(TEXT("pending")) &&
   !View->HasTypedField<EJson::Object>(TEXT("tacticalMind")))
   Add(TEXT("cancel"), TEXT("CANCEL"), Obj(), Simple(TEXT("cancel")));
  const TSharedPtr<FJsonObject>* Rest = nullptr;
  if (Phase == TEXT("PLAY") && View->TryGetObjectField(TEXT("rest"), Rest))
  {
   if (!Projected.bLongRest)
   {
    if (Projected.bCanSpendRestDie) Add(TEXT("rest-spend"), TEXT("REST_SPEND"), Obj(), Simple(TEXT("RestSpend")));
    Add(TEXT("rest-finish"), TEXT("REST_FINISH"), Obj(), Simple(TEXT("RestFinish")));
   }
   else
   {
    if (Projected.bRestInterrupted)
    {
     if (Projected.bCanSpendRestDie) Add(TEXT("rest-spend"), TEXT("REST_SPEND"), Obj(), Simple(TEXT("RestSpend")));
     Add(TEXT("rest-resume"), TEXT("REST_RESUME"), Obj(), Simple(TEXT("RestResume")));
    }
    else if (Projected.bCanFinishLongRest)
     Add(TEXT("rest-finish"), TEXT("REST_FINISH"), Obj(), Simple(TEXT("LongRestFinish")));
    else
    {
     TSharedPtr<FJsonObject> Sleep = Obj();
     Sleep->SetStringField(TEXT("activity"), TEXT("SLEEP"));
     TSharedPtr<FJsonObject> UntilComplete = Obj();
     UntilComplete->SetStringField(TEXT("activity"), TEXT("SLEEP"));
     UntilComplete->SetBoolField(TEXT("untilComplete"), true);
     Add(TEXT("rest-sleep-complete"), TEXT("REST_STEP"), UntilComplete, Simple(TEXT("RestSleepUntilComplete")));
     Add(TEXT("rest-sleep"), TEXT("REST_STEP"), Sleep, Simple(TEXT("RestSleep")));
     if (Projected.LightMinutes < 120)
     {
      TSharedPtr<FJsonObject> Light = Obj();
      Light->SetStringField(TEXT("activity"), TEXT("LIGHT_ACTIVITY"));
      Add(TEXT("rest-light"), TEXT("REST_STEP"), Light, Simple(TEXT("RestLight")));
     }
    }
    Add(TEXT("rest-stop"), TEXT("REST_STOP"), Obj(), Simple(TEXT("RestStop")));
   }
  }
  const TSharedPtr<FJsonObject>* Activity = nullptr;
  if (Phase == TEXT("PLAY") && View->TryGetObjectField(TEXT("activity"), Activity))
  {
   const FString Kind = Str(*Activity, TEXT("kind"));
   if (Kind == TEXT("WALK") || Kind == TEXT("AID"))
    Add(TEXT("activity-confirm"), TEXT("CONFIRM"), Obj(),
     Kind == TEXT("WALK") ? Simple(TEXT("confirmWalk")) : Simple(TEXT("confirmAid")));
   if (Kind == TEXT("DUEL"))
    for (int32 Speed : {30, 35})
    {
     TSharedPtr<FJsonObject> Input = Obj();
     Input->SetNumberField(TEXT("speed"), Speed);
     Add(FString::Printf(TEXT("duel-%d"), Speed), TEXT("CONFIRM"), Input,
      SimpleFormat(TEXT("speedChoice"), TEXT("Speed"), FText::AsNumber(Speed)));
    }
   Add(TEXT("activity-cancel"), TEXT("CANCEL"), Obj(), Kind == TEXT("WALK") ? Simple(TEXT("declineWalk")) :
    Kind == TEXT("AID") ? Simple(TEXT("declineAid")) : Simple(TEXT("cancel")));
  }
  if (Phase == TEXT("PLAY") && View->HasTypedField<EJson::Object>(TEXT("rally")))
  {
   for (int32 Speed : {30, 35})
   {
    TSharedPtr<FJsonObject> Input = Obj();
    Input->SetBoolField(TEXT("join"), true);
    Input->SetNumberField(TEXT("speed"), Speed);
    Add(FString::Printf(TEXT("rally-%d"), Speed), TEXT("CONFIRM"), Input,
     FText::Format(FText::FromString(TEXT("{0} · {1}")), Simple(TEXT("joinCombat")),
      SimpleFormat(TEXT("speedChoice"), TEXT("Speed"), FText::AsNumber(Speed))));
   }
   TSharedPtr<FJsonObject> Input = Obj();
   Input->SetBoolField(TEXT("join"), false);
   Add(TEXT("rally-decline"), TEXT("CONFIRM"), Input, Simple(TEXT("declineCombat")));
  }
  bSpeak = Phase == TEXT("PLAY") && !Blocked && (!HasBattle || Ended ||
   (!Reaction && Str(*Battle, TEXT("next")) == NewSeat));
  Projected.bCanSpeak = bSpeak;
  Projected.bCanAct = bSpeak || !Projected.Actions.IsEmpty();
 }
 if (!Observer->ApplyObserverView(Projected)) { Fail(TEXT("Stale response")); return; }
 Seat = NewSeat;
 Revision = Projected.Revision;
 bBattleActive = NewBattleActive;
 bCanBuildSheet = NewCanBuildSheet;
 SheetBasis = MoveTemp(NewSheetBasis);
 SheetOptions = MoveTemp(NewSheetOptions);
 Actions = MoveTemp(NewActions);
 bHasCampaign = true;
 if (Saved)
 {
  Saved->GameId = GameId;
  Saved->Pending.Empty();
  if (!Persist()) { Fail(TEXT("Cannot save connection")); return; }
 }
 Observer->OnViewChanged.Broadcast();
}

void UAetherionCampaignTransport::SendCommand(const FString& Verb, const TSharedPtr<FJsonObject>& Input, const FString& CommandSeat)
{
 if (bBusy || !bConnected || !Saved || !Saved->Pending.IsEmpty() || !Input) return;
 TSharedPtr<FJsonObject> Command = Obj();
 Command->SetStringField(TEXT("operation"), FGuid::NewGuid().ToString(EGuidFormats::Digits).ToLower());
 Command->SetNumberField(TEXT("expected"), Revision);
 Command->SetStringField(TEXT("seat"), CommandSeat);
 Command->SetStringField(TEXT("verb"), Verb);
 Command->SetObjectField(TEXT("input"), Input);
 if (!GameId.IsEmpty()) Command->SetStringField(TEXT("gameId"), GameId);
 Saved->Pending = Encode(Command);
 if (!Persist()) { Saved->Pending.Empty(); Fail(TEXT("Cannot save pending action")); return; }
 Post(Saved->Pending);
}

void UAetherionCampaignTransport::OnOrder(const FString& Order, const FString& Intent, int64 ViewRevision)
{
 if (ViewRevision != Revision || !bHasCampaign) { Fail(TEXT("Stale action")); return; }
 if (!Order.IsEmpty())
 {
  const TSharedPtr<FJsonObject>* Command = Actions.Find(Order);
  if (Command) SendCommand(Str(*Command, TEXT("verb")), (*Command)->GetObjectField(TEXT("input")), Seat);
  return;
 }
 const FString Words = Intent.TrimStartAndEnd();
 if (!bCanSpeak || Words.IsEmpty() || Words.Len() > 512) return;
 TSharedPtr<FJsonObject> Line = Obj();
 Line->SetStringField(TEXT("seat"), Seat);
 Line->SetStringField(TEXT("kind"), TEXT("FREE"));
 Line->SetField(TEXT("thread"), MakeShared<FJsonValueNull>());
 Line->SetStringField(TEXT("words"), Words);
 TSharedPtr<FJsonObject> Input = Obj();
 Input->SetObjectField(TEXT("line"), Line);
 Input->SetBoolField(TEXT("confirmed"), true);
 if (bBattleActive)
  Input->SetStringField(TEXT("promptLocale"), FInternationalization::Get().GetCurrentCulture()->GetName().StartsWith(TEXT("ru")) ? TEXT("RU") : TEXT("EN"));
 SendCommand(TEXT("SPEAK"), Input, Seat);
}

void UAetherionCampaignTransport::OnReveal()
{
 if (Observer->GetView().bCurtain) SendCommand(TEXT("REVEAL"), Obj(), Seat);
}

void UAetherionCampaignTransport::Retry()
{
 if (bBusy || !Saved || !ValidOrigin(Saved->Origin)) return;
 if (!bConnected) Bootstrap();
 else Post(Saved->Pending.IsEmpty() ? TEXT("{}") : Saved->Pending);
}

void UAetherionCampaignTransport::CreateSolo(const FString& Name, const FString& Basis, const FString& Premise)
{
 FAetherionHeroDraft Hero;
 Hero.Name = Name;
 Hero.Basis = Basis;
 CreateGroup({Hero}, 0, Premise);
}

void UAetherionCampaignTransport::CreateGroup(const TArray<FAetherionHeroDraft>& Heroes, int32 StarterIndex, const FString& Premise)
{
 if (bBusy || !bConnected || bHasCampaign || Heroes.Num() < 1 || Heroes.Num() > 4 ||
  !Heroes.IsValidIndex(StarterIndex)) return;
 auto ValidLine = [](const FString& Value, int32 MaxLength)
 {
  const FString Trimmed = Value.TrimStartAndEnd();
  if (Trimmed.IsEmpty() || Trimmed.Len() > MaxLength) return false;
  for (TCHAR C : Trimmed) if (C < 32 || C == 127) return false;
  return true;
 };
 if (!ValidLine(Premise, 1000)) return;
 static const TSet<FString> Classes = {TEXT("BARBARIAN"), TEXT("BARD"), TEXT("CLERIC"), TEXT("DRUID"),
  TEXT("FIGHTER"), TEXT("MONK"), TEXT("PALADIN"), TEXT("RANGER"), TEXT("ROGUE"), TEXT("SORCERER"),
  TEXT("WARLOCK"), TEXT("WIZARD")};
 TArray<TSharedPtr<FJsonValue>> Entries;
 for (int32 Index = 0; Index < Heroes.Num(); ++Index)
 {
  const FAetherionHeroDraft& Draft = Heroes[Index];
  if (!ValidLine(Draft.Name, 60) || !Classes.Contains(Draft.Basis) ||
   (!Draft.Skin.TrimStartAndEnd().IsEmpty() && !ValidLine(Draft.Skin, 80))) return;
  TSharedPtr<FJsonObject> Hero = Obj();
  Hero->SetStringField(TEXT("seat"), FString::Printf(TEXT("p%d"), Index + 1));
  Hero->SetStringField(TEXT("character"), Draft.Name.TrimStartAndEnd());
  Hero->SetStringField(TEXT("basis"), Draft.Basis);
  const FString Skin = Draft.Skin.TrimStartAndEnd();
  if (Skin.IsEmpty()) Hero->SetField(TEXT("skin"), MakeShared<FJsonValueNull>());
  else Hero->SetStringField(TEXT("skin"), Skin);
  Entries.Add(MakeShared<FJsonValueObject>(Hero));
 }
 const FString Starter = FString::Printf(TEXT("p%d"), StarterIndex + 1);
 TSharedPtr<FJsonObject> Input = Obj();
 Input->SetStringField(TEXT("starter"), Starter);
 Input->SetStringField(TEXT("premise"), Premise.TrimStartAndEnd());
 Input->SetArrayField(TEXT("heroes"), Entries);
 Revision = 0;
 SendCommand(TEXT("CREATE"), Input, Starter);
}

void UAetherionCampaignTransport::EditPremise(const FString& Premise)
{
 const FString Text = Premise.TrimStartAndEnd();
 if (!Observer || !Observer->GetView().bCanEditPremise || Text.IsEmpty() || Text.Len() > 1000) return;
 TSharedPtr<FJsonObject> Input = Obj();
 Input->SetStringField(TEXT("premise"), Text);
 SendCommand(TEXT("EDIT"), Input, Seat);
}

void UAetherionCampaignTransport::SubmitSheet(const TSharedPtr<FJsonObject>& Input, int64 ViewRevision)
{
 if (!CanBuildSheet() || ViewRevision != Revision || !Input || Seat.IsEmpty()) return;
 SendCommand(TEXT("SHEET"), Input, Seat);
}
