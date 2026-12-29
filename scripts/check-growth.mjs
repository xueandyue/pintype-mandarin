import assert from "node:assert/strict";
import { createServer } from "vite";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
try {
  const load=name=>server.ssrLoadModule("/src/"+name+".ts");
  const {growth,rank}=await load("growth");
  const {launch,steer,currentWord,fly,land,timeLimit,fork}=await load("endless");
  const {emptySnapshot,saveFlight,loadSnapshot,saveAttempt}=await load("storage");
  const {localDay,afterDays}=await load("reviewSchedule");
  const store=new Map();
  globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  const snap=emptySnapshot();
  assert.equal(growth(snap).xp,0);
  for(let n=0;n<150;n++){
    const xp=10*n*(n+9);
    assert.equal(rank(xp).level,n+1);
    assert.equal(rank(xp).earned,0);
    assert.equal(rank(xp+rank(xp).need-1).level,n+1);
  }
  const a={item_text:"深圳",expected:"shen1 zhen4",typed:"shen1 zhen4",correct:true,tags:[],elapsed_ms:1000};
  for(const mode of ["words","plain:words","retry:words","retry:survival"]){
    await saveAttempt({...a,mode});
  }
  assert.equal(growth(await loadSnapshot()).tasks[1].value,1);
  const capped = await loadSnapshot();
  capped.attempts = Array(500).fill({...capped.recent[0],mode:'flow'});
  assert.equal(growth(capped).usedWords,true);
  assert.equal(growth(capped,afterDays(localDay(),1)).usedWords,false);
  let f=launch([],0);
  await saveFlight(f);
  const hit=()=>fly(f,currentWord(f).pinyin.replaceAll(" ",""),500);
  const move=async result=>{
    f=result.next;
    await saveAttempt(result.attempt);
    await saveAttempt(result.attempt);
    assert.deepEqual(JSON.parse(JSON.stringify((await loadSnapshot()).flights[0])),JSON.parse(JSON.stringify(f.active?f:f.result)));
  };
  for(let i=0;i<6;i++) await move(hit());
  assert.equal(f.score,750);
  assert.ok(f.shield && fork(f));
  const before=await loadSnapshot();
  const g=growth(before);
  assert.equal(before.total_count,8);
  assert.equal(g.baseXP,40);
  assert.equal(g.taskXP,60);
  assert.equal(g.badgeXP,30);
  assert.equal(g.done,3);
  assert.equal(g.level,2);
  const tomorrow=growth(before,afterDays(localDay(),1));
  assert.equal(tomorrow.done,0);
  assert.equal(tomorrow.xp,g.xp);
  assert.equal(tomorrow.dailyXP,0);
  assert.equal(growth(await loadSnapshot()).xp,g.xp);
  const calm=steer(f,"calm",[]);
  f=steer(f,"storm",[]);
  await saveFlight(f);
  assert.equal(timeLimit({...f,deck:calm.deck}),timeLimit(calm)-4000);
  await move(hit());
  assert.equal(f.score,1070);
  await move(fly(f,"xxx",500));
  assert.equal(f.lives,3);
  assert.equal(f.shield,false);
  assert.ok((await loadSnapshot()).mistakes.length>0);
  for(let i=0;i<3;i++){
    f={...f,feedback:undefined,rev:f.rev+1};
    await saveFlight(f);
    const answer=fly(f,currentWord(f).pinyin,timeLimit(f));
    assert.ok(answer.attempt.tags.includes("未及时作答"));
    await move(answer);
  }
  assert.ok(!f.active && !f.result.landed);
  assert.equal((await loadSnapshot()).flights.length,1);
  console.log("经验与等级、跨日、重试去重、护盾、风暴、超时、结算和错音记录通过");
  f=launch([],2);
  for(let i=0;i<600;i++){
    if(fork(f)) {
      const past=new Set([...f.recent,...f.deck.map(w=>w.text)].slice(-36));
      f=steer(f,i%12?"calm":"storm",[]);
      assert.ok(f.deck.every(w=>!past.has(w.text)));
    }
    assert.equal(new Set(f.deck.map(w=>w.text)).size,6);
    assert.ok(timeLimit(f)>=5000);
    f=hit().next;
    assert.ok(f.active);
  }
  assert.equal(f.leg,100);
  assert.equal(land(f).result.turns,600);
  const daily_counts=Array.from({length:130},(_,i)=>({day:afterDays(localDay(),-i-8),count:5,correct_count:5,kinds:2,game_right:5}));
  const long=growth({...snap,daily_counts,correct_count:650,flights:[f]});
  assert.equal(long.best,130);
  assert.equal(long.taskXP,130*60);
  assert.ok(long.badges.slice(-3).every(b=>b.done));
  console.log("100 段无尽航程、历史最长连续天数和 130 天奖励保留通过");
} finally {await server.close();}

const db=new DatabaseSync(":memory:");
const path="src-tauri/migrations/";
const migrations=fs.readdirSync(path).filter(s=>s.endsWith(".sql")).sort();
for(const file of migrations) db.exec(fs.readFileSync(path+file,"utf8"));
db.exec(fs.readFileSync(path+"009_endless.sql","utf8"));
const add=db.prepare("INSERT INTO attempts(item_text,expected,typed,correct,mode,elapsed_ms,tags_json,created_at) VALUES('早','zao3','zao3',?,?,0,'[]',?)");
for(const mode of ["words","plain:words","retry:words","endless","sprint","rain","boss","survival"]) add.run(1,mode,"2026-03-31T23:59:00+08:00");
add.run(0,"review","2026-03-31T23:59:58+08:00");
add.run(1,"review","2026-04-01T00:00:03+08:00");
const query=fs.readFileSync("src-tauri/src/db.rs","utf8").split('let mut daily_stmt = conn.prepare("')[1].split('"')[0];
assert.deepEqual(db.prepare(query).all().map(r=>Object.values(r)),[["2026-04-01",1,1,0,1],["2026-03-31",8,7,5,6]]);
db.close();
console.log("SQLite 升级、五种游戏及每日任务汇总通过");
