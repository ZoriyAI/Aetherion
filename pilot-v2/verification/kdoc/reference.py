"""Join source declarations and compiled relationships to Dokka. No network or game credentials."""
import json
import re
import shutil
import sys
from pathlib import Path


def build(inventory, html):
    pages = json.loads((html / "scripts/pages.json").read_text(encoding="utf-8"))
    locations = {row["description"]: row["location"] for row in pages if row["location"].endswith("/index.html")}
    rows, functions = {}, {}
    for line in inventory.read_text(encoding="utf-8").splitlines():
        if line.startswith("@fun\t"):
            _, fqn, doc = line.split("\t")
            functions.setdefault(fqn, []).append(doc)
            continue
        module, fqn, source, number, kind, doc, bases, fields, tests = line.split("\t")
        if fqn in rows:
            raise ValueError(f"Duplicate Kotlin type {fqn}")
        path = locations.get(fqn)
        if not path or not (html / path).resolve().is_relative_to(html.resolve()) or not (html / path).is_file():
            raise ValueError(f"Missing Dokka type page for {fqn}")
        rows[fqn] = dict(module=module, source=f"{source}:{int(number)}", kind=kind, doc=doc,
                         url="html/" + path, bases=bases.split(",") if bases else [],
                         fields=fields.split(",") if fields else [], tests=tests.split(",") if tests else [],
                         children=[], holders=[])
    for name, row in rows.items():
        row["external"] = [x for x in row["bases"] if x not in rows and not x.startswith("ai.aetherion.")]
        row["bases"] = [x for x in row["bases"] if x not in row["external"]]
        for key, reverse in (("bases", "children"), ("fields", "holders")):
            for target in row[key]:
                if target not in rows:
                    raise ValueError(f"Unresolved {key} from {name} to {target}")
                rows[target][reverse].append(name)
    # Inheritance must be acyclic. A mutual field reference, however, is legitimate.
    seen = set()

    def visit(name, pending):
        if name in pending:
            raise ValueError(f"Circular inheritance at {name}")
        if name not in seen:
            for parent in rows[name]["bases"]:
                visit(parent, pending | {name})
            seen.add(name)

    for name in rows:
        visit(name, set())
    methods = []
    for page in pages:
        key = page["description"]
        if key in functions:
            methods.append([key, page["name"], "html/" + page["location"], " ".join(functions[key])])
    return rows, methods


def verify(rows):
    if not rows:
        raise ValueError("Empty Kotlin project")
    for name in ("domain.WeaponProfile", "domain.WeaponComponent", "server.JevAdvisor", "server.PartyField"):
        if not rows["ai.aetherion." + name]["doc"]:
            raise ValueError(f"Document the rule owner {name}")
    profile = rows["ai.aetherion.domain.WeaponProfile"]
    if not {"ai.aetherion.domain." + x for x in ("WeaponComponent", "WeaponFacts")} <= set(profile["children"]):
        raise ValueError("Both the catalog and the equipped weapon must implement WeaponProfile")
    if not any(t.endswith(".WeaponProfileTest") for t in profile["tests"]):
        raise ValueError("Missing direct test for WeaponProfile")
    if not rows["ai.aetherion.domain.WeaponComponent"]["fields"]:
        raise ValueError("Missing weapon field navigation")


def render(rows, methods, template):
    payload = json.dumps([rows, methods], ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    if template.count("/*TYPE_MAP*/") != 1:
        raise ValueError("Expected one inventory placeholder")
    return template.replace("/*TYPE_MAP*/", payload)


def offline(raw, html):
    """Dokka's offlineMode prevents remote link resolution, but default HTML still loads a CDN and fetches local files."""
    html.mkdir(parents=True, exist_ok=True)
    playground = '<script type="text/javascript" src="https://unpkg.com/kotlin-playground@1/dist/playground.min.js" async="async"></script>'
    for src in raw.rglob("*"):
        if not src.is_file():
            continue
        dst = html / src.relative_to(raw)
        dst.parent.mkdir(parents=True, exist_ok=True)
        if src.suffix != ".html":
            shutil.copyfile(src, dst)
            continue
        markup = src.read_text(encoding="utf-8")
        prefix = "../" * (len(src.relative_to(raw).parts) - 1)
        markup = markup.replace(playground, f'<script src="{prefix}scripts/local-index.js"></script>')
        if re.search(r'<script[^>]+src=["\'](?:https?:)?//', markup, re.I):
            raise ValueError(f"Remote script on {src}")
        dst.write_text(markup, encoding="utf-8")
    # WebKit blocks fetch(file://...) even for sibling files. Supply only the two immutable local indexes.
    files = {p: (raw / p).read_text(encoding="utf-8") for p in ("navigation.html", "scripts/pages.json")}
    script = """if (location.protocol === 'file:') {
    const pages = new Map(Object.entries(%s).map(([path,text]) => [new URL(pathToRoot+path, location.href).href,text]));
    window.fetch = async path => {
        const url = new URL(path, location.href).href;
        if (!pages.has(url)) throw Error('Unknown offline resource');
        return new Response(pages.get(url));
    };
}""" % json.dumps(files, ensure_ascii=False)
    (html / "scripts/local-index.js").write_text(script, encoding="utf-8")


if __name__ == "__main__":
    inventory, raw, dest = map(Path, sys.argv[1:])
    result, methods = build(inventory, raw)
    verify(result)
    offline(raw, dest / "html")
    template = Path(__file__).with_name("map.html").read_text(encoding="utf-8")
    (dest / "index.html").write_text(render(result, methods, template), encoding="utf-8")
    print(f"Kotlin types: {len(result)}, KDoc: {sum(bool(x['doc']) for x in result.values())}, "
          f"parent edges: {sum(len(x['bases']) for x in result.values())}, "
          f"field edges: {sum(len(x['fields']) for x in result.values())}")
