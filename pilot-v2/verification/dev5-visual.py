"""Keep the author's exact r2. Cross-check the detached corrected manifest, never trust stale r1 image hashes."""
import hashlib,json,pathlib,sys
root=pathlib.Path(__file__).resolve().parents[1]/'docs/references'
d=root/'dev5-r2'
def digest(f):return hashlib.sha256(f.read_bytes()).hexdigest()
sums=d/'SHA256SUMS.txt'
assert digest(sums)=='0c89bdbf6447470e7ed9b9b9c8a7cc77ce57235782fff99897eb8ff7fbb4a518'
rows=sums.read_text().splitlines()
assert len(rows)==23
for row in rows:
 h,n=row.split(maxsplit=1)
 assert digest(d/n)==h
manifest=json.loads((d/'manifest.json').read_text())
stale=[]
for row in manifest['files']:
 f=d/row['path']
 if row['sha256']!=digest(f):
  stale.append(f.name)
  row.update(bytes=f.stat().st_size,sha256=digest(f))
assert sorted(stale)==sorted(k+'-'+lang+'.jpg' for lang in ('RU','EN') for k in ('09-mobile-lobby-seats','10-mobile-reaction-decision'))
corrected=root/'dev5-r2.manifest.corrected.json'
if '--write' in sys.argv:corrected.write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
assert json.loads(corrected.read_text())==manifest
assert all((d/r['path']).stat().st_size==r['bytes'] for r in manifest['files'])
print('r2: 23 checksums, corrected manifest',len(manifest['files']),'entries. Four stale source entries preserved.')
