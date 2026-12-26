#!/usr/bin/env python3
"""Zero-dependency validator for Aetherion's Codex .agents/skills/ pack.

Checks:
1. Every skill directory has SKILL.md with valid YAML frontmatter (name matches dir, description <= 1024 chars).
2. SKILL.md stays under 5,000 words (progressive disclosure budget).
3. agents/openai.yaml exists and includes display_name, short_description, and $skill-name in default_prompt.
4. All relative markdown links in SKILL.md resolve to existing files (1-level-deep references/scripts).
5. Check complete, unique rows for conditions, masteries, classes, armor, spells and QA cases.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

EXPECTED_CONDITIONS = [
    "BLINDED", "CHARMED", "DEAFENED", "EXHAUSTION", "FRIGHTENED",
    "GRAPPLED", "INCAPACITATED", "INVISIBLE", "PARALYZED", "PETRIFIED",
    "POISONED", "PRONE", "RESTRAINED", "STUNNED", "UNCONSCIOUS",
]

EXPECTED_MASTERIES = [
    "CLEAVE", "GRAZE", "NICK", "PUSH", "SAP", "SLOW", "TOPPLE", "VEX",
]

EXPECTED_CLASSES = [
    "Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk",
    "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard",
]

EXPECTED_SPELLS_WAVE1 = [
    "Light", "Fire Bolt", "Cure Wounds", "Shield", "Magic Missile",
    "Bless", "Healing Word", "Burning Hands", "Faerie Fire", "Thunderwave",
]

EXPECTED_ARMOR = [
    "PADDED", "LEATHER", "STUDDED_LEATHER", "HIDE", "CHAIN_SHIRT", "SCALE_MAIL",
    "BREASTPLATE", "HALF_PLATE", "RING_MAIL", "CHAIN_MAIL", "SPLINT", "PLATE", "SHIELD",
]
EXPECTED_TASKS = [f"T-{n:02}" for n in range(1, 9)]

NAME_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
LINK_RE = re.compile(r"\[[^\]]+\]\(([^)]+)\)")


def parse_frontmatter(text: str) -> tuple[dict[str, str], str]:
    if not text.startswith("---\n"):
        raise ValueError("Missing opening YAML frontmatter '---'")
    end = text.find("\n---\n", 4)
    if end == -1:
        raise ValueError("Missing closing YAML frontmatter '---'")
    raw = text[4:end]
    body = text[end + 5:]
    meta: dict[str, str] = {}
    for line in raw.splitlines():
        if not line.strip() or line.startswith(" ") or line.startswith("\t"):
            continue
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip().strip('"').strip("'")
    return meta, body


def visible_markdown(text: str) -> str:
    """Exclude disabled text and code examples from reference-table identity checks."""
    text = re.sub(r"<!--.*?(?:-->|$)", "", text, flags=re.DOTALL)
    lines = []
    fence = None
    for line in text.splitlines():
        marker = re.match(r"^ {0,3}(`{3,}|~{3,})(.*)$", line)
        if fence is not None:
            if marker and marker[1][0] == fence[0] and len(marker[1]) >= len(fence) and not marker[2].strip():
                fence = None
            continue
        if marker:
            fence = marker[1]
        else:
            lines.append(line)
    return "\n".join(lines)


def agent_fields(text: str) -> dict[tuple[str, str], list[str]]:
    """Read the existing simple interface/policy mappings without counting comments."""
    fields: dict[tuple[str, str], list[str]] = {}
    section = ""
    for line in text.splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line[0].isspace():
            section = line.strip().removesuffix(":")
        elif match := re.fullmatch(r" +([a-z_]+):\s*(.*)", line):
            value = match[2].split(" #", 1)[0].strip().strip("\"'")
            if value:
                fields.setdefault((section, match[1]), []).append(value)
    return fields


def validate_skills_dir(skills_dir: Path) -> list[str]:
    errors: list[str] = []
    if not skills_dir.is_dir():
        return [f"Skills directory not found: {skills_dir}"]

    skill_dirs = sorted(p for p in skills_dir.iterdir() if p.is_dir())
    if not skill_dirs:
        return [f"No skill subdirectories found in {skills_dir}"]

    seen_names: set[str] = set()


    for sdir in skill_dirs:
        skill_md = sdir / "SKILL.md"
        if not skill_md.is_file():
            errors.append(f"{sdir.name}: missing SKILL.md")
            continue

        text = skill_md.read_text(encoding="utf-8")
        try:
            meta, body = parse_frontmatter(text)
        except ValueError as exc:
            errors.append(f"{sdir.name}/SKILL.md: {exc}")
            continue

        name = meta.get("name", "")
        desc = meta.get("description", "")
        if not name:
            errors.append(f"{sdir.name}/SKILL.md: missing frontmatter 'name'")
        elif name != sdir.name:
            errors.append(f"{sdir.name}/SKILL.md: name '{name}' != directory '{sdir.name}'")
        elif not NAME_RE.match(name) or len(name) > 64:
            errors.append(f"{sdir.name}/SKILL.md: invalid name format '{name}'")
        if name in seen_names:
            errors.append(f"Duplicate skill name: {name}")
        seen_names.add(name)

        if not desc:
            errors.append(f"{sdir.name}/SKILL.md: missing frontmatter 'description'")
        elif len(desc) > 1024:
            errors.append(f"{sdir.name}/SKILL.md: description exceeds 1024 chars ({len(desc)})")

        word_count = len(body.split())
        if word_count > 5000:
            errors.append(f"{sdir.name}/SKILL.md: body too large ({word_count} words > 5000)")

        # Check relative links
        for match in LINK_RE.finditer(body):
            target = match.group(1).strip()
            if target.startswith(("http://", "https://", "mailto:", "#")):
                continue
            resolved = (sdir / target.split("#", 1)[0]).resolve()
            if not resolved.exists():
                errors.append(f"{sdir.name}/SKILL.md: broken relative link '{target}'")

        # Check Codex agents/openai.yaml
        openai_yaml = sdir / "agents" / "openai.yaml"
        if not openai_yaml.is_file():
            errors.append(f"{sdir.name}: missing agents/openai.yaml")
        else:
            oy = openai_yaml.read_text(encoding="utf-8")
            fields = agent_fields(oy)
            for section, req_key in (("interface", "display_name"), ("interface", "short_description"),
                                     ("interface", "default_prompt"), ("policy", "allow_implicit_invocation")):
                if len(fields.get((section, req_key), [])) != 1:
                    errors.append(f"{sdir.name}/agents/openai.yaml: expected one nonempty '{section}.{req_key}'")
            prompt = " ".join(fields.get(("interface", "default_prompt"), []))
            if not re.search(r"\$" + re.escape(name) + r"(?![a-z0-9-])", prompt):
                errors.append(f"{sdir.name}/agents/openai.yaml: default_prompt must reference '${name}'")

    # A mention in prose must not mask a missing or duplicated reference row.
    tables = (
        ("aetherion-dnd24-rules-core", "conditions-15-srd521.md", EXPECTED_CONDITIONS),
        ("aetherion-dnd24-combat-mastery", "weapon-masteries-8.md", EXPECTED_MASTERIES),
        ("aetherion-dnd24-character-builder", "classes-12-l1-matrix.md", EXPECTED_CLASSES),
        ("aetherion-dnd24-character-builder", "armor-ac-and-creation-2024.md", EXPECTED_ARMOR),
        ("aetherion-dnd24-spells-catalog", "spellcasting-2024-rules.md", EXPECTED_SPELLS_WAVE1),
        ("aetherion-kotlin-qa-verification", "mutation-and-negative-tests-map.md", EXPECTED_TASKS),
    )
    mandatory = {name for name, _, _ in tables} | {
        "aetherion-mobile-lan-i18n", "aetherion-gm-session-contract", "aetherion-pilot-rules"
    }
    for name in sorted(mandatory - seen_names):
        errors.append(f"Missing required skill: {name}")
    for skill, name, expected in tables:
        ref = skills_dir / skill / "references" / name
        if not ref.is_file():
            errors.append(f"Missing reference table: {name}")
            continue
        if name == "conditions-15-srd521.md":
            text = visible_markdown(ref.read_text(encoding="utf-8"))
            clause = re.search(r"^\|[^\n|]*\|\s*`PETRIFIED`\s*\|([^|]+)\|", text, re.MULTILINE)
            # Pin only the reviewed distinction that was repeatedly reversed in external audits.
            reviewed = ("resist all damage; immune to the Poisoned condition, "
                        "resistant to Poison damage; **NO Unaware in 2024**")
            if not clause or not clause[1].strip().endswith(reviewed):
                errors.append(f"{name}: recheck Petrified against SRD 5.2.1 p. 186 before changing these clauses")
        rows = re.findall(
            r"^\|(?:\s*[0-9]+\s*\|)?\s*`([A-Za-z0-9_ -]+)`\s*\|[^\n]*\|\s*$",
            visible_markdown(ref.read_text(encoding="utf-8")), re.MULTILINE,
        )
        if sorted(rows) != sorted(expected):
            errors.append(f"{name}: expected each domain row once, found {rows}")

    return errors


def main() -> int:
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(".agents/skills")
    errors = validate_skills_dir(target)
    if errors:
        print("VALIDATION FAILED:")
        for err in errors:
            print(f"  - {err}")
        return 1
    skill_count = len([p for p in target.iterdir() if p.is_dir()])
    print(f"VALIDATION PASSED: {skill_count} skills verified, 15/15 SRD 5.2.1 conditions, 8/8 Weapon Masteries, 12/12 classes, 13/13 armor rows, 10/10 SpellsWave1, 8/8 QA tasks, 0 broken skill links.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
