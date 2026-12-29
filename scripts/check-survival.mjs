import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({configFile:false, server:{middlewareMode:true,hmr:false,watch:null}, optimizeDeps:{noDiscovery:true}});
try {
  const load = name => server.ssrLoadModule(`/src/${name}.ts`);
  const {depart,answer,advanceTrip,arrive,resupply,target,atStation,total} = await load('survival');
  const {checkpoint,saveAttempt,loadTrips,loadSnapshot} = await load('storage');
  const memory = new Map();
  globalThis.window = {};
  globalThis.localStorage = {getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)};
  const first = depart('daily',false,[]);
  await checkpoint(first);
  await checkpoint(first);
  await assert.rejects(checkpoint(depart('daily',false,[])));
  const a = answer(first,target(first).pinyin,1000);
  const b = answer(first,target(first).pinyin,1000);
  assert.notEqual(a.attempt.event_id,b.attempt.event_id);
  await saveAttempt(a.attempt);
  await saveAttempt(a.attempt);
  await assert.rejects(saveAttempt(b.attempt));
  await assert.rejects(checkpoint(first));
  assert.equal((await loadSnapshot()).total_count,1);
  const pause = {...advanceTrip(a.next),draft:'ni'};
  await checkpoint(pause);
  await checkpoint(pause);
  await assert.rejects(checkpoint({...pause,draft:'ma'}));
  const end = arrive(pause,true);
  await checkpoint(end);
  await checkpoint(end);
  await assert.rejects(checkpoint(advanceTrip(end)));
  await assert.rejects(checkpoint(pause));
  await assert.rejects(checkpoint({...advanceTrip(pause),rev:end.rev+1}));
  assert.equal((await loadTrips()).length,1);
  const legacy = depart('daily',true,[]);
  delete legacy.rev;
  const key = 'pintype.snapshot.v1';
  const state = JSON.parse(memory.get(key));
  state.trips.push(legacy);
  memory.set(key,JSON.stringify(state));
  let trip = (await loadTrips()).find(t=>t.active);
  for(let turn=0;turn<total;turn++) {
    if(atStation(trip)) {
      trip=resupply(trip,'double');
      await checkpoint(trip);
    }
    const move=answer(trip,target(trip).pinyin,500);
    assert.equal(move.next.rev,(trip.rev??0)+1);
    await saveAttempt(move.attempt);
    trip=move.next;
  }
  assert.equal(trip.active,false);
  assert.equal(trip.summary.won,true);
  assert.equal((await loadSnapshot()).total_count,total+1);
  assert.equal((await loadTrips()).length,2);
  console.log('生存存档版本、旧档续玩、重复保存、并发答题冲突及终局保护通过');
} finally { await server.close(); }
