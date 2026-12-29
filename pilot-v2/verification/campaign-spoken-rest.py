"""Drive server-owned rest windows for the two spoken-table player bots.

The chooser returns CONFIRM or CANCEL after seeing the explicit consequences.
It never supplies time, dice, recovery amounts or a saved-state replacement.
"""


def resolve_rest(table, choose, replay, record):
    """Return the last command, or None when there was no rest window.

    Each mutation is replayed before the next decision. Refuse unknown windows
    instead of silently continuing the campaign with an unresolved decision.
    """
    command = None
    while table.view.get("rest") is not None:
        rest = table.view["rest"]
        if rest.get("kind") == "LONG":
            if rest.get("phase") not in ("RESTING", "INTERRUPTED"):
                raise RuntimeError("Unsupported long-rest phase: " + str(rest.get("phase")))
            if rest.get("canFinish") is True:
                verb, fields = "REST_FINISH", {}
            elif rest["phase"] == "INTERRUPTED":
                verb, fields = _choice(choose, rest, table.view.get("runtime"),
                    "CONFIRM — возобновить свой прерванный долгий отдых. CANCEL — прекратить его без завершения.",
                    "REST_RESUME", {})
            else:
                verb, fields = _choice(choose, rest, table.view.get("runtime"),
                    "CONFIRM — продолжить свой долгий отдых сном до необходимой длительности. "
                    "CANCEL — прекратить отдых сейчас без завершения.",
                    "REST_STEP", {"activity": "SLEEP", "untilComplete": True})
        elif "kind" not in rest and type(rest.get("canSpend")) is bool:
            if rest["canSpend"]:
                verb, fields = _choice(choose, rest, table.view.get("runtime"),
                    "Короткий отдых уже завершён. CONFIRM — потратить одну собственную кость хитов "
                    "для лечения. CANCEL — закончить окно отдыха без траты этой кости.",
                    "REST_SPEND", {}, cancel="REST_FINISH")
            else:
                verb, fields = "REST_FINISH", {}
        else:
            raise RuntimeError("Unsupported rest window")
        before = table.view["revision"]
        command = table.step(verb, **fields)
        if table.view["revision"] <= before:
            raise RuntimeError("Rest command made no revision progress")
        replay(table, command)
        record(table, restDecision=verb, revision=table.view["revision"],
               restNarration=dict(status="NOT_REQUESTED", reason="REST_WINDOW_CONTROL_ONLY"))
    return command


def _choice(choose, rest, runtime, meaning, confirm, fields, cancel="REST_STOP"):
    choice = choose(dict(rest=rest, runtime=runtime, decisionMeaning=meaning))
    if choice not in ("CONFIRM", "CANCEL"):
        raise RuntimeError("Unsupported rest choice: " + str(choice))
    return (confirm, fields) if choice == "CONFIRM" else (cancel, {})
