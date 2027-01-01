// A finale may contain several long scenes. Never truncate a speaker's last scene.
export function narrationParts(text) {
  const parts=[];
  let rest=text.trim();
  while (rest.length>1800) {
    const head=rest.slice(0,1800);
    let cut=Math.max(...['. ','! ','? ','\n'].map(s=>head.lastIndexOf(s)))+1;
    if (cut<900) cut=head.lastIndexOf(' ');
    if (cut<900) cut=/[\uD800-\uDBFF]$/.test(head)?1799:1800;
    parts.push(rest.slice(0,cut).trimEnd());
    rest=rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

const graphemes=new Intl.Segmenter('ru',{granularity:'grapheme'});
const spoken=/[\p{L}\p{N}]/u;

function graphemeCut(text,limit) {
  let end=0;
  for(const row of graphemes.segment(text)) {
    const next=row.index+row.segment.length;
    if(next>limit)return end || next;
    end=next;
  }
  return end;
}

function phraseCut(rest,limit,hasWords) {
  const edge=graphemeCut(rest,limit),head=rest.slice(0,edge);
  for(const pattern of [/[.!?…;:,][»”"']?(?:\s|$)|\n/gu,/\s+/gu]) {
    const boundaries=[...head.matchAll(pattern)];
    for(const row of boundaries.reverse()) {
      const cut=graphemeCut(rest,row.index+row[0].length);
      if(!hasWords || spoken.test(rest.slice(0,cut)))return cut;
    }
  }
  // Only an overlong token needs a hard boundary. Keep its combining marks intact.
  if(!hasWords || spoken.test(head))return edge;
  const word=/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/u.exec(rest);
  return graphemeCut(rest,word.index+word[0].length);
}

function phraseParts(text,limit) {
  const parts=[];
  const hasWords=spoken.test(text);
  let rest=text;
  while (rest.length>limit) {
    let cut=phraseCut(rest,limit,hasWords);
    // A punctuation-only tail belongs to the spoken phrase preceding it.
    if(hasWords && !spoken.test(rest.slice(cut)))cut=rest.length;
    // Retain separators verbatim: concatenating parts recovers the full public line.
    parts.push(rest.slice(0,cut));rest=rest.slice(cut);
  }
  if (rest) parts.push(rest);
  return parts;
}

export function premiumNarrationParts(text) {
  const source=text.trim();
  let limit=100,parts=phraseParts(source,limit);
  // X-Voice-Part is 0..99. A very long finale needs larger chunks, never truncation.
  while (parts.length>100) {
    limit=Math.max(limit+1,Math.ceil(source.length/100),Math.ceil(limit*parts.length/100));
    parts=phraseParts(source,limit);
  }
  return parts;
}
