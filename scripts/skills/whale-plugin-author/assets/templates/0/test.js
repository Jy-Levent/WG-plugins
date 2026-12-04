const assert=require('node:assert/strict');const t=require('./theme.json');assert.equal(t.schema,1);assert.equal(t.id,require('./plugin.json').id);console.log('theme identity passed');
