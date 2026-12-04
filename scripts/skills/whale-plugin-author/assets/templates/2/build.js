'use strict';
const fs=require('node:fs');const path=require('node:path');const {compile,i}=require('./wasm-builder');
// local 0 = byte offset; loop echoes each raw UTF-8 byte.
const body=[0x02,0x40,0x03,0x40,0x20,0,0x10,0,0x4f,0x0d,1,
 0x20,0,0x10,1,0x10,2,0x20,0,0x41,1,0x6a,0x21,0,0x0c,0,0x0b,0x0b,0x41,0];
const bytes=compile(2,body,1);
fs.writeFileSync(path.join(__dirname,'plugin.wasm'),bytes);
