"""Optional local concordance. Requires pdftotext and the exact CC-BY 4.0 SRD 5.2 PDF."""
import argparse,hashlib,json,re,subprocess
from pathlib import Path
parser=argparse.ArgumentParser()
parser.add_argument('pdf',type=Path)
parser.add_argument('spells',type=Path)
args=parser.parse_args()
pdf=args.pdf
if hashlib.sha256(pdf.read_bytes()).hexdigest()!='cf18e1f88a360646940b6fada63fd1bd04c1c02581ca668a9115c2f4577bf8aa':
 raise SystemExit("Unknown SRD edition or PDF layout")
spells=json.loads(args.spells.read_text(encoding="utf-8"))
pages=subprocess.check_output(['pdftotext','-raw',str(pdf),'-']).decode().split('\f')
norm_name=lambda text:re.sub('[^a-z0-9]','',text.lower())
by_name={norm_name(row['nameEn']):row for row in spells}
found={}
all_lines=[]
for pn,page in enumerate(pages,1):
 all_lines.extend((pn,line) for line in page.splitlines())
for page_number,page in enumerate(pages,1):
 lines=page.splitlines()
 for index,line in enumerate(lines):
  if not line.startswith('Casting Time: '):continue
  for name_index in reversed(range(max(0,index-5),index)):
   key=norm_name(lines[name_index])
   if key not in by_name or not ('Level ' in ''.join(lines[name_index+1:index]) or 'Cantrip' in ''.join(lines[name_index+1:index])):continue
   # Capture only statblock labels, never infer them from prose.
   flat_index=sum(len(prior.splitlines()) for prior in pages[:page_number-1])+index
   next_lines=[line for pn,line in all_lines[flat_index:flat_index+65]]
   # Stop at the next spell statblock, not at a PDF page boundary.
   for cutoff,next_line in enumerate(next_lines[1:],1):
    if next_line.startswith('Casting Time: '):
     next_lines=next_lines[:cutoff];break
   cast=line.split(': ',1)[1]
   if 'Overgrowth' in cast:cast+=' '+next_lines[1]
   values={'castingTime':cast.split(',')[0].replace(' or Ritual',''),'ritual':' or Ritual' in cast}
   for label in ['Range','Duration']:
    for field_index,field_line in enumerate(next_lines):
     if field_line.startswith(label+': '):
      value=field_line[len(label)+2:].strip()
      # Range/Duration values fit one metadata line in this PDF.
      # Component(s) text and page footers are never part of the value.
      values[label.lower()]=value
      break
   found[key]={'page':page_number,**values}
   break
# Whitespace, punctuation, capitalization and duration spelling are not changes.
def normalize(text):
 text=text.lower().replace('’',"'").replace('−','-')
 text=re.sub(r'concentration\s*,?\s*(?:up\s+to\s+)?','',text)
 text=re.sub(r'up\s+to\s+','',text)
 return re.sub('[^a-z0-9]','',text)
result={'checked':len(found),'expected':len(spells),'unmatched':[r['slug'] for k,r in by_name.items() if k not in found],'missing_fields':[],'differences':[]}
for key,evidence in found.items():
 row=by_name[key]
 if evidence["ritual"]!=row["ritual"]:result['differences'].append({'slug':row['slug'],'field':'ritual','page':evidence['page']})
 for field in ['range','duration','castingTime']:
  if field not in evidence:result['missing_fields'].append({'slug':row['slug'],'field':field,'page':evidence['page']});continue
  if normalize(row[field])!=normalize(evidence[field]):result['differences'].append({'slug':row['slug'],'field':field,'page':evidence['page'],'canonical':row[field],'book':evidence[field]})
 # Concentration is represented separately in our normalized schema.
 book_concentration=evidence.get('duration','').lower().startswith('concentration')
 if book_concentration!=row['concentration']:result['differences'].append({'slug':row['slug'],'field':'concentration','page':evidence['page'],'canonical':row['concentration'],'book':book_concentration})
print(json.dumps(result,ensure_ascii=False,indent=2))
if len(spells)!=339 or len(found)!=339 or result["missing_fields"] or result["differences"]:raise SystemExit(1)
