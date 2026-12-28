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
    Projected.TurnName = FText::AsCultureInvariant(Str(*H, TEXT("character")));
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
  if (Phase == TEXT("PLAY") && HasBattle && !Ended)
  {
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
       if (Order != TEXT("ACCEPT") && Order != TEXT("DECLINE")) continue;
       Input->SetBoolField(TEXT("accept"), Order == TEXT("ACCEPT"));
       Add(Order, TEXT("REACT"), Input, FText::AsCultureInvariant(Order));
      }
      else
      {
       Input->SetStringField(TEXT("order"), Order);
       Add(Order, TEXT("BATTLE"), Input, FText::AsCultureInvariant(Order));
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
    Add(TEXT("pass:") + Other, TEXT("PASS"), Input, FText::AsCultureInvariant(Str(*H, TEXT("character"))));
   }
  }
  const bool HasPlan = View->HasTypedField<EJson::Object>(TEXT("plan"));
  if (Phase == TEXT("PLAY") && HasPlan && View->HasTypedField<EJson::Object>(TEXT("sheet")) &&
   !View->HasTypedField<EJson::Object>(TEXT("tacticalMind")))
   Add(TEXT("roll"), TEXT("ROLL"), Obj(), Ui(TEXT("Confirm")));
  bSpeak = Phase == TEXT("PLAY") && !Blocked && (!HasBattle || Ended ||
   (!Reaction && Str(*Battle, TEXT("next")) == NewSeat));
  Projected.bCanSpeak = bSpeak;
  Projected.bCanAct = bSpeak || !Projected.Actions.IsEmpty();
 }
 if (!Observer->ApplyObserverView(Projected)) { Fail(TEXT("Stale response")); return; }
 Seat = NewSeat;
 Revision = Projected.Revision;
 bBattleActive = NewBattleActive;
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
 if (bBusy || !bConnected || bHasCampaign || Name.TrimStartAndEnd().IsEmpty() || Name.Len() > 60 ||
  Premise.TrimStartAndEnd().IsEmpty() || Premise.Len() > 1000) return;
 static const TSet<FString> Classes = {TEXT("BARBARIAN"), TEXT("BARD"), TEXT("CLERIC"), TEXT("DRUID"),
  TEXT("FIGHTER"), TEXT("MONK"), TEXT("PALADIN"), TEXT("RANGER"), TEXT("ROGUE"), TEXT("SORCERER"),
  TEXT("WARLOCK"), TEXT("WIZARD")};
 if (!Classes.Contains(Basis)) return;
 TSharedPtr<FJsonObject> Hero = Obj();
 Hero->SetStringField(TEXT("seat"), TEXT("p1"));
 Hero->SetStringField(TEXT("character"), Name.TrimStartAndEnd());
 Hero->SetStringField(TEXT("basis"), Basis);
 Hero->SetField(TEXT("skin"), MakeShared<FJsonValueNull>());
 TArray<TSharedPtr<FJsonValue>> Heroes;
 Heroes.Add(MakeShared<FJsonValueObject>(Hero));
 TSharedPtr<FJsonObject> Input = Obj();
 Input->SetStringField(TEXT("starter"), TEXT("p1"));
 Input->SetStringField(TEXT("premise"), Premise.TrimStartAndEnd());
 Input->SetArrayField(TEXT("heroes"), Heroes);
 Revision = 0;
 SendCommand(TEXT("CREATE"), Input, TEXT("p1"));
}

void UAetherionCampaignTransport::EditPremise(const FString& Premise)
{
 const FString Text = Premise.TrimStartAndEnd();
 if (!Observer || !Observer->GetView().bCanEditPremise || Text.IsEmpty() || Text.Len() > 1000) return;
 TSharedPtr<FJsonObject> Input = Obj();
 Input->SetStringField(TEXT("premise"), Text);
 SendCommand(TEXT("EDIT"), Input, Seat);
}
