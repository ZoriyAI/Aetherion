#!/usr/bin/env python3
"""Maintain the source and received-material indexes. Never extract received archives."""
import argparse
import csv
import hashlib
import io
from pathlib import Path
import re
import shutil
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
INDEX = ROOT / "docs/project-memory"
GENERATED = {"source-files.csv", "received-materials.csv", "archive-members.csv"}
ATTACHMENT_ROOT = Path("/tmp/codex-remote-attachments/01a250cd-e803-7b23-8fd0-3d20aff3e9e6")

def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args], text=True).strip()

def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def local_store():
    common = Path(git("rev-parse", "--path-format=absolute", "--git-common-dir"))
    return common.parent / ".local/project-memory"

def csv_text(fields, rows):
    stream = io.StringIO(newline="")
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(fields)
    writer.writerows(rows)
    return stream.getvalue()

def source_role(name):
    p = Path(name)
    s = name.lower()
    ext = p.suffix.lower()
    rules = [
        ("pilot-v2/core-domain/", "Доменные типы и контракты состояния"),
        ("pilot-v2/core-rules/", "Детерминированные игровые правила и расчёты"),
        ("pilot-v2/ai-director/", "Интеграция ИИ и обработка предложений"),
        ("pilot-v2/catalog-store/", "Каталог и хранение данных кампаний"),
        ("pilot-v2/server-app/", "Сервер кампаний и обработка игровых команд"),
        ("pilot-v2/observer-projection/", "Представления состояния для участников"),
        ("pilot-v2/world-skin/", "Оформление мира и языковые представления"),
        ("pilot-v2/mobile-shell/", "Клиент общего телефона и его проверки"),
        ("pilot-v2/client-i18n/", "Локализация клиента и проверки переводов"),
        ("pilot-v2/arch-tests/", "Проверки архитектурных границ"),
        ("pilot-v2/verification/", "Воспроизводимые сценарии и проверки поставки"),
        ("pilot-v2/docs/adr/", "Решение по архитектуре и его обоснование"),
        ("pilot-v2/docs/standards/", "Инженерный стандарт Pilot 2"),
        ("pilot-v2/docs/", "Документация игрового движка и архитектуры"),
        ("pilot-v2/data/", "Данные и справочные материалы движка"),
        ("pilot-v2/gradle/", "Настройки сборки Gradle"),
        ("pilot-v2/licenses/", "Лицензии и проверки зависимостей"),
        ("pilot-v2/examples/", "Примеры конфигурации"),
        ("pilot-v2/scripts/", "Вспомогательные операции Pilot 2"),
        ("ops/pilot-2.0/release/", "Сборка и запуск комплекта для ПК"),
        ("ops/pilot-2.0/lan/", "Запуск и проверка доступа по домашней сети"),
        ("unreal/source/", "Нативный клиент Unreal и инструменты редактора"),
        ("unreal/content/", "Ресурсы Unreal и локализация"),
        ("unreal/artsource/", "Редактируемые художественные исходники"),
        ("unreal/art-pipeline/", "Описание художественного конвейера"),
        ("unreal/scripts/", "Автоматизация Unreal"),
        ("unreal/config/", "Настройки проекта Unreal"),
        ("locales/", "Исходные строки локализации"),
        ("web/", "Веб-ресурсы и клиентские представления"),
        ("data/", "Исходные данные и проверенные выгрузки каталога"),
        ("docs/project-memory/", "Памятка проекта и указатели на материалы"),
        ("docs/pilot-2.0/", "История выпусков, исследования и задания Pilot 2"),
        ("docs/srd-review/", "Проверенная выгрузка и описание источников SRD"),
        ("docs/", "Проектная документация и исторические материалы"),
        (".agents/skills/", "Инструкции и проверки для агента разработки"),
        (".github/workflows/", "Автоматические проверки GitHub"),
        ("scripts/", "Инструменты разработки и проверки"),
        ("tests/", "Проверки исторического приложения"),
        ("src/", "Исходный код исторического приложения"),
        ("engine/", "Исторический игровой движок"),
        ("packages/", "Общие пакеты исторического приложения"),
        ("art/", "Художественные материалы"),
    ]
    base = next((v for k,v in rules if s.startswith(k)), "Конфигурация или обзор репозитория")
    if "/src/test/" in s or "/test/" in s or s.endswith((".test.mjs", ".test.ts")) or p.name.endswith("Test.kt"):
        base += " · тест"
    elif ext in (".md", ".rst"):
        base += " · документ"
    elif ext in (".sql", ".sqlite", ".jsonl", ".csv", ".json"):
        base += " · данные"
    elif ext in (".png", ".jpg", ".jpeg", ".webp", ".uasset", ".umap", ".blend", ".glb"):
        base += " · ресурс"
    return base

def source_index():
    names = subprocess.check_output(
        ["git", "-C", str(ROOT), "ls-files", "-z", "--cached", "--others", "--exclude-standard"]
    ).decode().split("\0")
    own = {"docs/project-memory/" + x for x in GENERATED}
    names = sorted({x for x in names if x and x not in own and (ROOT / x).is_file()})
    return csv_text(["path", "purpose"], ((n, source_role(n)) for n in names))

def material_role(name):
    n = name.lower()
    for words, label in [
        (("jev",), "Исследование Jev и вариантов применения"),
        (("mcp", "external-api"), "Исследование внешних справочных источников"),
        (("gemini", "grok", "audit", "review", "research"), "Исследование или независимый аудит"),
        (("skill",), "Навыки и инструкции для агентов"),
        (("comfyui", "blender", "unreal", "aaa", "ui-refs"), "Художественные материалы и интерфейс"),
        (("catalog", "canonical", "srd", "books", "db"), "Материалы каталога и правил"),
        (("master_kit", "architecture", "architect"), "Архитектурный комплект"),
    ]:
        if any(w in n for w in words):
            return label
    return "Полученные материалы проекта"

def member_role(name, is_dir):
    if is_dir:
        return "каталог"
    p = Path(name)
    ext = p.suffix.lower()
    if ext in (".patch", ".diff"):
        return "патч"
    if "test" in name.lower():
        return "проверка или тестовые данные"
    return {
        ".md":"документ", ".txt":"текст или журнал", ".csv":"таблица",
        ".json":"структурированные данные", ".sql":"схема или запрос",
        ".sqlite":"база данных", ".py":"скрипт", ".sh":"скрипт",
        ".kt":"исходный код Kotlin", ".png":"изображение", ".jpg":"изображение",
        ".svg":"векторное изображение", ".pdf":"документ PDF", ".zip":"вложенный архив",
    }.get(ext, "файл")

def private_name(name):
    return re.search(r"(?<![a-z0-9])(?:token|credentials?|password|secret|api[-_]?key)(?![a-z0-9])", name, re.I) is not None

def reindex_archives():
    with (INDEX / "received-materials.csv").open(encoding="utf-8", newline="") as stream:
        receipts = list(csv.DictReader(stream))
    members = []
    seen = set()
    for row in receipts:
        h = row["sha256"]
        if row["container_status"] != "zip-directory-readable" or h in seen:
            continue
        seen.add(h)
        with zipfile.ZipFile(local_store() / row["local_object"]) as archive:
            for i, info in enumerate(archive.infolist()):
                name = "[скрыто]/" + str(i) if private_name(info.filename) else info.filename
                members.append((h, i, name, info.file_size, member_role(name, info.is_dir())))
    (INDEX / "archive-members.csv").write_text(csv_text(
        ["archive_sha256", "entry_number", "member_path", "uncompressed_bytes", "kind"], members), encoding="utf-8")

def ingest(root):
    store = local_store()
    store.mkdir(parents=True, exist_ok=True, mode=0o700)
    objects = store / "objects"
    objects.mkdir(exist_ok=True, mode=0o700)
    receipt_file = INDEX / "received-materials.csv"
    member_file = INDEX / "archive-members.csv"
    def existing(path):
        if not path.exists():
            return []
        with path.open(encoding="utf-8", newline="") as stream:
            return list(csv.reader(stream))[1:]
    receipts = existing(receipt_file)
    members = existing(member_file)
    prior = {(r[0], r[1]): r[2] for r in receipts}
    seen = {r[0] for r in members}
    for f in sorted(root.glob("*/*")):
        if not f.is_file() or f.suffix.lower() not in (".zip", ".md", ".jpg", ".jpeg", ".png"):
            continue
        if private_name(f.name):
            continue
        h = digest(f)
        key = (f.parent.name, f.name)
        if key in prior:
            if prior[key] != h:
                raise ValueError("Receipt changed: " + f.name)
            continue
        dest = objects / (h + f.suffix.lower())
        if dest.exists():
            if digest(dest) != h:
                raise ValueError("Local object differs: " + h)
        else:
            with f.open("rb") as src, dest.open("xb") as out:
                shutil.copyfileobj(src, out)
            dest.chmod(0o600)
            if digest(dest) != h:
                raise ValueError("Copy verification failed: " + h)
        status = "stored"
        if f.suffix.lower() == ".zip":
            if f.stat().st_size == 0:
                status = "empty"
            else:
                try:
                    with zipfile.ZipFile(dest) as z:
                        if h not in seen:
                            for i, info in enumerate(z.infolist()):
                                name = info.filename
                                if private_name(name):
                                    name = "[скрыто]/" + str(i)
                                members.append((h, i, name, info.file_size, member_role(name, info.is_dir())))
                            seen.add(h)
                    status = "zip-directory-readable"
                except zipfile.BadZipFile:
                    status = "invalid-zip"
        receipts.append((f.parent.name, f.name, h, f.stat().st_size, str(dest.relative_to(store)),
                         status, material_role(f.name)))
        prior[key] = h
    (INDEX / "received-materials.csv").write_text(csv_text(
        ["receipt_directory", "received_name", "sha256", "bytes", "local_object", "container_status", "subject_by_filename"], receipts), encoding="utf-8")
    (INDEX / "archive-members.csv").write_text(csv_text(
        ["archive_sha256", "entry_number", "member_path", "uncompressed_bytes", "kind"], members), encoding="utf-8")
    reindex_archives()
    print(f"Stored {len(receipts)} receipts; {len(seen)} readable unique ZIPs; {len(members)} entries")

def check_catalog():
    with (INDEX / "received-materials.csv").open(encoding="utf-8", newline="") as stream:
        receipts = list(csv.DictReader(stream))
    with (INDEX / "archive-members.csv").open(encoding="utf-8", newline="") as stream:
        members = list(csv.DictReader(stream))
    keys = [(r["receipt_directory"], r["received_name"]) for r in receipts]
    if len(keys) != len(set(keys)):
        raise ValueError("Duplicate receipt")
    archives = {r["sha256"] for r in receipts if r["container_status"] == "zip-directory-readable"}
    entries = [(r["archive_sha256"], r["entry_number"]) for r in members]
    if len(entries) != len(set(entries)) or any(h not in archives for h, _ in entries):
        raise ValueError("Duplicate or orphan archive member")
    for r in receipts:
        h = r["sha256"]
        if len(h) != 64 or any(c not in "0123456789abcdef" for c in h):
            raise ValueError("Invalid SHA-256")
    print(f"Catalog links valid: {len(receipts)} receipts, {len(members)} archive entries")

def verify_local():
    with (INDEX / "received-materials.csv").open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream))
    for row in rows:
        p = local_store() / row["local_object"]
        if not p.is_file() or digest(p) != row["sha256"] or p.stat().st_size != int(row["bytes"]):
            raise ValueError("Missing or changed local object: " + row["sha256"])
    print(f"Verified {len(rows)} local receipts")

def main():
    parser = argparse.ArgumentParser()
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--refresh", action="store_true", help="Refresh the tracked source path index")
    action.add_argument("--check", action="store_true", help="Check the source path index")
    action.add_argument("--ingest", type=Path, help="Import new receipt directories into local storage")
    action.add_argument("--verify-local", action="store_true", help="Verify locally retained objects")
    action.add_argument("--release-check", metavar="VERSION", help="Check release handoff and source indexes")
    args = parser.parse_args()
    INDEX.mkdir(parents=True, exist_ok=True)
    if args.ingest:
        ingest(args.ingest)
        (INDEX / "source-files.csv").write_text(source_index(), encoding="utf-8")
    elif args.verify_local:
        verify_local()
    elif args.refresh:
        (INDEX / "source-files.csv").write_text(source_index(), encoding="utf-8")
    elif args.check or args.release_check:
        if (INDEX / "source-files.csv").read_text(encoding="utf-8") != source_index():
            sys.exit("Source index is stale. Run python3 -B scripts/project-memory.py --refresh")
        print("Project source index matches the working tree")
        check_catalog()
        if args.release_check:
            for name in ("CURRENT-RU.md", "RELEASES-RU.md"):
                if args.release_check not in (INDEX / name).read_text(encoding="utf-8"):
                    sys.exit(f"Release {args.release_check} is missing from {name}")
            print(f"Release handoff recorded for {args.release_check}")

if __name__ == "__main__":
    main()
