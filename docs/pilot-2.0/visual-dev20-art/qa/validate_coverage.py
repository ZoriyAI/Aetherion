#!/usr/bin/env python3
"""Read-only AAA coverage audit. Python 3 + Pillow. Emits JSON; never executes pack code.
Usage: python3 validate_coverage.py INPUT_DIR BASELINE_ALL_UI_STATES_TSV
Exit 0: checked structural invariants pass; 1: declared completeness gaps; 2: usage/runtime error.
"""
import argparse, collections, csv, hashlib, itertools, json, re
from pathlib import Path
from PIL import Image

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('input_dir', type=Path)
    ap.add_argument('baseline', type=Path)
    args = ap.parse_args()
    root = args.input_dir
    rel = lambda p: p.relative_to(root).as_posix()
    screens = sorted(root.glob('*/screens/**/*.png'))
    pngs = sorted(root.glob('**/*.png'))
    dims = collections.Counter()
    bad_images = []
    for p in pngs:
        try:
            with Image.open(p) as im:
                im.load()
                if p in screens:
                    dims['%sx%s' % im.size] += 1
        except Exception as exc:
            bad_images.append({'path': rel(p), 'error': type(exc).__name__})
    base = [p for p in screens if p.parent.name != '25-responsive-accessibility-stress']
    stress = [p for p in screens if p not in base]
    pairs = {}
    for p in screens:
        if p.stem.endswith(('-ru', '-en')):
            pairs.setdefault(rel(p)[:-7], set()).add(p.stem[-2:])
    missing_pairs = [{'frame': k, 'missing': sorted({'ru','en'}-v)} for k,v in sorted(pairs.items()) if v != {'ru','en'}]
    small, outside, overlaps, inconsistent = [], [], [], []
    ncontrols = collections.Counter()
    zones = sorted(root.glob('*/hit-zones/*.json'))
    for p in zones:
        d = json.loads(p.read_text())
        for view in ('phone_390x844','pc_view'):
            v = d[view]
            w,h = (390,844) if view == 'phone_390x844' else v['resolution']
            controls = v['controls']
            ncontrols[view] += len(controls)
            for c in controls:
                x,y,X,Y = c['px']; width,height = X-x,Y-y
                item = {'file': rel(p), 'view': view, 'action': c['action_id'], 'px': c['px']}
                if width < 44 or height < 44:
                    small.append(item)
                if min(x,y) < 0 or X>w or Y>h or width<=0 or height<=0:
                    outside.append(item)
                norm = [x/w,y/h,X/w,Y/h]
                if c['width_px'] != width or c['height_px'] != height or any(abs(a-b)>0.00011 for a,b in zip(norm,c['norm'])) or c['min_tap_44pt_ok'] != (width>=44 and height>=44):
                    inconsistent.append(item)
            for a,b in itertools.combinations(controls,2):
                x,y,X,Y = a['px']; xx,yy,XX,YY = b['px']
                area = max(0,min(X,XX)-max(x,xx))*max(0,min(Y,YY)-max(y,yy))
                if area:
                    overlaps.append({'file': rel(p), 'view': view, 'actions': [a['action_id'],b['action_id']], 'area_px2':area})
    with args.baseline.open(newline='') as f:
        baseline = list(csv.DictReader(f,delimiter='\t'))
    with (root/'00/audit/all-ui-states-mapped.tsv').open(newline='') as f:
        mapped = list(csv.DictReader(f,delimiter='\t'))
    source = {r['id']:r for r in baseline}
    changed = [r['id'] for r in mapped if r['id'] not in source or any(r.get(k)!=v for k,v in source.get(r['id'],{}).items())]
    actual_ids = [r['id'] for r in mapped]
    missing_ids = sorted(set(source)-set(actual_ids))
    duplicate_ids = sorted(k for k,v in collections.Counter(actual_ids).items() if v>1)
    domains = collections.Counter(r['aaa_domain_slug'] for r in mapped)
    state_frame_columns = [k for k in mapped[0] if k.startswith('aaa_') and any(s in k for s in ('frame','state_id','transition','string','asset'))]
    digest_groups = collections.defaultdict(list)
    for p in screens:
        digest_groups[hashlib.sha256(p.read_bytes()).hexdigest()].append(rel(p))
    report = {
        'scope':'Static full PNG decode, dimensions, filename parity, mapped TSV, declared geometry only. No runtime, phone or human acceptance.',
        'png_count':len(pngs), 'png_decode_failures':bad_images,
        'screen_png_count':len(screens), 'base_screen_png_count':len(base), 'stress_screen_png_count':len(stress),
        'screen_dimensions':dict(sorted(dims.items())), 'missing_locale_counterparts':missing_pairs,
        'exact_duplicate_screen_groups':[v for v in digest_groups.values() if len(v)>1],
        'hit_zone_files':len(zones), 'controls':dict(ncontrols), 'below_44px':small,
        'outside':outside, 'overlap':overlaps, 'inconsistent_geometry_metadata':inconsistent,
        'baseline_rows':len(baseline), 'mapped_rows':len(mapped), 'changed_source_rows':changed,
        'missing_source_ids':missing_ids,'duplicate_source_ids':duplicate_ids,
        'mapped_domain_counts':dict(sorted(domains.items())),
        'state_frame_traceability_columns':state_frame_columns,
        'stress_hit_zone_files':len(list(root.glob('*/hit-zones/*stress*.json'))),
        'result':'HOLD: state-specific illustration traceability, stress locale parity and declared touch target policy incomplete'
    }
    print(json.dumps(report,ensure_ascii=False,indent=2))
    return int(bool(bad_images or missing_pairs or small or outside or overlaps or inconsistent or changed or missing_ids or duplicate_ids or not state_frame_columns))

if __name__ == '__main__':
    raise SystemExit(main())
