"""Give every stylesheet and script a new ?v= number so browsers fetch the update at once.
Run from the site folder after any change:  python3 tools/bump-version.py"""
import json, os, re, time
v = str(int(time.time()))
html = open('index.html').read()
html = re.sub(r'\?v=\d+', f'?v={v}', html)
mods = sorted(os.path.join(r, f).replace(os.sep, '/') for r, _, fs in os.walk('js') for f in fs if f.endswith('.js'))
imports = {
    "three": "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js",
    "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/",
}
imports.update({f'./{m}': f'./{m}?v={v}' for m in mods})
block = '<script type="importmap">\n' + json.dumps({"imports": imports}, indent=2) + '\n  </script>'
html = re.sub(r'<script type="importmap">.*?</script>', lambda _: block, html, flags=re.S)
open('index.html', 'w').write(html)
print('version', v, '·', len(mods), 'modules')
