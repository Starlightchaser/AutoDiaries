import assert from 'node:assert/strict';
import {monday,dateKey,parseDate,isoWeek,hasContent,cleanWeek,lunar} from './public/model.js';

assert.equal(dateKey(monday(parseDate('2027-01-01'))),'2026-12-28');
assert.deepEqual(isoWeek(parseDate('2027-01-01')),{year:2026,week:53});
assert.deepEqual(isoWeek(parseDate('2027-01-04')),{year:2027,week:1});
assert.equal(hasContent({pages:[{items:[{type:'text',text:'  '}]}]}),false);
assert.equal(cleanWeek({pages:[{items:[]},{items:[{type:'image',assetId:'builtin-1'}]}]}).pages.length,1);
assert.equal(lunar(parseDate('2026-10-30')),'九月廿一');
console.log('6 date/content model checks passed.');
