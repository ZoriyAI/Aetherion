"""Offline experiment only. Never reads or writes a user's live world."""
from dataclasses import dataclass


@dataclass(frozen=True)
class Report:
    game: str
    event: str
    fact: str
    at: int
    statement: str
    witness: str
    learned: int
    via: str | None = None


def record(history, report):
    """No mutation. A relay cannot rewrite its cause or predate its source."""
    if report.learned < report.at or not report.witness:
        raise ValueError("impossible timeline")
    if report in history:
        return history
    evidence = [r for r in history if (r.game, r.event) == (report.game, report.event)]
    if any((r.fact, r.at, r.statement) != (report.fact, report.at, report.statement) for r in evidence):
        raise ValueError("event mismatch")
    if any(r.witness == report.witness for r in evidence):
        raise ValueError("learning was already recorded")
    if report.via is not None:
        if not any(r.witness == report.via and r.learned <= report.learned for r in evidence):
            raise ValueError("source has not learned this fact")
    return (*history, report)


def belief(history, game, fact, witness, at, known_by):
    """Latest occurrence known by this witness at the requested knowledge cutoff."""
    seen = [r for r in history if r.game == game and r.witness == witness
            and r.fact == fact and r.at <= at and r.learned <= known_by]
    if not seen:
        return None
    latest = max(r.at for r in seen)
    values = {r.statement for r in seen if r.at == latest}
    return values.pop() if len(values) == 1 else None
