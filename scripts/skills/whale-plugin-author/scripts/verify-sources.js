'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),source=require('../source.json');
const normalized=(file)=>Buffer.from(fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n'),'utf8');
for(const [file,digest] of Object.entries(source.contentHashes)){const actual=crypto.createHash('sha256').update(normalized(file)).digest('hex');if(actual!==digest)throw new Error('Integrity drift: '+file);}
const a=require('./lib/protocol.json').registry,b=require('./lib/pluginProtocolRegistry.json'),c=require('../protocol.json').registry;
const assert=require('node:assert/strict');assert.deepEqual(a,b);assert.deepEqual(a,c);console.log('source integrity and registry equality passed');
if(process.argv[2]){
 const market=path.resolve(process.argv[2]);
 assert.deepEqual(require(path.join(market,'protocol.json')).registry,b,'market protocol drift; explicitly refresh skill');
 assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(market,'validate.py'),'utf8').replace(/\r\n/g,'\n')).digest('hex'),source.marketUpstream.find(x=>x.file==='validate.py').sha256,'market validator drift; refresh skill');
 const bundledMarketValidator=fs.readFileSync(path.join(root,'scripts/lib/market-validate.py'),'utf8').replace(/\r\n/g,'\n');
 const owningMarketValidator=fs.readFileSync(path.join(market,'validate.py'),'utf8').replace(/\r\n/g,'\n');
 assert.equal(crypto.createHash('sha256').update(bundledMarketValidator).digest('hex'),crypto.createHash('sha256').update(owningMarketValidator).digest('hex'),'bundled market validator drift; explicitly refresh skill');
 assert.deepEqual(require('./lib/market-categories.json'),require(path.join(market,'scripts/market-categories.json')),'market category drift; explicitly refresh skill');
 console.log('owning market protocol/validator match');
}
