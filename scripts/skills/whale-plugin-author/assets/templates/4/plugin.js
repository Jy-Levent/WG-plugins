'use strict';
exports.providers={'tool.run@1':async(input,{settings={}}={})=>{if(settings.prefix!==undefined&&typeof settings.prefix!=='string')throw new Error('prefix must be a string');return {text:(settings.prefix??'')+String(input.text??'')};}};
