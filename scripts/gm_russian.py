"""Conservative, local speech-only Russian preparation for the GM voice.

This module does not alter the campaign's displayed or persisted narration. It
does not infer stress, names, homographs, grammatical case, dates or identifiers.
An operator may mark a single Russian word with ё or a combining acute accent;
Qwen's response to that Unicode accent still requires a listening check. No
engine-specific '+' stress convention or SSML is generated.
"""
import re
import unicodedata

_ACUTE = "\u0301"
_VOWELS = frozenset("аеёиоуыэюя")
_WORD = re.compile(r"[А-Яа-яЁё]+(?:\u0301[А-Яа-яЁё]*)*")
# Exact spellings only. In particular: все/всё, осел/осёл, берет/берёт,
# узнает/узнаёт and передохнет/передохнёт must never be guessed globally.
_YO = {
    "еще": "ещё", "ее": "её", "ежик": "ёжик", "еж": "ёж",
    "елка": "ёлка", "елки": "ёлки", "елку": "ёлку",
    "вперед": "вперёд", "вдвоем": "вдвоём", "втроем": "втроём",
    "идет": "идёт", "идем": "идём", "идешь": "идёшь", "идете": "идёте",
    "пришел": "пришёл", "ушел": "ушёл", "трех": "трёх", "четырех": "четырёх",
}
_SMALL = ("ноль", "один", "два", "три", "четыре", "пять", "шесть", "семь",
          "восемь", "девять", "десять", "одиннадцать", "двенадцать",
          "тринадцать", "четырнадцать", "пятнадцать", "шестнадцать",
          "семнадцать", "восемнадцать", "девятнадцать")
_TENS = ("", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят",
         "семьдесят", "восемьдесят", "девяносто")
_HUNDREDS = ("", "сто", "двести", "триста", "четыреста", "пятьсот",
             "шестьсот", "семьсот", "восемьсот", "девятьсот")
_FEMININE = frozenset(("монета", "монеты", "монет", "ячейка", "ячейки", "ячеек",
                        "минута", "минуты", "минут", "секунда", "секунды", "секунд"))
# Spell out only fixed, case-sensitive game abbreviations; ordinary words such
# as «оз» and ambiguous address/time abbreviations are left alone.
_ABBREVIATIONS = {"HP": "очки здоровья", "ОЗ": "очки здоровья",
                  "AC": "класс защиты", "КД": "класс доспеха",
                  "DC": "сложность", "СЛ": "сложность",
                  "NPC": "неигровой персонаж", "НПС": "неигровой персонаж",
                  "XP": "опыт"}
_ABBREVIATION = re.compile(r"(?<![\w-])(?:" + "|".join(_ABBREVIATIONS) + r")(?![\w-])")
_SHORT_FORMS = {"т.е.": "то есть", "т.д.": "так далее", "т.п.": "тому подобное"}
_SHORT_FORM = re.compile(r"(?<!\w)т\.\s*[едп]\.(?!\w)")
_DICE = re.compile(r"(?<![\w.+/−–—-])(?P<count>[1-9][0-9]{0,2})?"
                   r"[dDдДкК](?P<sides>100|20|12|10|8|6|4)"
                   r"(?:\s*(?P<sign>[+−-])\s*(?P<bonus>0|[1-9][0-9]{0,2}))?"
                   r"(?![\w+−–—/\-]|\.[0-9]|\s*[+−-])")
_INTEGER = re.compile(r"(?<![\w.,:/+−–—-])(?P<sign>[−-])?"
                      r"(?P<number>0|[1-9][0-9]{0,5})"
                      r"(?![\w:/+−–—-]|[.,][0-9])")
_OPAQUE = re.compile(r"https?://\S+|\b[\w.+-]+@[\w.-]+\.[A-Za-z]+\b|`[^`]*`")


def _plural(number: int, forms: tuple[str, str, str]) -> str:
    return forms[2] if 11 <= number % 100 <= 14 else forms[
        0 if number % 10 == 1 else 1 if 2 <= number % 10 <= 4 else 2]


def _cardinal(number: int, feminine: bool = False) -> str:
    if number == 0:
        return _SMALL[0]
    parts = []
    if number >= 1000:
        thousands, number = divmod(number, 1000)
        parts += [_cardinal(thousands, True),
                  _plural(thousands, ("тысяча", "тысячи", "тысяч"))]
    if number >= 100:
        hundreds, number = divmod(number, 100)
        parts.append(_HUNDREDS[hundreds])
    if number >= 20:
        tens, number = divmod(number, 10)
        parts.append(_TENS[tens])
    if number:
        parts.append({1: "одна", 2: "две"}.get(number, _SMALL[number])
                     if feminine else _SMALL[number])
    return " ".join(parts)


def _cased(source: str, marked: str) -> str:
    """Retain the source's case per letter, including mixed-case identities."""
    letters = iter(source)
    result = []
    for letter in marked:
        if letter == _ACUTE:
            result.append(letter)
        else:
            original = next(letters)
            result.append(letter.upper() if original.isupper() else letter.lower())
    return "".join(result)


def _pronunciations(values: dict[str, str] | None) -> dict[str, str]:
    if values is None:
        return {}
    if not isinstance(values, dict):
        raise ValueError("invalid_pronunciations")
    checked = {}
    for source, marked in values.items():
        if not isinstance(source, str) or not isinstance(marked, str):
            raise ValueError("invalid_pronunciation_word")
        source, marked = (unicodedata.normalize("NFC", word) for word in (source, marked))
        if not re.fullmatch(r"[А-Яа-яЁё]{1,64}", source) or not _WORD.fullmatch(marked):
            raise ValueError("invalid_pronunciation_word")
        if marked.count(_ACUTE) > 1 or ("ё" in marked.casefold() and _ACUTE in marked):
            raise ValueError("conflicting_pronunciation_stress")
        for index, letter in enumerate(marked):
            if letter == _ACUTE and (index == 0 or marked[index - 1].casefold() not in _VOWELS):
                raise ValueError("invalid_pronunciation_stress")
        plain = marked.replace(_ACUTE, "").casefold()
        if len(source) != len(plain) or any(
                left != right and (left, right) != ("е", "ё")
                for left, right in zip(source.casefold(), plain)):
            raise ValueError("pronunciation_must_preserve_spelling")
        key = source.casefold()
        if key in checked:
            raise ValueError("duplicate_pronunciation_word")
        checked[key] = marked.casefold()
    return checked


def _prepare_span(text: str, pronunciations: dict[str, str]) -> str:
    def dice(match):
        before, after = text[:match.start()].rstrip(), text[match.end():].lstrip()
        if ((before and before[-1] in "/+−-") or
                (after and after[0] in "/+−-")):
            return match[0]
        count = int(match["count"] or "1")
        sides = int(match["sides"])
        result = (f'{_cardinal(count)} {_plural(count, ("кубик", "кубика", "кубиков"))}'
                  f' на {_cardinal(sides)} {_plural(sides, ("грань", "грани", "граней"))}')
        if match["sign"]:
            result += f' {"плюс" if match["sign"] == "+" else "минус"} {_cardinal(int(match["bonus"]))}'
        return result

    text = _DICE.sub(dice, text)
    text = _ABBREVIATION.sub(lambda match: _ABBREVIATIONS[match[0]], text)
    text = _SHORT_FORM.sub(lambda match: _SHORT_FORMS[re.sub(r"\s", "", match[0])], text)

    def integer(match):
        # Do not normalize only part of a spaced arithmetic expression, date,
        # range, ratio or an unsupported extended dice expression.
        before, after = text[:match.start()].rstrip(), text[match.end():].lstrip()
        if ((before and before[-1] in "/+−–—-") or
                (after and after[0] in "/+−–—-")):
            return match[0]
        following = re.match(r"\s+([А-Яа-яЁё]+)\b", text[match.end():])
        feminine = bool(following and following[1].casefold() in _FEMININE)
        return ("минус " if match["sign"] else "") + _cardinal(int(match["number"]), feminine)

    text = _INTEGER.sub(integer, text)

    def word(match):
        source = match[0]
        # Existing explicit stress wins. Never partially match an identifier or
        # mixed-script word, and do not guess within a hyphenated identity.
        before = text[match.start() - 1:match.start()] if match.start() else ""
        after = text[match.end():match.end() + 1]
        if _ACUTE in source or any(char.isalnum() or char in "_-" for char in before + after):
            return source
        marked = pronunciations.get(source.casefold()) or _YO.get(source.casefold())
        return _cased(source, marked) if marked else source

    return _WORD.sub(word, text)


def prepare_russian(text: str, pronunciations: dict[str, str] | None = None) -> str:
    """Return speech text; reject unsafe pronunciation rewrites explicitly.

    Bare integers through 999999 use cardinal nominative forms; a short explicit
    unit list supports feminine forms. Dates, decimals, ranges, ordinals, URLs,
    email addresses and inline code stay unchanged. No general Russian case
    inference is claimed. A pronunciation dictionary maps a complete Russian
    word to exactly its letters, with optional е→ё or one vowel acute accent.
    """
    if not isinstance(text, str):
        raise TypeError("speech_text_must_be_string")
    checked = _pronunciations(pronunciations)
    text = unicodedata.normalize("NFC", text)
    if any(unicodedata.category(char) in ("Cc", "Cf", "Cs") and char not in "\n\r\t"
           for char in text):
        raise ValueError("speech_control_character")
    if re.search(r"<\s*/?\s*[A-Za-zА-Яа-я!]", text):
        raise ValueError("speech_markup_not_supported")
    parts, position = [], 0
    for match in _OPAQUE.finditer(text):
        parts.extend((_prepare_span(text[position:match.start()], checked), match[0]))
        position = match.end()
    parts.append(_prepare_span(text[position:], checked))
    return re.sub(r"\s+", " ", "".join(parts)).strip()


def russian_phrases(text: str, limit: int = 110) -> list[str]:
    """Prepare and split at natural pauses, keeping every word and punctuation.

    Joining the chunks with spaces reproduces prepare_russian(text). A single
    token exceeding the character budget is rejected rather than cut or omitted.
    Splitting never creates punctuation-only clips or strips a Unicode accent.
    """
    if isinstance(limit, bool) or not isinstance(limit, int) or limit < 1:
        raise ValueError("invalid_speech_phrase_limit")
    return prepared_phrases(prepare_russian(text), limit)


def prepared_phrases(text: str, limit: int) -> list[str]:
    """Split previously annotated speech without running the word normalizer twice."""
    if type(limit) is not int or limit < 1:
        raise ValueError("invalid_speech_phrase_limit")
    if not text:
        return []
    words = text.split()
    if any(len(word) > limit for word in words):
        raise ValueError("speech_token_exceeds_phrase_limit")
    chunks, current = [], []
    size = 0
    for word in words:
        if current and size + 1 + len(word) > limit:
            chunks.append(" ".join(current))
            current, size = [], 0
        current.append(word)
        size += len(word) + (1 if len(current) > 1 else 0)
        # End sentences unconditionally; clauses are useful pauses once at
        # least half the requested budget has been used.
        if re.search(r'[.!?…][»”"\')\]]*$', word) or (
                size >= limit // 2 and re.search(r'[,;:—][»”"\')\]]*$', word)):
            chunks.append(" ".join(current))
            current, size = [], 0
    if current:
        chunks.append(" ".join(current))
    # Standalone punctuation belongs to a neighboring phrase. If the budget
    # cannot preserve it there, reject rather than silently drop the marks.
    for index in range(len(chunks) - 1, -1, -1):
        if not any(char.isalnum() for char in chunks[index]):
            if index and len(chunks[index - 1]) + 1 + len(chunks[index]) <= limit:
                chunks[index - 1] += " " + chunks.pop(index)
            elif index + 1 < len(chunks) and len(chunks[index]) + 1 + len(chunks[index + 1]) <= limit:
                chunks[index:index + 2] = [chunks[index] + " " + chunks[index + 1]]
            else:
                raise ValueError("speech_phrase_has_no_words")
    return chunks
