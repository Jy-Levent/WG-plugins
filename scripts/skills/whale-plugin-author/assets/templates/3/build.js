'use strict';
const fs=require('node:fs');const path=require('node:path');const {compile,i}=require('./wasm-builder');
// Minimal gate output. Extend this source with parsed envelope/setting logic for actual requirements.
const response={action:'pass'};
const body=[...Buffer.from(JSON.stringify(response))].flatMap(b=>[0x41,...i(b),0x10,2]);
body.push(0x41,0);
const bytes=compile(3,body);
fs.writeFileSync(path.join(__dirname,'plugin.wasm'),bytes);
