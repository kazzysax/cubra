import json, os, glob
H = os.path.dirname(os.path.abspath(__file__)); B = os.path.join(H, '..')
g = json.load(open(os.path.join(H, 'geo.json')))
keep = {k: g[k] for k in ('c', 'R', 'S', 'spec', 'gold', 'ring', 'star', 'small_g', 'word')}
files = []
for grp, pat in [('Logo', 'logo/cubra-*.svg'), ('Logo', 'logo/cubra-*.png'), ('Field', 'field/*.png'), ('Motion', 'motion/*.mp4'),
                 ('Photo', 'photo/*.jpg'), ('Socials', 'socials/*.png')]:
    for p in sorted(glob.glob(os.path.join(B, pat))):
        files.append([grp, os.path.relpath(p, B), os.path.getsize(p)])
s = open(os.path.join(H, 'kit.html')).read()
s = s.replace('/*GEO*/null', json.dumps(keep, separators=(',', ':'))).replace('/*FILES*/null', json.dumps(files, separators=(',', ':')))
open(os.path.join(B, 'index.html'), 'w').write(s)
json.dump([f[1] for f in files], open(os.path.join(H, 'kit-files.json'), 'w'))
print('index.html', len(s), 'files', len(files))
