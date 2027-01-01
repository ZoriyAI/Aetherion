"""Offline, conservative RUAccent 2.0.0 annotations for Russian GM speech.

Call after gm_russian.prepare_russian. Only high-confidence ``homograph``
records are accepted; small/dict/morph/case/ngram/frequent guesses are ignored.
No ordinary word receives a gratuitous accent. Existing ё and acute accents,
protected names/phrases, source case, whitespace and punctuation win verbatim.

RUAccent v2's _resolve downloads through its own urllib hub when a local model
directory is absent: HF_HUB_OFFLINE alone DOES NOT disable that path. This
adapter checks every small-tier asset and uses a local Pipeline subclass whose
resolver never delegates to the hub. Audited v2 inference uses
local ONNX CPU sessions only. A different package version is rejected.

Model confidence is evidence, not linguistic truth. Short contexts such as
"Он берет." and "Он осел." fell below 0.90 in a retained CPU probe, so these
were preserved. The dictionary also regards перед, собрались and ворот as
homographs and can annotate them. Use explicit pronunciation
dictionary entries/protected spellings when the reading matters. Unicode acute
handling and the resulting voice require a separate listening check.
"""
from collections.abc import Collection
import logging
import math
from pathlib import Path
import re
import threading

_LOG = logging.getLogger(__name__)
_ACUTE = "\u0301"
_VOWELS = frozenset("аеёиоуыэюя")
_WORD = re.compile(r"[А-Яа-яЁё+\u0301]+(?:-[А-Яа-яЁё+\u0301]+)*")
_PLAIN = re.compile(r"[А-Яа-яЁё]+")
_OPAQUE = re.compile(r"https?://\S+|\b[\w.+-]+@[\w.-]+\.[A-Za-z]+\b|`[^`]*`")
MIN_PROBABILITY = 0.90
_ASSETS = (
    "homograph_small/ctx_multi.onnx", "homograph_small/meta.json",
    "homograph_small/variants.json", "homograph_small/var_table.npy",
    "homograph_small/cands.json", "homograph_small/majority.json",
    "homograph_small/morphdict.json.gz", "homograph_small/morph_pick.json.gz",
    "homograph_small/tokenizer/tokenizer.json",
    "homograph_small/tokenizer/tokenizer_config.json",
    "stress_small/model.onnx", "stress_small/meta.json", "stress_patch.json.gz",
)


class ProsodyError(RuntimeError):
    """Recoverable speech-preparation refusal carrying a safe reason code."""


def _fail(code: str) -> None:
    _LOG.error("component=gm_prosody stage=prepare reason=%s outcome=refused", code)
    raise ProsodyError(code) from None


def _preflight(workdir: str) -> Path:
    if not isinstance(workdir, str):
        _fail("prosody_workdir_must_be_absolute")
    root = Path(workdir)
    if not root.is_absolute():
        _fail("prosody_workdir_must_be_absolute")
    try:
        missing = any(not (root / name).is_file() for name in _ASSETS)
    except (OSError, ValueError):
        _fail("prosody_local_assets_unreadable")
    if missing:
        _fail("prosody_local_assets_missing")
    return root


def _load_model(workdir: str):
    root = _preflight(workdir)  # before import or any resolver/downloader
    try:
        import ruaccent
        from ruaccent.v2.pipeline import Pipeline
        if ruaccent.__version__ != "2.0.0":
            _fail("prosody_unsupported_ruaccent_version")

        class LocalPipeline(Pipeline):
            @staticmethod
            def _resolve(repo, workdir, tier, use_dictionary=False):
                if repo is not None or tier != "small" or use_dictionary:
                    _fail("prosody_unsupported_model_configuration")
                return _preflight(workdir)  # never call the inherited resolver

        # RUAccent.load(model='small') delegates to this exact engine. Its
        # public facade cannot inject a resolver; subclass only this boundary
        # to remove the downloader without changing process-global functions.
        model = LocalPipeline(tier="small", threads=1, workdir=str(root),
                              use_dictionary=False, conservative=0.0, prep_shifts=False)
    except ProsodyError:
        raise
    except Exception:
        _fail("prosody_local_model_load_failed")
    _LOG.info("component=gm_prosody stage=load outcome=ready device=CPU threads=1")
    return model


def _boundary(char: str) -> bool:
    return bool(char and (char.isalnum() or char in "_\u0301+-"))


def _whole(text: str, start: int, end: int) -> bool:
    return not (_boundary(text[start - 1:start] if start else "") or
                _boundary(text[end:end + 1]))


def _protected_spans(text: str, protected: Collection[str]) -> list[tuple[int, int]]:
    spans = [m.span() for m in _OPAQUE.finditer(text)]
    for name in protected:
        if not isinstance(name, str) or not name:
            _fail("prosody_invalid_protected_word")
        for match in re.finditer(re.escape(name), text, re.IGNORECASE):
            if _whole(text, *match.span()):
                spans.append(match.span())
    return spans


def _overlaps(start: int, end: int, spans: list[tuple[int, int]]) -> bool:
    return any(start < right and end > left for left, right in spans)


def _annotation(original: str, marked: str) -> str | None:
    """Validate spelling and translate a single RUAccent '+' to Unicode acute."""
    if not isinstance(marked, str) or marked.count("+") > 1 or _ACUTE in marked:
        return None
    plain = marked.replace("+", "")
    if not _PLAIN.fullmatch(plain) or len(plain) != len(original):
        return None
    if any(a.casefold() != b.casefold() and
           (a.casefold(), b.casefold()) != ("е", "ё")
           for a, b in zip(original, plain)):
        return None
    pos = marked.find("+")
    if pos >= 0 and (pos + 1 >= len(marked) or marked[pos + 1].casefold() not in _VOWELS):
        return None
    # ё is sufficient by itself. Conflicting stress is never accepted.
    if "ё" in plain.casefold() and pos >= 0 and plain[pos].casefold() != "ё":
        return None
    cased = "".join(b.upper() if a.isupper() else b.lower() for a, b in zip(original, plain))
    if pos >= 0 and "ё" not in plain.casefold():
        cased = cased[:pos + 1] + _ACUTE + cased[pos + 1:]
    return cased


def _confident(record: dict) -> bool:
    probability, candidates, probabilities = (record.get(k) for k in ("prob", "cands", "probs"))
    if (type(probability) not in (int, float) or not math.isfinite(probability) or
            not MIN_PROBABILITY <= probability <= 1 or
            not isinstance(candidates, list) or not isinstance(probabilities, list) or
            len(candidates) < 2 or len(candidates) != len(probabilities) or
            any(not isinstance(c, str) for c in candidates) or len(set(candidates)) != len(candidates) or
            record.get("out") not in candidates or
            any(type(p) not in (int, float) or not math.isfinite(p) or not 0 <= p <= 1
                for p in probabilities)):
        return False
    chosen = probabilities[candidates.index(record["out"])]
    return (math.isclose(sum(probabilities), 1.0, abs_tol=1e-5) and
            math.isclose(chosen, probability, abs_tol=1e-6) and chosen == max(probabilities))


class OfflineProsody:
    """Local small-tier CPU model; no downloads, no audio and no campaign writes.

    Missing/corrupt assets, inference errors or invalid offsets raise ProsodyError
    before any result escapes. Unsafe annotations/low confidence are rejected
    individually with a reason-only warning. Protected is a collection of full
    names or phrases (dictionary keys are suitable); matching ignores case.
    """

    def __init__(self, workdir: str):
        self._model = _load_model(workdir)
        self._lock = threading.Lock()

    def apply(self, text: str, protected: Collection[str] = ()) -> str:
        if not isinstance(text, str) or isinstance(protected, (str, bytes)) or not isinstance(protected, Collection):
            _fail("prosody_invalid_input")
        spans = _protected_spans(text, protected)
        # '+' in caller text may be an operator (меч+щит), never prosody.
        # Only annotations in the model's out field use its '+' convention.
        words = {m.span(): m.group() for m in _WORD.finditer(text)}
        if not any(any(c.isalpha() for c in word) for word in words.values()):
            return text
        try:
            # RUAccent's tokenizer does not include Unicode acute: without
            # masking it would independently analyze fragments of an already
            # stressed word. Spaces keep every remaining original offset.
            model_chars = list(text)
            for (start, end), word in words.items():
                if _ACUTE in word or "+" in word:
                    model_chars[start:end] = " " * (end - start)
            with self._lock:
                records = self._model.analyze("".join(model_chars))
        except Exception:
            _fail("prosody_inference_failed")
        if not isinstance(records, list):
            _fail("prosody_invalid_analysis")
        # Validate ALL offsets before applying ANY suggestion. Never sort a
        # malformed response: that can hide duplicated or swapped records.
        previous = 0
        for r in records:
            if not isinstance(r, dict):
                _fail("prosody_invalid_analysis")
            start, end = r.get("start"), r.get("end")
            if (type(start) is not int or type(end) is not int or
                    not 0 <= start < end <= len(text) or start < previous or
                    words.get((start, end)) != r.get("word") or text[start:end] != r.get("word")):
                _fail("prosody_invalid_analysis")
            previous = end
        parts, cursor, rejected = [], 0, 0
        for r in records:
            start, end, word = r["start"], r["end"], r["word"]
            if (r.get("source") != "homograph" or not _whole(text, start, end) or
                    _overlaps(start, end, spans) or _ACUTE in word or "ё" in word.casefold() or
                    not _PLAIN.fullmatch(word)):
                continue
            fixed = _annotation(word, r.get("out")) if _confident(r) else None
            if fixed is None:
                rejected += 1
                continue
            if "ё" not in fixed.casefold() and sum(c.casefold() in _VOWELS for c in word) == 1:
                fixed = word  # a monosyllable needs no additional stress mark
            parts.extend((text[cursor:start], fixed))
            cursor = end
        parts.append(text[cursor:])
        if rejected:
            _LOG.warning("component=gm_prosody stage=annotate reason=untrusted_annotation outcome=preserved count=%d", rejected)
        return "".join(parts)
