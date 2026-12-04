"use strict";
const u=n=>{const a=[];do{let b=n&127;n>>>=7;if(n)b|=128;a.push(b);}while(n);return a;};
const i=n=>{const a=[];let more=true;while(more){let b=n&127;n>>=7;more=!((n===0&&!(b&64))||(n===-1&&(b&64)));if(more)b|=128;a.push(b);}return a;};
const str=s=>{const b=Buffer.from(s);return [...u(b.length),...b];};
const section=(n,b)=>[n,...u(b.length),...b];
const vec=items=>[...u(items.length),...items.flat()];
// Function indices: 0=input_size, 1=input_byte, 2=output_byte (level >=2).
function compile(level,body,locals=0){
 const type=(params,result)=>[0x60,...vec(params.map(()=>[0x7f])),...vec(result?[ [0x7f] ]:[])];
 const types=[type([],true),type([1],true),type([1],false)];
 const names=['input_size','input_byte',...(level>=2?['output_byte']:[])];
 const imports=names.map((n,j)=>[...str('whale_plugin'),...str(n),0,...u(j)]);
 const code=[...(locals?[1,...u(locals),0x7f]:[0]),...body,0x0b];
 return Buffer.from([0,97,115,109,1,0,0,0,...section(1,vec(types)),...section(2,vec(imports)),...section(3,[1,0]),...section(7,[1,...str('run'),0,...u(names.length)]),...section(10,[1,...u(code.length),...code])]);
}
module.exports={compile,u,i};
