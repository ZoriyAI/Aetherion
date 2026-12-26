#!/usr/bin/env python3
"""Zero-dependency validator for Aetherion's Codex .agents/skills/ pack.

Checks:
1. Every skill directory has SKILL.md with valid YAML frontmatter (name matches dir, description <= 1024 chars).
2. SKILL.md stays under 5,000 words (progressive disclosure budget).
3. agents/openai.yaml exists and includes display_name, short_description, and $skill-name in default_prompt.
4. All relative markdown links in SKILL.md resolve to existing files (1-level-deep references/scripts).
5. Domain completeness: all 15 SRD 5.2.1 conditions and all 8 Weapon Masteries are documented.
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
            resolved = (sdir / target).resolve()
            if not resolved.exists():
                errors.append(f"{sdir.name}/SKILL.md: broken relative link '{target}'")

        # Check Codex agents/openai.yaml
        openai_yaml = sdir / "agents" / "openai.yaml"
        if not openai_yaml.is_file():
            errors.append(f"{sdir.name}: missing agents/openai.yaml")
        else:
            oy = openai_yaml.read_text(encoding="utf-8")
            for req_key in ("display_name:", "short_description:", "default_prompt:", "allow_implicit_invocation:"):
                if req_key not in oy:
                    errors.append(f"{sdir.name}/agents/openai.yaml: missing '{req_key}'")
            if f"${name}" not in oy:
                errors.append(f"{sdir.name}/agents/openai.yaml: default_prompt must reference '${name}'")

    # A mention in prose must not mask a missing or duplicated reference row.
    tables = (
        ("aetherion-dnd24-rules-core", "conditions-15-srd521.md", EXPECTED_CONDITIONS),
        ("aetherion-dnd24-combat-mastery", "weapon-masteries-8.md", EXPECTED_MASTERIES),
    )
    mandatory = {name for name, _, _ in tables} | {
        "aetherion-dnd24-spells-catalog", "aetherion-gm-session-contract"
    }
    for name in sorted(mandatory - seen_names):
        errors.append(f"Missing required skill: {name}")
    for skill, name, expected in tables:
        ref = skills_dir / skill / "references" / name
        if not ref.is_file():
            errors.append(f"Missing reference table: {name}")
            continue
        rows = re.findall(
            r"^\|(?:\s*[0-9]+\s*\|)?\s*`([A-Z_]+)`\s*\|[^\n]*\|\s*$",
            ref.read_text(encoding="utf-8"), re.MULTILINE,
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
    print(f"VALIDATION PASSED: {skill_count} skills verified, 15/15 SRD 5.2.1 conditions, 8/8 Weapon Masteries, 0 broken links.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
