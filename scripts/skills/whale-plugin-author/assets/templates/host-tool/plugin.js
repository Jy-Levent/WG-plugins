'use strict';
exports.providers={'tool.run@1':async(input,{host})=>host.call('status.read@1',{})};
