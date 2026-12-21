import json, os
H = os.path.dirname(os.path.abspath(__file__))
g = json.load(open(os.path.join(H, 'geo.json'))); p = json.load(open(os.path.join(H, 'palettes.json')))
keep = {k: g[k] for k in ('m', 'L', 'lr', 'r', 'S', 'spec', 'gold', 'crescent', 'rim', 'rim_w', 'star', 'small_g')}
keep['word'] = g['word']
s = open(os.path.join(H, 'page.html')).read()
s = s.replace('/*GEO*/null', json.dumps(keep, separators=(',', ':'))).replace('/*PAL*/null', json.dumps(p, separators=(',', ':')))
open(os.path.join(H, '..', 'index.html'), 'w').write(s)
print('index.html', len(s))
