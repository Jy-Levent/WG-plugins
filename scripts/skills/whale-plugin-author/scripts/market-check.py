"""Static checks using the pinned market validator; never runs plugin code."""
import importlib.util, json, pathlib, sys
sys.dont_write_bytecode = True
p = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('market_validate', p/'lib/market-validate.py')
v = importlib.util.module_from_spec(spec); spec.loader.exec_module(v)
directory = pathlib.Path(sys.argv[1]).resolve()
raw = (directory/'plugin.json').read_bytes()
r = json.loads((p/'lib/protocol.json').read_text(encoding='utf-8'))['registry']
m = v.strict_loads(raw, 'plugin.json')
v.check(len(raw) <= r['limits']['maxManifestBytes'], 'manifest too large')
v.check_v5_manifest(m, r, str(directory))
entry = (directory/m['entry']).read_bytes()
v.check(len(entry) <= r['levels'][str(m['level'])]['maxEntryBytes'], 'entry too large')
if m['level'] == 0: v.check_theme(entry, m['id'], 'theme.json')
if m['level'] in (1,2,3): v.check_wasm(entry, m['level'], 'plugin.wasm', bool(m.get('compat')))
v._display(directory.parent.parent, directory, m)
print(json.dumps({'ok':True,'scope':'local manifest/entry; not official CI or approval','executed':False}))
