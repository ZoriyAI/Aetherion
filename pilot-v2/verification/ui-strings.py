"""Build the bilingual operator and Unreal strings from the same reviewed rows."""
import csv
import io
import json
from pathlib import Path
import sys
from string import Formatter

root = Path(__file__).resolve().parents[1]
directory = root / "localization/table"
rows = list(csv.DictReader((directory/"review.csv").read_text(encoding="utf-8-sig").splitlines()))
keys = [row["Key"] for row in rows]
required = {'UI.Table.RollSkillCheck','UI.Table.FreeSpeechWarn','UI.Table.ReactionCastSpell',
            'UI.Table.ReactionDecline','UI.Entry.Book','UI.Entry.Items','UI.Entry.Table'}
if len(keys) != len(set(keys)) or not required.issubset(keys):
    raise ValueError("Missing or duplicate keys")
outputs = {}
dictionary = {}
for culture, field, plural in [
    ("ru-RU", "RussianTranslation", "nplurals=3; plural=(n%10==1 && n%100!=11 ? 0 : n%10>=2 && n%10<=4 && (n%100<12 || n%100>14) ? 1 : 2);"),
    ("en-US", "SourceString", "nplurals=2; plural=(n != 1);"),
]:
    locale = culture[:2].upper()
    dictionary[locale] = {}
    po = ['msgid ""', 'msgstr ""']
    for header in ["Project-Id-Version: Aetherion Pilot 2.0","Language: "+culture,"Content-Type: text/plain; charset=UTF-8","Plural-Forms: "+plural]:
        po.append(json.dumps(header+"\n"))
    for row in rows:
        key,value = row["Key"], row[field]
        arguments = lambda pattern: sorted(name for _, name, _, _ in Formatter().parse(pattern) if name is not None)
        if not value.strip() or arguments(value) != arguments(row["SourceString"]):
            raise ValueError(key)
        if key == 'UI.Table.RollSkillCheck' and arguments(value) != ['signedModifier', 'skill']:
            raise ValueError('Hardcoded roll modifier')
        dictionary[locale][key] = value
        po.append("")
        for flag,text in [('msgctxt',key),('msgid',row['SourceString']),('msgstr',value)]:
            po.append(flag+' '+json.dumps(text,ensure_ascii=False))
    outputs[directory/culture/'aetherion.po'] = '\n'.join(po)+'\n'
csv_out = io.StringIO()
writer = csv.writer(csv_out,lineterminator='\n')
writer.writerow(['Key','SourceString','Context'])
for row in rows:
    writer.writerow([row['Key'],row['SourceString'],row['Context']])
outputs[directory/'aetherion_ui_strings.csv']=csv_out.getvalue()
outputs[root.parent/'ops/pilot-2.0/lan/messages.json']=json.dumps(dictionary,indent=2,ensure_ascii=False)+'\n'
if sys.argv[1:] not in ([],['--generate']):
    raise ValueError('Unknown command')
for path,content in outputs.items():
    if sys.argv[1:]:
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_text(content)
    if path.read_bytes()!=content.encode():
        raise ValueError(f"Localization drift in {path.name}")
print(len(keys),"keys per locale, RU/EN placeholders, UE CSV, PO and LAN dictionaries synchronized")
