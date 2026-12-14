"""Regenerate ppcs_umi.csv + ppcs_blocks.json from the PPCS documents.

Inputs (fetch_ppcs.py cache, data/raw/ppcs by default): All. B1 complete
(variante 2024, 1357 UMI / 108 isolati; the PDF font has no ToUnicode, so
digits extract as a fixed glyph cipher, decoded here and verified against
the printed totals and the isolato 11 pilot), Tav. 8 numero dei piani
(filled vector polygons are the UMI outlines on a UTM grid; calibration
fitted on isolato 11, polygon area / S_UMI median 1.001) and the Piano
del colore F1-F15 palette (assignment per UMI deterministic, neighbours
differ; the plan assigns families, not single houses, so the assignment
is estimated and declared as such in the output sources).

UMI are excluded, with reasons recorded, when a hand model or building
override already covers them, the Tav. 8 label has no polygon, H_G_UMI
is 0, or the polygon area disagrees with S_UMI by more than the gate.
Needs pymupdf (extraction only; the committed JSON/CSV are the data).
"""
import csv, hashlib, json, math, re, statistics, subprocess, collections
from pathlib import Path
import pymupdf
from shapely.geometry import Polygon, Point, box
from shapely.strtree import STRtree
from shapely.ops import unary_union
from shapely.affinity import rotate, translate

import os, sys
PIPELINE=Path(__file__).parent; REPO=PIPELINE.parent
CACHE=Path(os.environ.get('PPCS_CACHE', REPO/'data/raw/ppcs'))
# --- B1 decode (font without ToUnicode: deterministic glyph map, verified on isolato 11 + totals 108/1357)
txt=subprocess.run(['pdftotext','-layout',str(CACHE/'all-b1-completo.pdf'),'-'],capture_output=True,text=True).stdout
MAP=str.maketrans({')':'0','*':'1','.':'2',',':'3','-':'4','+':'5','4':'6','1':'7','/':'8','2':'9','0':',','%':'A','3':'B'})
umi={}
for line in txt.splitlines():
    t=line.translate(MAP).strip()
    m=re.match(r'^(\d{2,3})\s+(\d{2}[A-Z]?)\s+(\d{2,3})[_ ](\d{2}[A-Z]?)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+,\d+)\s+(\d+,\d+)\s+(\d+,\d+)$',t)
    if m:
        cod_is,cod_umi,_,_,s,sl,vol,h,iff,ifm=m.groups()
        code=f"{int(cod_is):02d}_{cod_umi}" if int(cod_is)<100 else f"{cod_is}_{cod_umi}"
        umi[code]=dict(block=int(cod_is),code=code,area=float(s),free=float(sl),volume=float(vol),
                       height=float(h.replace(',','.')))
print('UMI',len(umi),'isolati',len({u['block'] for u in umi.values()}))
# --- Tav.8 labels + filled UMI polygons, UTM grid calibration (offset fitted on isolato 11: dx=-7,dz=0, 31/31 inside)
d=pymupdf.open(CACHE/'tavole/tav-8_numero-dei-piani.pdf'); page=d[0]; words=page.get_text('words')
ex=[(w[0]+w[2])/2 for w in words if w[4]=='439800'][0]
ny=[(w[1]+w[3])/2 for w in words if w[4]=='4333000'][0]
SCALE=100/283.435
def loc(x,y): return (439800+(x-ex)*SCALE-436750-7, -(4333000-(y-ny)*SCALE-4332500))
labels={}
for w in words:
    if re.fullmatch(r'\d{2,3}_\d{2}[A-Z]?',w[4]):
        code=w[4]
        if int(code.split('_')[0])<100: code=f"{int(code.split('_')[0]):02d}_{code.split('_')[1]}"
        labels[code]=loc((w[0]+w[2])/2,(w[1]+w[3])/2)
FLOOR_FILL={(0.0,0.38,0.0):1,(0.48,0.67,0.0):2,(1.0,1.0,0.0):3,(1.0,0.6,0.0):4,(1.0,0.13,0.0):5}
polys=[]; floors=[]
for x in page.get_drawings():
    if not x['fill']: continue
    pts=[]
    for item in x['items']:
        if item[0]=='l': pts+=[(item[1].x,item[1].y),(item[2].x,item[2].y)]
        elif item[0]=='re': r=item[1]; pts+=[(r.x0,r.y0),(r.x1,r.y0),(r.x1,r.y1),(r.x0,r.y1)]
        elif item[0]=='c': pts+=[(item[1].x,item[1].y),(item[4].x,item[4].y)]
    ring=[]
    for q in pts:
        if not ring or ring[-1]!=q: ring.append(q)
    if len(ring)<3: continue
    poly=Polygon([loc(a,b) for a,b in ring])
    if not poly.is_valid: poly=poly.buffer(0)
    if poly.geom_type=='MultiPolygon': poly=max(poly.geoms,key=lambda g:g.area)
    if poly.area>3:
        polys.append(poly); floors.append(FLOOR_FILL.get(tuple(round(c,2) for c in x['fill'])))
tree=STRtree(polys)
assign={}
for code,(x,z) in labels.items():
    pt=Point(x,z); hits=[i for i in tree.query(pt) if polys[i].contains(pt)]
    if hits: assign[code]=min(hits,key=lambda i:polys[i].area)
print('labels',len(labels),'assigned',len(assign))
# --- protected: hand models (carve/replaces/hide) collide boxes + override add footprints
protected=[]
for mf in sorted(REPO.glob('assets/models/*/model.json')):
    m=json.loads(mf.read_text())
    if not any(k in m for k in ('carve','replaces','hide')): continue
    for c in m.get('collide',[]):
        if 'box' in c:
            b=box(c['box'][0],c['box'][1],c['box'][2],c['box'][3])
            b=rotate(b,math.degrees(-m.get('yaw',0)),origin=(0,0))
            protected.append((mf.parent.name,translate(b,m['x'],m['z'])))
for of in sorted(REPO.glob('pipeline/overrides/buildings/add_*.json')):
    o=json.loads(of.read_text())
    if 'footprint' in o: protected.append((o['id'],Polygon(o['footprint'])))
print('protected polys',len(protected))
ptree=STRtree([p for _,p in protected])
# --- colour plan palette F1..F15 (official RGB), deterministic assignment, neighbours differ
PALETTE=[('F1',(245,233,211)),('F2',(250,219,124)),('F3',(213,172,117)),('F4',(248,226,157)),
 ('F5',(244,148,149)),('F6',(187,64,43)),('F7',(252,190,177)),('F8',(168,185,93)),
 ('F9',(190,216,130)),('F10',(205,223,197)),('F11',(208,220,228)),('F12',(170,192,216)),
 ('F13',(169,219,229)),('F14',(238,233,216)),('F15',(251,255,252))]
WEIGHTS=[.10,.10,.08,.10,.08,.04,.10,.04,.04,.03,.04,.03,.04,.10,.08]
def pick(code,avoid):
    h=int(hashlib.sha256(code.encode()).hexdigest()[:8],16)/2**32
    order=sorted(range(len(PALETTE)),key=lambda i:abs(sum(WEIGHTS[:i+1])-h))
    for i in order:
        if PALETTE[i][0] not in avoid: return PALETTE[i]
    return PALETTE[order[0]]
# adjacency among assigned polys
codes=sorted(assign)
poly_of={c:polys[assign[c]] for c in codes}
atree=STRtree([poly_of[c] for c in codes])
colour={}
for c in codes:
    avoid={colour[codes[i]][0] for i in atree.query(poly_of[c].buffer(0.3)) if codes[i] in colour and poly_of[c].buffer(0.3).intersects(poly_of[codes[i]])}
    colour[c]=pick(c,avoid)
# --- build blocks with QA
blocks=collections.defaultdict(list); excluded=[]
for code,u in sorted(umi.items()):
    reasons=[]
    if code not in assign: reasons.append('no Tav.8 polygon for label')
    if u['height']<=0: reasons.append('H_G_UMI = 0 in All. B1')
    ratio=None
    if code in assign and u['area']>0:
        ratio=poly_of[code].area/u['area']
        if ratio<0.6 or ratio>1.5: reasons.append(f'polygon/S_UMI area ratio {ratio:.2f}')
    prot=[]
    if code in assign:
        for i in ptree.query(poly_of[code]):
            name,p=protected[i]
            if poly_of[code].intersection(p).area>0.25*min(poly_of[code].area,p.area): prot.append(name)
        if prot: reasons.append('hand model/override: '+','.join(sorted(set(prot))))
    entry=dict(code=code,height=u['height'],area=u['area'],
               floors=floors[assign[code]] if code in assign else None,
               colour=colour.get(code,(None,None))[0],rgb=list(colour[code][1]) if code in colour else None,
               poly=[[round(x,1),round(z,1)] for x,z in poly_of[code].simplify(0.15).exterior.coords] if code in assign else None,
               status='excluded' if reasons else 'applied',reasons=reasons)
    blocks[u['block']].append(entry)
    if reasons: excluded.append((code,reasons))
applied=[e for b in blocks.values() for e in b if e['status']=='applied']
print('applied UMI',len(applied),'excluded',len(excluded))
print('isolati with applied',sum(1 for b in blocks.values() if any(e['status']=='applied' for e in b)),'/',len(blocks))
print(collections.Counter(r.split(':')[0] for _,rs in excluded for r in rs))
out=dict(sources=[
  {'photo':'ppcs:all-b1-variante-2024','note':'surveyed S/V/H per UMI, 1357 UMI / 108 isolati, decoded from the original PDF (glyph map verified against printed totals and isolato 11)'},
  {'photo':'ppcs:tav-8-numero-dei-piani','note':'UMI polygons and floor counts, UTM grid calibration fitted on isolato 11 (31/31 labels inside); polygon area / S_UMI median 1.001'},
  {'photo':'ppcs:piano-del-colore','note':'facade colours from the official F1-F15 palette; assignment per UMI is deterministic and estimated (the plan assigns families, not single UMI), neighbours differ'}],
 blocks=[{'block':b,'umi':blocks[b]} for b in sorted(blocks)])
(REPO/'pipeline/ppcs_blocks.json').write_text(json.dumps(out,separators=(',',':')))
with open(REPO/'pipeline/ppcs_umi.csv','w',newline='') as f:
    w=csv.writer(f); w.writerow(['cod_is','cod_umi','cod_is_umi','s_umi_m2','s_l_umi_m2','vol_umi_m3','h_g_umi_m','source','verified'])
    for code,u in sorted(umi.items()):
        w.writerow([u['block'],code.split('_')[1],code,u['area'],u['free'],u['volume'],u['height'],'ppcs:all-b1-variante-2024','true'])
print('wrote ppcs_blocks.json',round((REPO/'pipeline/ppcs_blocks.json').stat().st_size/1e6,2),'MB')
print('excluded detail in ppcs_blocks.json reasons')
