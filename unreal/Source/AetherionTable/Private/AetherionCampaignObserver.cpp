#include "AetherionCampaignObserver.h"

bool UAetherionCampaignObserver::ApplyObserverView(const FAetherionTableView& View)
{
 if (View.CampaignId.IsEmpty() || View.SeatId.IsEmpty() || View.Revision < 0) return false;
 if (Current.CampaignId == View.CampaignId && View.Revision < Current.Revision) return false;
 if (View.bCurtain && (View.bCanAct || View.bCanSpeak || View.bCanEditPremise || View.bHasRest || View.bCanSpendRestDie || View.RestHealed != 0 || View.RestFace != 0 || View.bLongRest || View.bRestInterrupted || View.bCanFinishLongRest || View.RestedMinutes != 0 || View.SleepMinutes != 0 || View.LightMinutes != 0 || View.RequiredRestMinutes != 0 || View.RestInterruptions != 0 || !View.RestCause.IsEmpty() || !View.Premise.IsEmpty() || !View.TurnName.IsEmpty() || !View.Narration.IsEmpty() || !View.Actions.IsEmpty()))
  return false;
 TSet<FString> Orders;
 for (const FAetherionTableAction& Action : View.Actions)
 {
  if (Action.Order.IsEmpty() || Action.Label.IsEmpty() || Orders.Contains(Action.Order)) return false;
  Orders.Add(Action.Order);
 }
 Current = View;
 bPending = false;
 OnViewChanged.Broadcast();
 return true;
}

void UAetherionCampaignObserver::RejectRequest()
{
 bPending = false;
 OnViewChanged.Broadcast();
}

void UAetherionCampaignObserver::ClearView()
{
 Current = FAetherionTableView();
 bPending = false;
 OnViewChanged.Broadcast();
}

bool UAetherionCampaignObserver::RequestOrder(const FString& Order, const FString& Intent)
{
 if (bPending || Current.bCurtain || !Current.bCanAct || !OnOrderRequested.IsBound()) return false;
 const bool bText = Current.bCanSpeak && Order.IsEmpty() && !Intent.TrimStartAndEnd().IsEmpty();
 const bool bChoice = !Order.IsEmpty() && Intent.IsEmpty() &&
  Current.Actions.ContainsByPredicate([&Order](const FAetherionTableAction& Action) { return Action.Order == Order; });
 if (!bText && !bChoice) return false;
 bPending = true;
 OnViewChanged.Broadcast();
 OnOrderRequested.Broadcast(Order, Intent, Current.Revision);
 return true;
}

void UAetherionCampaignObserver::RequestReveal()
{
 if (!bPending && Current.bCurtain && OnRevealRequested.IsBound()) OnRevealRequested.Broadcast();
}
