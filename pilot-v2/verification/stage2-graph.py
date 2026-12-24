"""Compile reviewed links and templates without re-pinning existing campaigns."""
from pathlib import Path
import hashlib
import json
import sqlite3
import sys

root = Path(__file__).resolve().parents[1] / 'data'
source = root / 'stage2-rules.json'
base = root / 'catalog-v2.sqlite'
graph = root / 'stage2-graph.sqlite'
manifest = root / 'stage2-graph.json'

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def require(value, where):
    if not value:
        raise ValueError(where)

def rows(file):
    data = json.loads(file.read_text())
    require(digest(base) == data['catalog'], 'different base')
    with sqlite3.connect(base.as_uri()+'?mode=ro&immutable=1', uri=True) as db:
        ids = {i for i, in db.execute('SELECT entity_id FROM catalog_entities')}
        materials = {i for i, in db.execute("SELECT concept_id FROM concepts WHERE axis='material'")}
        spells = {i for i, in db.execute('SELECT entity_id FROM mech_spells')}
    parts = data['parts']
    links = [(src,kind,target,page) for src,kind,page,targets in data['relations'] for target in targets]
    areas = [(key,page,kind,json.dumps(args,separators=(',',':'))) for key,page,kind,*args in data['areas']]
    for key,part,material,page in parts:
        require(key in ids and part and (material is None or material in materials), key)
    for src,kind,target,page in links:
        require(src in ids and target in ids and src != target, (src,target))
        require((kind=='INCLUDES' and src.startswith('gear:') and target.startswith('gear:')) or
                (kind in {'FAMILIAR_FORM','POSSIBLE_FORM'} and src in spells and target.startswith('monster:')),kind)
    require(all(key in spells for key,*_ in areas), 'Unknown spell')
    return dict(entity_parts=parts,entity_relations=links,spell_areas=areas)

def verify(db, expected):
    require(db.execute('pragma integrity_check').fetchone()==('ok',), 'integrity')
    require(not db.execute('pragma foreign_key_check').fetchall(), 'fk')
    for table, values in expected.items():
        require(sorted(db.execute('select * from '+table))==sorted(map(tuple,values)), table)
    print({t:len(records) for t,records in expected.items()})

def build():
    require(not graph.exists() and not manifest.exists(), 'choose a fresh version')
    data = rows(source)
    with sqlite3.connect(":memory:") as db:
        db.executescript("""
        PRAGMA journal_mode=MEMORY;
        PRAGMA temp_store=MEMORY;
        PRAGMA foreign_keys=ON;
        CREATE TABLE entity_parts(entity_id TEXT,part_id TEXT,material_id TEXT,page INTEGER NOT NULL CHECK(page BETWEEN 1 AND 364),
          PRIMARY KEY(entity_id,part_id)) STRICT;
        CREATE TABLE entity_relations(source TEXT,kind TEXT,target TEXT,page INTEGER NOT NULL CHECK(page BETWEEN 1 AND 364),
          PRIMARY KEY(source,kind,target)) STRICT;
        CREATE TABLE spell_areas(entity_id TEXT PRIMARY KEY,page INTEGER NOT NULL CHECK(page BETWEEN 1 AND 364),
          kind TEXT NOT NULL,args TEXT NOT NULL CHECK(json_valid(args))) STRICT;
        """)
        for table, values in data.items():
            db.executemany('insert into '+table+' values(?,?,?,?)', values)
        verify(db,data)
        db.commit()
        with graph.open("xb") as out:
            out.write(db.serialize())
    manifest.write_text(json.dumps(dict(base=digest(base),graph=digest(graph),review=digest(source)),indent=2)+'\n')

if __name__=='__main__':
    if sys.argv[1:]==['--build']:
        build()
    else:
        require(not sys.argv[1:], 'unknown command')
        require(json.loads(manifest.read_text())==dict(base=digest(base),graph=digest(graph),review=digest(source)), 'pinned SHA mismatch')
        with sqlite3.connect(graph.as_uri()+'?mode=ro&immutable=1',uri=True) as db:
            verify(db,rows(source))
