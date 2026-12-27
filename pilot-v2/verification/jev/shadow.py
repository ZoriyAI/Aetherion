"""Offline C07/C08 hypothesis lab; no production wiring, Jev client or game effects.

Inputs are synthetic *verified facts*, not text-derived game authority. Preparation
happens before advice is supplied. All functions are pure: no network, storage,
clock reads, keys, background work or mutation. `calls` counts real provider calls
and is always zero; `synthetic_answers` is deliberately a separate quantity.
"""
from dataclasses import dataclass
from hashlib import sha256
import json


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, ensure_ascii=False,
                             separators=(",", ":")).encode()).hexdigest()


@dataclass(frozen=True)
class Receipt:
    receipt_id: str
    place: str
    public_fact: str
    target: str
    delta: str
    observers: tuple[str, ...]
    public: bool
    observable: bool
    confirmed: bool
    revision: int
    observed_at: int
    expires_at: int
    last_shown: int = -1
    significance: int = 0
    params: tuple[tuple[str, str], ...] = ()

    @property
    def identity(self):
        return digest((self.receipt_id, self.target, self.params, self.delta))


@dataclass(frozen=True)
class ReturnContext:
    place: str
    observer: str
    operation: str
    revision: int
    expected_revision: int
    now: int
    confirmed_return: bool
    place_open: bool
    observation: bool = False


@dataclass(frozen=True)
class PlacePlan:
    # Internal identity map stays local, outside request_json.
    choices: tuple[Receipt, ...]
    baseline_id: str | None
    request_json: str | None
    request_digest: str
    revision: int
    operation: str
    observer: str
    reason: str


@dataclass(frozen=True)
class Advice:
    choice: str
    request_digest: str
    revision: int
    expires_at: int
    companion: str = "YES"
    refused: bool = False


@dataclass(frozen=True)
class Decision:
    selected_id: str | None
    reason: str
    request_digest: str
    revision: int
    operation: str
    observer: str
    calls: int = 0
    synthetic_answers: int = 0


def prepare_place(ctx: ReturnContext, receipts: tuple[Receipt, ...]) -> PlacePlan:
    """Filter BEFORE serialization/count/ranking; only current public evidence."""
    permitted = (ctx.place_open and (ctx.confirmed_return or ctx.observation)
                 and ctx.revision == ctx.expected_revision)
    legal = tuple(r for r in receipts if permitted and r.place == ctx.place
                  and r.public is True and r.observable is True
                  and r.confirmed is True and ctx.observer in r.observers
                  and r.revision == ctx.revision
                  and r.observed_at <= ctx.now < r.expires_at)
    # Only exact event/target/params/delta repeats collapse, never similar prose.
    unique = {(r.receipt_id, r.target, r.params, r.delta): r for r in
              sorted(legal, key=lambda r: (r.receipt_id, r.target, r.delta,
                                          r.params, r.public_fact))}
    choices = tuple(sorted(unique.values(), key=lambda r: (r.receipt_id,
                           r.target, r.params, r.delta)))
    baseline = min(choices, key=lambda r: (-r.observed_at, -r.significance,
                                          r.last_shown, r.receipt_id,
                                          r.target, r.params, r.delta), default=None)
    payload = {"slot": "PLACE_RETURN_SELECT", "options": [
        {"id": f"o{i}", "fact": r.public_fact} for i, r in enumerate(choices)]}
    # Hash binds replay to the observer, operation, state and full legal identity.
    binding = digest((ctx.place, ctx.observer, ctx.operation, ctx.revision,
                      ctx.expected_revision, permitted, [(r.receipt_id, r.target,
                      r.params, r.delta, r.expires_at, r.public_fact) for r in choices]))
    reason = "INELIGIBLE" if not permitted else "NO_NEWS" if not choices else "LOCAL"
    request = None
    if 2 <= len(choices) <= 10:
        payload["request_digest"] = binding
        request = json.dumps(payload, sort_keys=True, ensure_ascii=False,
                             separators=(",", ":"))
        reason = "SHADOW_READY"
    return PlacePlan(choices, baseline.identity if baseline else None, request,
                     binding, ctx.revision, ctx.operation, ctx.observer, reason)


def select_place(plan: PlacePlan, now: int, advice: Advice | None = None,
                 *, replay: bool = False, saved: Decision | None = None) -> Decision:
    """Compare injected advice locally. No presentation/commit is performed."""
    live = tuple(r for r in plan.choices if r.observed_at <= now < r.expires_at)
    baseline = min(live, key=lambda r: (-r.observed_at, -r.significance,
                                       r.last_shown, r.receipt_id,
                                       r.target, r.params, r.delta), default=None)
    selected = baseline.identity if baseline else None
    reason, synthetic = plan.reason, 0
    if replay:
        valid = (saved is not None and saved.request_digest == plan.request_digest
                 and saved.revision == plan.revision and saved.operation == plan.operation
                 and saved.observer == plan.observer
                 and saved.selected_id in {r.identity for r in live})
        return Decision(saved.selected_id if valid else selected,
                        "REPLAY" if valid else "REPLAY_FALLBACK", plan.request_digest,
                        plan.revision, plan.operation, plan.observer)
    if plan.request_json is not None and advice is not None:
        synthetic = 1
        reason = "ADVICE_REJECTED"
        if (isinstance(advice, Advice) and type(advice.choice) is str
                and type(advice.expires_at) is int
                and advice.refused is False and advice.companion == "YES"
                and advice.request_digest == plan.request_digest
                and advice.revision == plan.revision and now < advice.expires_at):
            ids = {f"o{i}": r for i, r in enumerate(plan.choices)}
            chosen = ids.get(advice.choice)
            if chosen in live:
                selected, reason = chosen.identity, "SYNTHETIC_SHADOW_CHOICE"
    return Decision(selected, reason, plan.request_digest, plan.revision,
                    plan.operation, plan.observer, synthetic_answers=synthetic)


ROUTES = frozenset(("INDIVIDUAL_PROPOSAL", "GROUP_CONFIRMATION_REQUIRED",
                    "ASK", "NO_OPERATION"))


@dataclass(frozen=True)
class TableFacts:
    party_size: int
    current_seat: int
    speaker_seat: int
    verified: bool
    revision: int
    expected_revision: int
    # Checked parser/operation-template properties; never inferred from words here.
    kind: str  # NONE, QUESTION, CONDITIONAL, EXPLICIT, UNKNOWN
    potential_group_effect: bool | None
    continuity: tuple[str, ...]  # DECLINED / ACCEPTED / UNDECIDED; preserved verbatim


@dataclass(frozen=True)
class TableDecision:
    route: str
    continuity: tuple[str, ...]
    reason: str
    calls: int = 0
    effects: tuple = ()


def route_table(facts: TableFacts, synthetic_route: str | None = None,
                *, failure: bool = False) -> TableDecision:
    """Safe local baseline. Advice cannot downgrade consent or create consent."""
    valid = (facts.verified is True and type(facts.party_size) is int
             and 1 <= facts.party_size <= 4
             and type(facts.current_seat) is int and type(facts.speaker_seat) is int
             and 0 <= facts.current_seat < facts.party_size
             and facts.speaker_seat == facts.current_seat
             and facts.revision == facts.expected_revision
             and len(facts.continuity) == facts.party_size
             and all(s in {"DECLINED", "ACCEPTED", "UNDECIDED"}
                     for s in facts.continuity))
    baseline = "ASK"
    if valid:
        if facts.kind in {"NONE", "QUESTION"}:
            baseline = "NO_OPERATION"
        elif facts.kind in {"EXPLICIT", "CONDITIONAL"}:
            if facts.potential_group_effect is True and facts.party_size > 1:
                baseline = "GROUP_CONFIRMATION_REQUIRED"
            elif facts.kind == "EXPLICIT" and facts.potential_group_effect is False:
                baseline = "INDIVIDUAL_PROPOSAL"
            elif (facts.kind == "EXPLICIT" and facts.potential_group_effect is True
                  and facts.party_size == 1):
                baseline = "INDIVIDUAL_PROPOSAL"
    # ASK may refine ambiguity; an answer can never grant somebody else's choice.
    safe = (valid and not failure and type(synthetic_route) is str and synthetic_route in ROUTES
            and synthetic_route in {baseline, "ASK"})
    return TableDecision(synthetic_route if safe else baseline, facts.continuity,
                         "SYNTHETIC_SHADOW_ROUTE" if safe else "SAFE_BASELINE")
