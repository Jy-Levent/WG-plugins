const {spawnSync}=require('node:child_process');const path=require('node:path');
const r=spawnSync(process.env.CLANG||'clang',['--target=wasm32','-O2','-nostdlib','-Wl,--no-entry','-Wl,--export=run','-Wl,--strip-all',path.join(__dirname,'plugin.c'),'-o',path.join(__dirname,'plugin.wasm')],{stdio:'inherit'});
if(r.error||r.status!==0){console.error('Wasm build failed. Install clang + wasm-ld; do not upgrade plugin level.',r.error?.message||'');process.exit(1);}
