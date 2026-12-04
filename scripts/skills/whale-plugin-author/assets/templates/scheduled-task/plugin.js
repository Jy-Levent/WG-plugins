'use strict';
exports.providers={'task.tick@1':async(input,{host})=>{await host.call('status.read@1',{});return {};}};
