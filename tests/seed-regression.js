const assert = require("node:assert/strict");
const { additions, reconcile } = require("../src/seed-history");
const point = {playerId:"one",matchId:"m",date:1700000000000,elo:1525,elo_delta:25,i10:1};
const detail = {profile:{id:"one"},matches:[{date:1700000000,matchId:"m",result:"W"}]};
assert.deepEqual(additions(detail,[point]),[{matchId:"m",date:point.date,elo:1525,elo_delta:25}]);
for (const wrong of [{playerId:"other"},{matchId:"n"},{date:1700000001000},{elo:null,i20:1200},{i10:0}]) {
    assert.deepEqual(additions(detail,[{...point,...wrong}]),[]);
}
assert.deepEqual(additions(detail,[point,{...point,elo:1450}]),[]);
assert.equal(additions(detail,[{...point,elo_delta:-25}])[0].elo_delta,undefined);
const source = {one:[point]}, cache = {};
assert.equal(reconcile(source,cache,[detail]),1);
assert.equal(reconcile(source,cache,[detail]),0);
assert.equal(reconcile(source,{one:[{...point,elo:1500}]},[detail]),0);
console.log("ELO reconciliation tests passed.");
