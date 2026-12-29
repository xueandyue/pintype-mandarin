import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({configFile:false, server:{middlewareMode:true,hmr:false,watch:null}, optimizeDeps:{noDiscovery:true}});
try {
  const load = name => server.ssrLoadModule(`/src/${name}.ts`);
  const {retest, comparePaper, wrongDeck} = await load('outcomes');
  const {createArena, enterText, skipTarget, tick} = await load('arcadeEngine');
  const {profile} = await load('coach');
  const seed={id:'seed',text:'种子',pinyin:'zhong3 zi5'};
  for(const digit of ['0','5']) {
    const game=createArena('rain','normal',0,'shield',[seed]);
    assert.equal(enterText(game,'zhong3zi'),false);
    assert.equal(game.events.length,0);
    assert.equal(enterText(game,'zhong3zi'+digit),true);
  }
  for(const typed of ['','zhong3']) for(const mode of ['rain','boss','sprint']) {
    const game=createArena(mode,'normal',0,'shield',[seed]);
    enterText(game,typed);
    if(mode==='sprint') skipTarget(game);
    else {game.drops[0].y=1;tick(game,0.01);}
    const event=game.events[0];
    assert.deepEqual(event.tags,[mode==='sprint'?'主动跳过':'未及时作答']);
    const tones=profile({recent:[{...event,created_at:new Date().toISOString()}]})[7];
    assert.equal(event.correct,false);
    assert.equal(game.toneTotal,0);
    assert.equal(tones.count,0);
    assert.equal(tones.right,0);
  }
  const word = {id:'a',text:'早',pinyin:'zao3'};
  for (const mode of ['rain','boss','sprint']) {
    const game = createArena(mode,'normal',1,'slow',[word]);
    for (const input of ['zao1','zao1','zao2','zao3']) enterText(game,input,true);
    assert.deepEqual(game.events.map(e=>e.mode), [mode,'retry:'+mode,'retry:'+mode]);
    assert.equal(game.hits,1);
    assert.equal(game.toneTotal,1);
    assert.equal(game.toneCorrect,0);
    assert.equal(game.score,100);
  }
  const row = (id, day, correct, mode='words') => ({id,created_at:day+'T12:00:00+08:00',correct,mode,item_text:'早',expected:'zao3'});
  const old = row(1,'2025-12-25',false), recent = row(5,'2026-01-01',false);
  const rows = [row(6,'2026-01-01',true),recent,row(4,'2026-01-01',true,'retry:words'),row(2,'2025-12-31',true),old];
  assert.deepEqual(retest(rows,'2026-01-07'),{missed:1,tested:1,right:0,errors:[recent]});
  assert.equal(retest([old,row(7,'2026-01-07',true)],'2026-01-07').right,1);
  for (const other of [row(7,'2026-01-08',true),row(7,'2026-01-07',true,'plain:words'), {...recent,expected:'zao4'}])
    assert.equal(retest([old,other],'2026-01-07').tested,0);
  const timed=(id,created_at,correct)=>({...row(id,'',correct),created_at});
  const baseline=timed(1,'2026-12-19',false);
  const first=timed(2,'2026-12-24T11:00:00+08:00',true);
  for(const stamp of ['2026-12-24T10:30:00+07:00','2026-12-24T03:30:00Z','2026-12-24T03:00:00Z']) {
    const later=timed(3,stamp,false);
    for(const order of [[first,later],[later,first]])
      assert.equal(retest([baseline,...order],'2026-12-29').right,1,stamp);
  }
  assert.equal(retest([baseline,timed(4,'2026-12-24',false),timed(3,'2026-12-24T00:01:00',true)],'2026-12-29').right,0);
  assert.equal(retest([baseline,timed(4,'2026-12-24',false),timed(3,'2026-12-24',true)],'2026-12-29').right,1);
  const paper = (id,day,n=40) => ({id,day,items:Array(n).fill(word),results:Array(n).fill(true)});
  const now = {...paper('now','2026-01-01'),completedDay:'2026-01-07'};
  const prior = paper('before','2026-01-05'); prior.results[0]=false;
  const ignored = [paper('same','2026-01-07'),paper('audio','2026-01-06',50),{...paper('partial','2026-01-06'),results:[true]}];
  assert.equal(comparePaper(now,ignored),undefined);
  assert.deepEqual(comparePaper(now,[...ignored,prior]),{prior,before:39,now:40,change:1});
  const deck = wrongDeck([{...word,sentence:'早安',start:0,end:1,choices:['zao3','zao4']},word],[{text:'早',expected:'zao3'}]);
  assert.deepEqual(deck,[{...word,context:'早安'}]);
  console.log('三种街机首答去重、跨年两周复测、同类测评和错题语境检查通过');
} finally { await server.close(); }
