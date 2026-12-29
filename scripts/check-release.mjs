import assert from "node:assert/strict";
import {createServer} from "vite";

const server=await createServer({
  configFile:false, server:{middlewareMode:true,hmr:false,watch:null}, optimizeDeps:{noDiscovery:true}
});
try {
  const load=name=>server.ssrLoadModule("/src/"+name+".ts");
  const {parseWords,suggest}=await load("library");
  const {validateEntry,needsToneReview,analyzePinyin,inputStatus}=await load("pinyin");
  const {makeArticleTokens}=await load("articles");
  const {corePhrases,phraseBank}=await load("data");
  const rows=parseWords("深圳,shen zhen\n深圳,shen1 zhen4",[]);
  assert.match(rows[0].error,/声调/);
  assert.equal(rows[1].error,"");
  assert.equal(parseWords("深圳",[])[0].item.pinyin,"shen1 zhen4");
  for(const py of ["péng you","peng2 you0","peng2 you5"]) assert.equal(validateEntry("朋友",py),null);
  assert.ok(validateEntry("深圳","shen1 zhen"));
  assert.equal(validateEntry("了","le5"),null);
  for(const [word,bad,good] of [["深圳","shēn zhen","shen1 zhen4"],["银行","yín hang","yin2 hang2"]]) {
    const [invalid,valid]=parseWords(word+","+bad+"\n"+word+","+good,[]);
    assert.match(invalid.error,/声调/);
    assert.equal(valid.error,"");
    assert.equal(valid.item.pinyin,good);
  }
  assert.ok(needsToneReview("深圳","shen1 zhen5"));
  assert.ok(!needsToneReview("朋友","peng2 you5"));
  assert.equal(validateEntry("深圳","shēn zhen5"),null);
  const {sentenceBank}=await load("readingBank");
  const sentences=sentenceBank("");
  assert.ok(sentences.length>=580);
  for(const item of sentences) {
    assert.equal(makeArticleTokens(item.sentence).map(t=>t.pinyin).join(" "),item.pinyin,item.sentence);
  }
  const overlap=makeArticleTokens("😀我家长年住在深圳。",[{word:"长年",pinyin:"chang2 nian2"}]);
  assert.equal(overlap.find(t=>t.text==="长年").pinyin,"chang2 nian2");
  for(const t of overlap) assert.equal(t.sentence.slice(t.start,t.end),t.text);
  assert.equal(makeArticleTokens("用完马上还给您。",[{word:"还给",pinyin:"hai2 gei3"}]).find(t=>t.text==="还给").pinyin,"hai2 gei3");
  for(const [line,expected] of [
    ["他把门打开还给客人倒了茶。","hai2"],["我把信寄了还给他汇了钱。","hai2"],
    ["他把我送回家还给我道了歉。","hai2"],["他把我送回家还给了我一瓶水。","hai2"],
    ["我会还给你的。","huan2"],["他把手机还给小王。","huan2"],["他把钱还给了朋友。","huan2"],
    ["请把钱包还给我。","huan2"],["还给孩子买了书。","hai2"],
    ["我把书看完了还给孩子买了礼物。","hai2"],["将来还给孩子买书。","hai2"],["他将书还给老师。","huan2"],
    ["我看完还给作者点了赞。","hai2"],["我看完还给作者留言了。","hai2"],
    ["我看完还给电影评了五星。","hai2"],["我看完还给朋友推荐了这本书。","hai2"],
    ["我把铅笔盒还给同桌。","huan2"],["请把相机还给小王。","huan2"],
    ["书看完还给小王。","huan2"],["我用完还给老师。","huan2"],
    ["她背着孩子走回家。","bei1"],["背着孩子的父母偷偷带他出去玩。","bei4"],
    ["他背着书包上学。","bei1"],["我背着他偷偷买了礼物。","bei4"]
  ]) {
    const py=makeArticleTokens(line).map(t=>t.pinyin).join(" ").split(" ");
    assert.equal(py[line.search(/[还背]/)],expected,line);
  }
  for(const sentence of ["我有着重要的任务。","我有着重大的责任。","我有着急需处理的问题。"])
    assert.equal(makeArticleTokens(sentence).map(t=>t.pinyin).join(" ").split(" ")[2],"zhe5",sentence);
  assert.equal(makeArticleTokens("我有着手准备的打算。").map(t=>t.pinyin).join(" ").split(" ")[2],"zhuo2");
  assert.equal(makeArticleTokens("他有着手术经验。").map(t=>t.pinyin).join(" ").split(" ")[2],"zhe5");
  assert.equal(makeArticleTokens("还有着急的人吗？").map(t=>t.pinyin).join(" ").split(" ")[2],"zhao2");
  console.log("自定义词优先与内置整句读音一致",sentences.length,"句");
  for(const entry of phraseBank) assert.equal(suggest(entry.text,[]),entry.pinyin,entry.text);
  assert.equal(suggest("知识产权",[{word:"知识产权",pinyin:"zhi1 shi2 chan3 quan2"}]),"zhi1 shi2 chan3 quan2");
  for(const sentence of ["𠮷野家在中国","野a😀𠮷家在中国。","野家在中国𠮷"]) {
    const tokens=makeArticleTokens(sentence);
    assert.equal(tokens.find(t=>t.text==="𠮷").pinyin,"");
    assert.equal(tokens.filter(t=>t.text!=="𠮷").map(t=>t.pinyin).join(" "),"ye3 jia1 zai4 zhong1 guo2");
    for(const t of tokens) assert.equal(sentence.slice(t.start,t.end),t.text);
  }
  const {preserveCorrections,editReading,encodeArticleDraft,decodeArticleDraft}=await load("articleDraft");
  const preview=(content,tokens,previewStale=false)=>decodeArticleDraft(encodeArticleDraft({title:"",content,tokens,previewStale}));
  for(const t of ["保留","保留正文文","保正文留"]) assert.equal(preview("保留正文。",makeArticleTokens(t)),null);
  assert.equal(preview("保留正文。",makeArticleTokens("保留"),true).previewStale,true);
  assert.ok(preview("𠮷，A1，保留。",makeArticleTokens("𠮷，A1，保留。")));
  const {readingBank}=await load("articles");
  for(const article of readingBank()) assert.ok(preview(article.content,article.tokens),article.title);
  const bankText="银行行长。";
  const bankTokens=makeArticleTokens(bankText);
  assert.ok(preview(bankText,bankTokens));
  for(const invalid of [{start:0,end:2},{start:2,end:5},{start:2.5},{start:"2"},{end:null},
    {sentence:"别的行长。"},{sentence:undefined}]) {
    assert.equal(preview(bankText,[bankTokens[0],{...bankTokens[1],...invalid}]),null);
  }
  const repeats=makeArticleTokens("行，行。");
  assert.equal(preview("行，行。",[repeats[0],{...repeats[1],start:0,end:1}]),null);
  const mixedText="  😊𠮷，A1，银行行长。\n行，行！行，行！一会儿。  ";
  assert.ok(preview(mixedText,makeArticleTokens(mixedText.trim())));
  assert.equal(preview("银，行。",[{text:"银行",pinyin:"yin2 hang2",sentence:"银，行。",start:0,end:3}]),null);
  // Simulate a manual correction saved by the old release, regardless of today’s dictionary.
  const prior=makeArticleTokens("知识产权。",[],true).map(t=>({...t,corrected:true,...(t.text==="知识"?{pinyin:"zhi1 shi2"}:{})}));
  const merged=preserveCorrections(makeArticleTokens("知识产权。"),prior);
  assert.equal(merged[0].pinyin,"zhi1 shi2 chan3 quan2");
  assert.deepEqual(preserveCorrections(makeArticleTokens("知识产权。",[],true),merged),prior);
  const legacyText="一会儿。行。";
  const splitOld=makeArticleTokens(legacyText,[{word:"会",pinyin:"hui4"},{word:"儿",pinyin:"er5"},{word:"行",pinyin:"hang2"}])
    .map(t=>({...t,corrected:true}));
  const regen=preserveCorrections(makeArticleTokens(legacyText+"再见。"),splitOld);
  assert.equal(regen.find(t=>t.text==="会儿").pinyin,"huir4");
  assert.equal(regen.find(t=>t.text==="行").pinyin,"hang2");
  const splitAgain=preserveCorrections(makeArticleTokens(legacyText,[{word:"儿",pinyin:"er2"}]),
    regen.map(t=>({...t,corrected:true})));
  assert.equal(splitAgain.find(t=>t.text==="会").pinyin,"hui4");
  assert.equal(splitAgain.find(t=>t.text==="行").pinyin,"hang2");
  const split=makeArticleTokens("朋友。",[{word:"朋",pinyin:"peng2"}]);
  split[0]=editReading(split[0],"péng");
  const together=makeArticleTokens("朋友。",[{word:"朋友",pinyin:"peng2 you3"}]);
  const newer=makeArticleTokens("朋友。",[{word:"朋友",pinyin:"peng2 you5"}]);
  for(const tokens of [preserveCorrections(together,split),[editReading(together[0],"péng you3")]]) {
    const draft=decodeArticleDraft(encodeArticleDraft({title:"",content:"朋友。",tokens,previewStale:false}));
    const refreshed=preserveCorrections(newer,draft.tokens);
    assert.equal(refreshed[0].pinyin,"péng you5");
    assert.deepEqual(refreshed[0].corrected,[0]);
    assert.equal(preserveCorrections(split,refreshed)[0].pinyin,"péng");
  }
  const repeated=makeArticleTokens("行。行。");
  repeated[0]=editReading(repeated[0],"hang2");
  assert.equal(preserveCorrections(makeArticleTokens("走。行。"),repeated)[1].pinyin,"xing2");
  assert.equal(preserveCorrections(makeArticleTokens("行。走。"),repeated)[0].pinyin,"hang2");
  const twice=makeArticleTokens("朋友。朋友。",[{word:"朋",pinyin:"peng2"}]);
  twice[1]=editReading(twice[1],"you3");
  assert.equal(preserveCorrections(makeArticleTokens("同学。朋友。"),twice)[1].pinyin,"peng2 you5");
  let warning=false;
  assert.equal(preserveCorrections(makeArticleTokens("行。"),repeated,()=>warning=true)[0].pinyin,"xing2");
  assert.ok(warning);
  const anchored=makeArticleTokens("行。走。行。");
  anchored[2]=editReading(anchored[2],"hang2");
  assert.equal(preserveCorrections(makeArticleTokens("走。行。"),anchored)[1].pinyin,"hang2");
  const {profile}=await load("coach");
  const {attemptDay}=await load("outcomes");
  for(const created_at of ["2026-12-26T23:30:00-08:00","2026-12-26T00:15:00+14:00","2026-12-26T23:30:00Z"]) {
    assert.equal(attemptDay({created_at}),new Date(created_at).toLocaleDateString("sv-SE"));
  }
  assert.equal(attemptDay({created_at:"2026-12-26"}),"2026-12-26");
  const expected="shen1 zhen4";
  for(const typed of ["sen1zhen4","sēn zhèn","sēnzhèn"]) {
    assert.deepEqual(analyzePinyin(expected,typed).tags,["声母 s / sh"]);
    const report=profile({recent:[{mode:"words",item_text:"深圳",created_at:new Date().toISOString(),expected,typed,tags:[]}]});
    for(const [skill,count,right] of [["s / sh",1,0],["z / zh",1,1],["声调",2,2],["en / eng",2,2]]){
      const row=report.find(r=>r.skill===skill);
      assert.deepEqual([row.count,row.right],[count,right],typed+" "+skill);
    }
  }
  assert.equal(inputStatus("zhong1 guo2","zhong1，guo2",false).done,2);
  for(const [target,typed] of [["de5 hua4","dehua4"],["zen3 me5 yang4","zen3 meyang4"],
      ["lai2 de5 ji2","lai2 deji2"],["you3 de5 shi4","you3 deshi4"]]) {
    const status=inputStatus(target,typed,false);
    assert.ok(status.wrong && status.done<status.total,typed);
    assert.ok(!analyzePinyin(target,typed).correct,typed);
    for(const correct of [target.replaceAll(" ",""),target.replace("5","0").replaceAll(" ","")]) {
      assert.ok(analyzePinyin(target,correct).correct,correct);
      assert.equal(inputStatus(target,correct,false).done,status.total);
    }
  }
  const {marked}=await load("flow");
  for(const w of phraseBank) {
    const value=marked(w.pinyin).replaceAll(" ","");
    for(let i=1;i<=value.length;i++)
      assert.equal(inputStatus(w.pinyin,value.slice(0,i),false).wrong,false,w.text+" "+value.slice(0,i));
  }
  for(const value of ["she1","shé","shēnzhě"]) assert.ok(inputStatus(expected,value,false).wrong,value);
  const {arcadeWords}=await load("arcadeWords");
  const {preparePool,createArena,enterText}=await load("arcadeEngine");
  const pool=preparePool([...arcadeWords,...corePhrases],"boss",2);
  const arena=createArena("boss","normal",2,"slow",pool);
  const unique=new Set(arena.pool.map(x=>x.text));
  assert.ok(unique.size>=20);
  assert.equal(unique.size,arena.pool.length);
  assert.equal(new Set(arena.pool.slice(0,10).map(x=>x.pinyin.replace(/[^1-5]/g,""))).size,10);
  console.log("单词和文章读音一致",phraseBank.length,"词，声调幽灵",unique.size,"个不同词");
  const focus=phraseBank.filter(w=>/^\w+1 \w+1$/.test(w.pinyin)).slice(0,10)
    .map(w=>({...w,focus:true,note:"声调"}));
  assert.equal(focus.length,10);
  const unrelated={id:"other",text:"张",pinyin:"zhang1",focus:true,note:"声母 z / zh"};
  const mixed=preparePool([...arcadeWords,...corePhrases,...focus,unrelated],"boss",2);
  assert.ok(!mixed.some(x=>x.id==="other"));
  for(let i=0;i<25;i++) {
    const deck=createArena("boss","normal",2,"slow",mixed).pool;
    assert.ok(deck[0].focus);
    assert.equal(new Set(deck.slice(0,10).map(x=>x.pinyin.replace(/[^1-5]/g,""))).size,10);
    assert.equal(new Set(deck.map(x=>x.text)).size,deck.length);
    for(let j=0;j<deck.length;j++) assert.ok(deck.slice(j,j+4).filter(x=>x.focus).length<=1);
  }
  for(const n of [1,2,50,pool.length-1,pool.length]) {
    const heavy=preparePool([...pool,...pool.slice(0,n).map(t=>({...t,focus:true,note:"声调"}))],"boss",2);
    const deck=createArena("boss","normal",2,"slow",heavy).pool;
    assert.equal(deck.length,unique.size);
    assert.deepEqual(new Set(deck.map(x=>x.text)),unique);
    assert.equal(deck.filter(x=>x.focus).length,n);
  }
  const custom={id:"custom-1",text:"朋友",pinyin:"peng2 you3"};
  const oldMistake={id:"weak-1",text:"朋友",pinyin:"peng2 you3",note:"声调",focus:true,context:"旧语境"};
  for(const items of [[custom,oldMistake],[oldMistake,custom]]) {
    const prepared=preparePool([...pool,...items],"boss",2);
    for(let i=0;i<20;i++) {
      const deck=createArena("boss","normal",2,"slow",prepared).pool;
      assert.equal(deck.length,prepared.length);
      const versions=deck.filter(w=>w.text==="朋友");
      assert.equal(versions.length,1);
      assert.equal(versions[0].pinyin,custom.pinyin);
      assert.equal(versions[0].context,undefined);
      assert.ok(versions[0].focus);
    }
  }
  const {FLOW_QUEUE,FLOW_CONFLICTS,flushFlow,queueFlow}=await load("flowStorage");
  const store=new Map();
  globalThis.localStorage={get length(){return store.size;},key:i=>[...store.keys()][i],getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  const {readArticleDraft,saveArticleDraft,draftKeys}=await load("articleDraft");
  const brokenKey="pintype.article.draft.v1",rawDraft='{"title":"异常预览","content":"正文。","tokens":[null]}';
  store.set(brokenKey,rawDraft);
  const recovered=readArticleDraft(brokenKey);
  const nextDraft={...recovered.draft,content:"正文。新句。"};
  const saveItem=localStorage.setItem;
  localStorage.setItem=(k,v)=>{if(k===brokenKey) throw Error("空间不足");saveItem(k,v);};
  for(let i=0;i<2;i++)assert.match(saveArticleDraft(brokenKey,nextDraft,recovered),/失败/);
  assert.equal(store.get(brokenKey),rawDraft);
  assert.equal(draftKeys(true).length,2);
  assert.deepEqual(draftKeys(),[brokenKey]);
  localStorage.setItem=saveItem;
  assert.equal(saveArticleDraft(brokenKey,nextDraft,recovered),"");
  assert.equal(readArticleDraft(brokenKey).draft.content,nextDraft.content);
  assert.equal(store.get(recovered.recoveryKey),rawDraft);
  store.clear();
  globalThis.window={};
  const {saveArticle,deleteArticle,saveAttempt,saveFlowTime,loadSnapshot,manageLibrary}=await load("storage");
  const {reviewItems}=await load("learning");
  await manageLibrary({action:"Words",items:[{word:"深圳",pinyin:"shen1 zhen1",note:""}],replace:true});
  const wrongEntry=(await loadSnapshot()).words[0];
  await saveAttempt({item_text:wrongEntry.word,expected:wrongEntry.pinyin,typed:"shen1 zhen4",
    correct:false,mode:"words",elapsed_ms:100,tags:["声调"],context:"旧读音的语境"});
  await manageLibrary({action:"Delete",ids:[wrongEntry.id]});
  const afterDelete=await loadSnapshot();
  const weak=reviewItems(afterDelete.mistakes).map(m=>({id:"weak-"+m.key,text:m.text,
    pinyin:m.expected,context:m.context,note:m.categories.join(" · "),focus:true}));
  assert.equal(afterDelete.words.length,0);
  assert.equal(weak[0].pinyin,"shen1 zhen1");
  for(const candidates of [[...pool,...weak],[...weak,...pool],weak]) {
    const prepared=preparePool(candidates,"boss",2);
    const game=createArena("boss","normal",2,"slow",prepared);
    const word=game.drops[0].item;
    assert.equal(word.text,"深圳");
    assert.equal(word.pinyin,"shen1 zhen4");
    assert.equal(word.context,undefined);
    assert.ok(word.focus);
    assert.equal(enterText(game,"shen1 zhen4",true),true);
    assert.equal(game.events[0].correct,true);
  }
  assert.equal((await loadSnapshot()).mistakes[0].expected,wrongEntry.pinyin);
  const removedOnly={...weak[0],text:"拼练星",pinyin:"pin1 lian4 xing1"};
  assert.deepEqual(preparePool([removedOnly],"boss",2),[]);
  assert.equal(preparePool([removedOnly,{id:"custom-2",text:"拼练星",pinyin:"pin1 lian4 xing2"}],"boss",2)[0].pinyin,"pin1 lian4 xing2");
  store.clear();
  const {flowAnswer,newRun,glyphs}=await load("flow");
  const original=await saveArticle({title:"城市",content:"深圳市",tokens:makeArticleTokens("深圳市")});
  const start=newRun(original,3);
  const cells=glyphs(original);
  const first=flowAnswer(start,cells[0],"shen1",100);
  await saveAttempt(first);
  const renamed=await saveArticle({...original,title:"广东"});
  assert.equal(renamed.revision,0);
  assert.equal(renamed.edit_version,1);
  await assert.rejects(saveArticle({...original,title:"迟到的修改"}),/文章已修改或删除/);
  assert.equal((await loadSnapshot()).articles[0].title,"广东");
  assert.equal((await loadSnapshot()).flows[0].cursor,1);
  const good=flowAnswer(first.flow,cells[1],"zhen4",200);
  const bad=flowAnswer(first.flow,cells[1],"zen4",250);
  const goodNext=flowAnswer(good.flow,cells[2],"shi4",300);
  const badNext=flowAnswer(bad.flow,cells[1],"zhen4",350);
  for(const event of [badNext,good,goodNext,bad])
    store.set("pintype.flow.event."+event.event_id,JSON.stringify(event));
  await flushFlow();
  const latest=await loadSnapshot();
  assert.equal(latest.total_count,3);
  assert.equal(latest.flows[0].answerId,goodNext.event_id);
  assert.deepEqual(JSON.parse(store.get(FLOW_CONFLICTS)).map(a=>a.event_id),[bad.event_id,badNext.event_id]);
  const edited=await saveArticle({...renamed,content:"北京市",tokens:makeArticleTokens("北京市")});
  assert.equal(edited.revision,1);
  const articleAnswer={item_text:"深圳",typed:"sen1zen4",expected:"shen1 zhen4",correct:false,
    tags:["声母 s / sh"],elapsed_ms:10,mode:"article",
    progress:{article_key:String(original.id),article_revision:0,next_index:1,total:2}};
  for(const prefix of ["","plain:"]) {
    const progress={...articleAnswer.progress,article_key:prefix+original.id};
    for(const retry of ["","retry:"])
      await assert.rejects(saveAttempt({...articleAnswer,mode:retry+prefix+"article",progress}),/文章内容已变化/);
  }
  assert.deepEqual((await loadSnapshot()).progress,[]);
  assert.deepEqual((await loadSnapshot()).mistakes,[]);
  const staleAnswer=flowAnswer(newRun(original,3),cells[0],"shen1",400);
  await assert.rejects(queueFlow(staleAnswer),/连打进度已变化/);
  await assert.rejects(saveFlowTime(start),/连打进度已变化/);
  const fresh=newRun(edited,3);
  await saveFlowTime(fresh);
  await assert.rejects(deleteArticle(edited.id,renamed.edit_version),/文章已修改或删除/);
  assert.equal((await loadSnapshot()).flows[0].id,fresh.id);
  await deleteArticle(edited.id,edited.edit_version);
  await assert.rejects(deleteArticle(edited.id,edited.edit_version),/文章已修改或删除/);
  await assert.rejects(saveAttempt({...articleAnswer,progress:{...articleAnswer.progress,article_revision:1}}),/文章内容已变化/);
  await assert.rejects(saveFlowTime(fresh),/连打进度已变化/);
  await assert.rejects(queueFlow(flowAnswer(fresh,glyphs(edited)[0],"bei3",100)),/连打进度已变化/);
  assert.equal((await loadSnapshot()).total_count,3);
  assert.equal((await loadSnapshot()).flows.length,0);
  store.clear();
  const demo={...original,id:-2};
  const early=flowAnswer(newRun(demo,3),cells[0],"shen1",1000);
  await saveAttempt(early);
  const paused={...early.flow,elapsed:10000};
  await saveFlowTime(paused);
  for(const elapsed of [2000,11000])
    await assert.rejects(queueFlow(flowAnswer(early.flow,cells[1],"zhen4",elapsed)),/连打进度已变化/);
  assert.equal((await loadSnapshot()).flows[0].elapsed,10000);
  const legacy=a=>{
    const {rev,answerId,parentId,baseElapsed,articleRevision,...flow}=a.flow;
    return {...a,flow};
  };
  const conflict=legacy(flowAnswer(early.flow,cells[1],"zen4",12000));
  const other=legacy(flowAnswer(newRun(demo,3),cells[0],"sen1",1000));
  store.set(FLOW_QUEUE,JSON.stringify([conflict,other]));
  await flushFlow();
  const afterLegacy=await loadSnapshot();
  assert.equal(afterLegacy.total_count,1);
  assert.deepEqual(afterLegacy.mistakes,[]);
  assert.equal(JSON.parse(store.get(FLOW_CONFLICTS)).length,4);
  await queueFlow(flowAnswer(paused,cells[1],"zhen4",11000));
  assert.equal((await loadSnapshot()).flows[0].elapsed,11000);
  store.clear();
  const one=legacy(flowAnswer(newRun(demo,3),cells[0],"shen1",10));
  const two=legacy(flowAnswer(one.flow,cells[1],"zhen4",20));
  store.set(FLOW_QUEUE,JSON.stringify([two,one]));
  await flushFlow();
  assert.equal((await loadSnapshot()).flows[0].cursor,2);
  assert.equal((await loadSnapshot()).total_count,2);
  assert.equal(store.has(FLOW_CONFLICTS),false);
  const late=legacy(flowAnswer(one.flow,cells[1],"zhen4",30));
  await assert.rejects(queueFlow(late),/连打进度已变化/);
  assert.equal((await loadSnapshot()).total_count,2);
  store.clear();
  const wrong=legacy(flowAnswer(newRun(demo,3),cells[0],"sen1",20));
  const corrected=legacy(flowAnswer(wrong.flow,cells[0],"shen1",30));
  store.set(FLOW_QUEUE,JSON.stringify([corrected,wrong]));
  await flushFlow();
  assert.equal((await loadSnapshot()).total_count,1);
  assert.equal((await loadSnapshot()).flows[0].cursor,1);
  assert.equal(store.has(FLOW_CONFLICTS),false);
  store.clear();
  // Simulate a v1.0.0 queue, including a replaced article of identical length.
  const current=await saveArticle({title:"同一编号",content:"北京",tokens:makeArticleTokens("北京")});
  const currentCells=glyphs(current);
  const oldAnswer=legacy(flowAnswer(newRun(current,2),cells[0],"shen1",100));
  const firstNew=legacy(flowAnswer(newRun(current,2),currentCells[0],"bei3",100));
  const wrongSound={...firstNew,event_id:"legacy-tone",expected:"bei4"};
  const wrongLength=legacy(flowAnswer(newRun(current,3),currentCells[0],"bei3",100));
  store.set(FLOW_QUEUE,JSON.stringify([oldAnswer,wrongSound,wrongLength]));
  await flushFlow();
  assert.equal(JSON.parse(store.get(FLOW_CONFLICTS)).length,3);
  assert.equal((await loadSnapshot()).total_count,0);
  assert.deepEqual((await loadSnapshot()).flows,[]);
  await queueFlow(firstNew);
  assert.equal((await loadSnapshot()).flows[0].cursor,1);
  const step=(version,index)=>saveAttempt({...articleAnswer,correct:true,tags:[],item_text:"北",expected:"bei3",typed:"bei3",
    progress:{article_key:String(current.id),article_revision:0,progress_version:version,next_index:index,total:2}});
  await step(0,1);
  await step(1,2);
  await assert.rejects(step(0,1),/文章进度已变化/);
  assert.equal((await loadSnapshot()).total_count,3);
  assert.equal((await loadSnapshot()).progress[0].next_index,2);
  await step(2,1); // explicit replay
  await assert.rejects(step(1,2),/文章进度已变化/);
  assert.equal((await loadSnapshot()).progress[0].progress_version,3);
  const replacement=await saveArticle({...current,content:"上海",tokens:makeArticleTokens("上海")});
  await assert.rejects(saveArticle({...current,title:"过期草稿"}),/文章已修改或删除/);
  assert.equal((await loadSnapshot()).articles[0].content,replacement.content);
  await assert.rejects(deleteArticle(current.id,current.edit_version),/文章已修改或删除/);
  await deleteArticle(replacement.id,replacement.edit_version);
  await assert.rejects(saveArticle(replacement),/文章已修改或删除/);
  store.clear();
  const order=[];
  let down=true;
  globalThis.isTauri=true;
  globalThis.window={__TAURI_INTERNALS__:{invoke:async(command,{input})=>{
    assert.equal(command,"save_attempt");
    order.push(input.event_id);
    if(input.event_id==="c1") throw "连打进度已变化，请重新读取。";
    if(input.event_id==="a1" && down) throw Error("写入中断");
  }},isTauri:true};
  const attempts=["a1","a2","b1"].map(event_id=>({event_id,flow:{id:event_id[0]}}));
  store.set(FLOW_QUEUE,JSON.stringify(attempts));
  await assert.rejects(flushFlow(),/写入中断/);
  assert.deepEqual(order,["a1","a1","b1"]);
  assert.deepEqual(JSON.parse(store.get(FLOW_QUEUE)),attempts.slice(0,2));
  down=false;
  await flushFlow();
  assert.deepEqual(order.slice(-2),["a1","a2"]);
  assert.equal(store.has(FLOW_QUEUE),false);
  const stale=["c1","c2","d1"].map(event_id=>({event_id,flow:{id:event_id[0]}}));
  stale[1].flow.parentId="c1";
  store.set(FLOW_QUEUE,JSON.stringify(stale));
  const write=localStorage.setItem;
  localStorage.setItem=(k,v)=>{ if(k===FLOW_CONFLICTS) throw Error("空间不足");write(k,v); };
  await assert.rejects(flushFlow(),/空间不足/);
  assert.deepEqual(JSON.parse(store.get(FLOW_QUEUE)),stale);
  localStorage.setItem=write;
  await assert.rejects(queueFlow(stale[1]),/连打进度已变化/);
  assert.deepEqual(order.slice(-2),["c1","d1"]);
  assert.deepEqual(JSON.parse(store.get(FLOW_CONFLICTS)),stale.slice(0,2));
  assert.equal(store.has(FLOW_QUEUE),false);
  await flushFlow();
  await queueFlow({event_id:"d2",flow:{id:"d"}});
  assert.equal(order.at(-1),"d2");
  console.log("异常导入、拼音归因、跨时区、连打失败与补传检查通过");

  // Two independent module instances share storage and the browser lock.
  store.clear();
  const gameA=await load('arcadeStorage');
  const gameB=await server.ssrLoadModule('/src/arcadeStorage.ts?window=2');
  assert.notEqual(gameA.flushGames,gameB.flushGames);
  let tail=Promise.resolve();
  Object.defineProperty(globalThis.navigator,'locks',{configurable:true,value:{request:(name,fn)=>{
    assert.equal(name,'pintype.arcade.flush');
    const result=tail.then(fn); tail=result.catch(()=>{}); return result;
  }}});
  const attemptFor=event_id=>({event_id,item_text:'我',expected:'wo3',typed:'wo3',correct:true,mode:'rain',tags:[],elapsed_ms:100});
  const runFor=id=>({id,mode:'rain',difficulty:'easy',chapter:0,score:100,correct:1,attempted:1,max_combo:1,stars:0,elapsed_ms:500,won:false,completed:false});
  const written=[];
  let failWrite=true;
  window.__TAURI_INTERNALS__.invoke=async(command,{input})=>{
    const id=command==='save_attempt'?input.event_id:input.id;
    if(id==='a:2' && failWrite) throw Error('写入中断');
    written.push(id);
    if(id==='a:1') gameB.enqueueAttempts([attemptFor('b:2')]);
  };
  store.set(gameA.QUEUE,JSON.stringify([{key:'legacy',kind:'attempt',value:attemptFor('legacy')}]));
  gameA.enqueueAttempts([attemptFor('a:1'),attemptFor('a:2')]);
  gameB.enqueueAttempts([attemptFor('b:1'),attemptFor('a:1')]);
  assert.equal(gameA.gameQueueKeys().length,4);
  await assert.rejects(gameA.flushGames(),/写入中断/);
  assert.ok(!store.has(gameA.QUEUE));
  assert.ok(gameB.gameQueueKeys().some(k=>k.endsWith('a:2')));
  failWrite=false;
  gameA.enqueueRun(runFor('run:a'));
  gameB.enqueueRun(runFor('run:b'));
  await Promise.all([gameA.flushGames(),gameB.flushGames()]);
  assert.deepEqual(written.sort(),['a:1','a:2','b:1','b:2','legacy','run:a','run:b']);
  assert.equal(store.size,0);
  const broken='pintype.arcade.event.partial';
  store.set(broken,'{');
  store.set('pintype.arcade.event.bad',JSON.stringify({key:'bad',kind:'attempt',value:{event_id:'bad'}}));
  store.set(gameA.QUEUE,JSON.stringify([null,{key:'old',kind:'attempt',value:attemptFor('old')}]));
  gameA.enqueueAttempts([attemptFor('new')]);gameA.enqueueRun(runFor('end'));
  await gameA.flushGames();
  assert.deepEqual(written.slice(-3),['old','new','end']);
  assert.equal(gameA.damagedGameKeys().length,3);
  assert.ok(gameA.damagedGameKeys().some(k=>JSON.parse(store.get(k)).raw==='{'));
  store.set('pintype.arcade.event.repair',JSON.stringify({kind:'attempt',value:attemptFor('repair')}));
  await gameA.flushGames();
  assert.equal(await gameA.retryDamagedGames(),1);
  assert.equal(written.at(-1),'repair');
  assert.equal(await gameA.retryDamagedGames(),0);
  assert.equal(gameA.damagedGameKeys().length,3);
  store.set(broken,'{');
  localStorage.setItem=(k,v)=>{if(gameA.isDamagedGameKey(k)) throw Error('空间不足');write(k,v);};
  await assert.rejects(gameA.flushGames(),/空间不足/);
  assert.equal(store.get(broken),'{');
  localStorage.setItem=write;
  await gameA.flushGames();
  // Corrupt metadata must not throw in the chronological sort or block valid events.
  const badOrder={key:'metadata',kind:'attempt',value:attemptFor('metadata'),queuedAt:{toString:null}};
  store.set('pintype.arcade.event.metadata',JSON.stringify(badOrder));
  gameA.enqueueAttempts([attemptFor('after-metadata')]);
  await gameA.flushGames();
  assert.equal(written.at(-1),'after-metadata');
  assert.ok(!written.includes('metadata'));
  assert.ok(gameA.damagedGameKeys().some(k=>JSON.parse(store.get(k)).raw===JSON.stringify(badOrder)));
  // A different pending payload with the same ID cannot acknowledge a repair.
  const archive='pintype.arcade.damaged.collision';
  const archived=JSON.stringify({key:'pintype.arcade.event.collision',
    raw:JSON.stringify({kind:'attempt',value:attemptFor('collision')})});
  store.set(archive,archived);
  gameA.enqueueAttempts([{...attemptFor('collision'),typed:'wo1',correct:false}]);
  assert.equal(await gameA.retryDamagedGames(),0);
  assert.equal(await gameA.retryDamagedGames(),0);
  assert.equal(JSON.parse(store.get(archive)).raw,JSON.parse(archived).raw);
  assert.equal(JSON.parse(store.get(archive)).conflict,true);
  assert.equal(written.filter(id=>id==='collision').length,1);
  delete globalThis.navigator.locks;
  console.log('街机双窗口、旧队列补传、失败重试与独立确认检查通过');
} finally {
  await server.close();
}
