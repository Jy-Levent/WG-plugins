'use strict';
const fs=require('node:fs');const path=require('node:path');const {compile,i}=require('./wasm-builder');
const body=[0x10,0]; // call input_size; return its UTF-8 byte count
const bytes=compile(1,body);
fs.writeFileSync(path.join(__dirname,'plugin.wasm'),bytes);
