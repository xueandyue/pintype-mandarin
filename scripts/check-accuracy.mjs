// 在装好依赖的 PinType 项目根目录运行 node <本脚本路径>，或把项目根目录作为首个参数。
// 只读取项目模块，不启动桌面程序，不连接用户数据库。退出码 1 表示仍有反例。
// 单音节动词重叠的用例限定在给出的自然口语中。按拼练约定，「一」「不」用本调。
import {createRequire} from "node:module";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
const root=resolve(process.argv[2]??".");
const req=createRequire(join(root,"package.json"));
const {createServer}=await import(pathToFileURL(req.resolve("vite")).href);
const server=await createServer({root,configFile:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
let total=0,fail=0;
function check(label,actual,expected){
  total++;
  const pass=JSON.stringify(actual)===JSON.stringify(expected);
  if(!pass)fail++;
  console.log((pass?"通过 ":"未过 ")+label+(pass?"":" | 预期 "+JSON.stringify(expected)+" | 实际 "+JSON.stringify(actual)));
}
try{
  const load=name=>server.ssrLoadModule("/src/"+name+".ts");
  const a=await load("articles"),d=await load("data"),p=await load("pinyin"),f=await load("flow");
  const {wrongDeck}=await load("outcomes"),{preparePool}=await load("arcadeEngine"),{arcadeWords}=await load("arcadeWords");
  const {pairs,topics}=await load("coach"),{stages}=await load("listening");
  const readings=a.readingBank(),sounds=t=>a.makeArticleTokens(t).flatMap(v=>v.pinyin.split(" ")).join(" ");
  console.log("单字、词条、必读轻声、文章、连打音节数、听力题、对比组数",d.characterBank.length,d.phraseBank.length,d.neutralPractice.length,readings.length,readings.reduce((n,r)=>n+f.glyphs(r).length,0),stages.flatMap(s=>s.items).length,pairs.flat().length);
  const all=[...d.characterBank,...d.phraseBank];
  for(const [name,convert] of [["数字连写",s=>s.replaceAll(" ","")],["符号分写",s=>f.marked(s)],["符号连写",s=>f.marked(s).replaceAll(" ","")]]){
    check(name+"回读错误数",all.filter(x=>!p.analyzePinyin(x.pinyin,convert(x.pinyin)).correct).length,0);
  }
  check("辨音组分类不符数",pairs.flatMap((group,i)=>group.filter(([u,v])=>{const tags=p.analyzePinyin(u.pinyin,v.pinyin).tags;return tags.length!==1||!tags[0].includes(topics[i]);})).length,0);
  check("听力答案与同文注音差异数",stages.flatMap(s=>s.items).filter(w=>sounds(w.text)!==w.pinyin).length,0);
  const shenzhen=readings.find(b=>b.title==="深圳的一天");
  check("深圳的一天三个上",f.glyphs(shenzhen).filter(c=>c.text==="上").map(c=>c.pinyin),["shang5","shang4","shang5"]);
  for(const [t,e] of [["闺女","gui1 nv5"],["片子","pian1 zi5"]]){
    check("必读轻声 "+t,d.neutralPractice.find(x=>x.text===t)?.pinyin,e);
  }
  for(const [t,e] of [
    ["早上好","zao3 shang5 hao3"],["上班","shang4 ban1"],["上海","shang4 hai3"],["女儿","nv3 er2"],
    ["这部片子真好看","zhe4 bu4 pian1 zi5 zhen1 hao3 kan4"],["啰唆","luo1 suo5"],
    ["雨下得很大","yu3 xia4 de5 hen3 da4"],["他弹得很好","ta1 tan2 de5 hen3 hao3"],
    ["他高兴地上学","ta1 gao1 xing4 de5 shang4 xue2"],["他拿着手机","ta1 na2 zhe5 shou3 ji1"],
    ["他在看着火车","ta1 zai4 kan4 zhe5 huo3 che1"],["我去过北京","wo3 qu4 guo5 bei3 jing1"],
    ["今晚上海有雨","jin1 wan3 shang4 hai3 you3 yu3"],["今天早上班主任来了","jin1 tian1 zao3 shang5 ban1 zhu3 ren4 lai2 le5"],
    ["这篇文章的大意","zhe4 pian1 wen2 zhang1 de5 da4 yi4"],["粗心大意","cu1 xin1 da4 yi5"],
    ["我们得走了","wo3 men5 dei3 zou3 le5"],["得到","de2 dao4"],["着火","zhao2 huo3"],["着手","zhuo2 shou3"]
  ])check("原句 "+t,sounds(t),e);
  for(const [sentence,ch,expected] of [
    ["今晚上海外滩很热闹","上","shang4"],["明早上海南站见","上","shang4"],
    ["今天早上班车晚点了","上","shang5"],["今天早上课代表收了作业","上","shang5"],
    ["今天早上车间里很安静","上","shang5"],["今天早上海南省发布了暴雨预警","上","shang5"],
    ["今天晚上班里的同学都来了","上","shang5"],["今晚上海有雨","上","shang4"],
    ["我明天要早上班","上","shang4"],["我从来没去过河南省","过","guo5"],
    ["今年我去过河北省三次","过","guo5"],["他开过河北大桥","过","guo4"],
    ["我们坐船过河","过","guo4"],["去过河边吗","过","guo5"]
  ]) check("断句 "+sentence,sounds(sentence).split(" ")[sentence.indexOf(ch)],expected);
  for(const [time,clause] of [["今天早上","学生们在操场集合"],["今天晚上","学院举行音乐会"],
    ["今天早上","学员们到了"],["今天早上","课题组开会了"]]) {
    check("时间词不能拆开 "+time+clause,sounds(time+clause),sounds(time+"，"+clause));
  }
  check("提早上学",sounds("他要早上学"),"ta1 yao4 zao3 shang4 xue2");
  check("地名优先",sounds("今晚上海市场很热闹").split(" ")[2],"shang4");
  const verbs={摸摸:"mo1 mo5",闻闻:"wen2 wen5",走走:"zou3 zou5",试试:"shi4 shi5",聊聊:"liao2 liao5",看看:"kan4 kan5",尝尝:"chang2 chang5"};
  for(const b of readings){
    const cells=f.glyphs(b),text=cells.map(c=>c.text).join("");
    for(const [word,expected] of Object.entries(verbs)){
      const i=text.indexOf(word);
      if(i>=0)check(b.title+" "+word,cells.slice(i,i+2).map(c=>c.pinyin).join(" "),expected);
    }
    if(text.includes("一会儿"))check(b.title+" 儿化不应单独考 er5",cells.some(x=>x.text==="儿"&&x.pinyin==="er5"),false);
  }
  for(const [t,e,bad,good]of [["水","shui3","shǔi","shuǐ"],["流","liu2","líu","liú"],["好","hao3","haǒ","hǎo"],["学","xue2","xúe","xué"]]){
    check(t+" 正确标调 "+good,p.analyzePinyin(e,good).correct,true);
    check(t+" 误标位置 "+bad,p.analyzePinyin(e,bad).correct,false);
    check(t+" 导入应拦截 "+bad,!!p.validateEntry(t,bad),true);
  }
  const replay=wrongDeck(shenzhen.tokens,[{text:"上",expected:"shang5"},{text:"上",expected:"shang4"}]);
  check("逐题错题重练能区分两个读音的目标位置",new Set(replay.map(w=>JSON.stringify([w.context,w.start,w.end]))).size,2);
  const item={id:"weak-得",text:"得",pinyin:"de5",focus:true,note:"声调",context:"雨下得很大。"};
  const pool=preparePool([...arcadeWords,...d.corePhrases,item],"boss",2);
  check("声调 Boss 不得将已校对的助词换成别的词义",pool.filter(v=>v.focus&&v.text==="得").map(v=>v.pinyin),["de5"]);
  const {profile}=await load("coach"),{partitionMistakes}=await load("practiceReadings");
  for(const [t,e] of [
    ["我们穿过一条小巷","wo3 men5 chuan1 guo4 yi1 tiao2 xiao3 xiang4"],
    ["他高兴地上了车","ta1 gao1 xing4 de5 shang4 le5 che1"],["我想喝点儿水","wo3 xiang3 he1 dianr3 shui3"],
    ["他等着手术","ta1 deng3 zhe5 shou3 shu4"],["一会儿","yi1 huir4"],["这儿","zher4"],
    ["花儿","huar1"],["儿子","er2 zi5"],["骗子","pian4 zi5"],["看看书","kan4 kan5 shu1"]
  ]) check("语境对照 "+t,sounds(t),e);
  const {weeklyListening}=await load("listening");
  for(const correct of [true,false]) {
    const hist={mode:"listening",expected:"lan2 tian1",typed:correct?"lán tīan":"lan2 tian1",correct,
      created_at:new Date().toISOString(),tags:[],item_text:"蓝天"};
    check("听力成绩沿用历史判定 "+correct,profile({recent:[hist]}).at(-1).right,weeklyListening([hist])[1].right);
    const poly={...hist,mode:"words",item_text:"银行",typed:correct?"":"yin2 hang2",expected:"yin2 hang2"};
    check("多音字成绩沿用历史判定 "+correct,profile({recent:[poly]})[8].right,Number(correct));
  }
  for(const tag of ["主动跳过","非独立作答"]){
    const rows=profile({recent:[{item_text:"上",expected:"shang5",typed:"",mode:"flow",tags:[tag],created_at:new Date().toISOString()}]});
    check(tag+" 不推测声韵调",rows.reduce((n,r)=>n+r.count,0),0);
  }
  check("拒绝串词错标",p.analyzePinyin("liu2 shui3","líushǔi").correct,false);
  check("接受儿化拼写",p.analyzePinyin("yi1 huir4","yīhuìr").correct,true);
  check("接受无调儿化",p.analyzePinyin("yi1 huir4","yihuir",true).correct,true);
  check("儿化不可省字",!!p.validateEntry("会","huir4"),true);
  check("儿化词可导入",p.validateEntry("一会儿","yi1 huir4"),null);
  check("保留人工校音",preparePool([{...item,text:"还",context:"他把画还给小张。",pinyin:"huan2"}],"boss",2)[0]?.pinyin,"huan2");
  check("保留目标字",a.contextWindow("从今天开始每天都要按时吃饭和锻炼身体，早上记得喝水。","上",18).includes("早上"),true);
  const obsolete=[
    {item_text:"系",context:"关系",expected:"xi4"},{item_text:"弟",context:"兄弟",expected:"di4"},
    {item_text:"上",context:"今天早上班车晚点了。",expected:"shang4"},
    {item_text:"上",context:"早【上】班车比上次晚。",expected:"shang4"},
    {item_text:"过",context:"你去过河北省吗？",expected:"guo4"},
    {item_text:"早上",context:"今天早上班车晚点了。",expected:"zao3 shang4"}
  ];
  const keep=[{item_text:"系",context:"系统",expected:"xi4"},{item_text:"系",context:"关系",expected:"xi5"},
    {item_text:"上",context:"早上我去上班。",expected:"shang4"},
    {item_text:"上",context:"早上我去【上】班。",expected:"shang4"},
    {item_text:"过",context:"他开过河北大桥。",expected:"guo4"},
    {item_text:"上",context:"上班",expected:"shang4"},{item_text:"伯",context:"伯伯",expected:"bo2"}];
  const filtered=partitionMistakes({words:[],articles:[],mistakes:[...obsolete,...keep]});
  check("归档旧语境，不误删新例词或多解题",filtered.active,keep);
  check("旧语境不进入声调 Boss",preparePool(filtered.active.map((r,i)=>({id:"weak-"+i,text:r.item_text,
    context:r.context,pinyin:r.expected,note:"声调",focus:true})),"boss",2)
    .some(w=>w.context==="关系"&&w.pinyin==="xi4"),false);
  check("保护自定义注音",partitionMistakes({words:[{word:"系",pinyin:"xi4"}],articles:[],mistakes:obsolete}).active,[obsolete[0]]);
  const favoriteRow={item_text:'温和',expected:'wen1 he2',typed:'wen1 he4',context:''};
  const withFavorite=pinyin=>partitionMistakes({words:[],articles:[],favorites:[{text:'温和',pinyin}],mistakes:[favoriteRow]});
  check('删除生词后收藏读音仍可复习',withFavorite('wen1 he2').active,[favoriteRow]);
  check('收藏按规范化读音保护',withFavorite('wēn hé').active,[favoriteRow]);
  check('同字不同读音的收藏不复活旧题',withFavorite('wen1 huo5').retired,[favoriteRow]);
  const oldRow={item_text:"早上",expected:"zao3 shang4",context:"早上好。"};
  check("明确旧词义归档",partitionMistakes({articles:[],words:[],mistakes:[oldRow]}).retired.length,1);
  const personal=(content,words=[])=>({content,tokens:a.makeArticleTokens(content,words)});
  const protectedBy=(article,row)=>partitionMistakes({articles:[article],words:[],mistakes:[row]}).active.length;
  check("保留个人文章读音",protectedBy(personal(oldRow.context,[{word:"早上",pinyin:"zao3 shang4"}]),oldRow),1);
  check("同文新读音不能复活旧题",protectedBy(personal(oldRow.context),oldRow),0);
  const sentence="我和朋友的关系很好。";
  check("关系不能复活旧系",protectedBy(personal(sentence),obsolete[0]),0);
  check("关系手动注音受保护",protectedBy(personal(sentence,[{word:"关系",pinyin:"guan1 xi4"}]),obsolete[0]),1);
  check("同字不同读音的生词不能复活旧题",partitionMistakes({articles:[],words:[{word:"系",pinyin:"xi5"}],mistakes:[obsolete[0]]}).active.length,0);
  check("只核对标记位置",protectedBy(personal("早上班车比上次晚。"),obsolete[3]),0);
  check("同句重复时检查每一次",protectedBy({content:"关系，关系",tokens:[
    {text:"关系",pinyin:"guan1 xi5"},{text:"关",pinyin:"guan1"},{text:"系",pinyin:"xì"}]},obsolete[0]),1);

  const rail=await load("survival"),air=await load("endless");
  const stale={text:"清楚",id:"清楚",pinyin:"qing1 chu3"};
  const manual={...stale,id:"清楚\tqing1 chu3",focus:true};
  const trip=rail.depart("daily",false,[],"2026-10-02");
  trip.deck.splice(0,2,stale,manual);
  const resumedTrip=rail.resumeTrip(trip);
  const passed=rail.answer(resumedTrip,"qing1 chu5",333);
  check("生存旧存档按新读音判题",[passed.attempt.correct,passed.next.lives,rail.target(passed.next).pinyin],[true,3,manual.pinyin]);
  const echo=rail.resumeTrip({...trip,misses:[{item:stale,typed:"",tags:[],due:0}]});
  check("返场同步更新",rail.answer(echo,"qing1 chu5",333).attempt.correct,true);
  const flight=air.launch([],0);
  flight.deck.splice(0,2,stale,manual);
  const saved=air.resumeFlight({...flight,draft:"qing1",score:66,misses:[{word:stale,typed:"",tags:[]}]});
  check("无尽续玩更新答案，保留进度和个人题",[air.fly(saved,"qing1 chu5",333).attempt.correct,
    saved.draft,saved.score,saved.misses[0].word.pinyin,saved.deck[1].pinyin],[true,"qing1",66,"qing1 chu5",manual.pinyin]);
  check("旧结算不重判",air.resumeFlight({...flight,active:false}).deck[0].pinyin,stale.pinyin);
  const ts=shenzhen.tokens.map((x,i)=>({...x,id:"item"+i}));
  const last=ts.filter(x=>x.text==="上").at(-1);
  check("只重练路上",wrongDeck(ts,[{itemId:last.id,text:"上",expected:"shang5"}])[0]?.context,"路上");
  for (const id of [-29,-51]) {
    const b=readings.find(b=>b.id===id),cells=f.glyphs(b);
    const at=cells.findIndex(c=>c.text==="会儿"),idx=b.tokens.findIndex(t=>t.text==="会儿");
    check(b.title+" 儿化定位",at>=0&&idx>=0,true);
    const makeMiss=(text,pinyin)=>({text,pinyin,context:cells[at].context,tags:["声调"],typed:"x"});
    const hui=makeMiss("会","hui4"),er=makeMiss("儿","er5");
    const old={...f.newRun(b,cells.length+1),cursor:at+2,missed:2,errors:[hui,er],best:at};
    const resume=run=>f.resumeReadings(f.compactRun(run,cells.length),cells);
    let run=resume(old);
    check(b.title+" 两次错合并为一处",[run.missed,run.errors.length,run.errors[0].text],[1,1,"会儿"]);
    while(run.cursor<cells.length)run=f.flowAnswer(run,cells[run.cursor],cells[run.cursor].pinyin,run.elapsed+1000).flow;
    check(b.title+" 迁移后首答正确率",f.metrics(run).accuracy,"99%");
    const half=resume({...old,cursor:at+1,missed:1,errors:[hui]});
    const again=f.flowAnswer(half,cells[at],"huir1",2000);
    check(b.title+" 未完成儿化重答不重复扣分",[again.mode,again.flow.missed],["retry:flow",1]);
    const perfect=resume({...old,errors:[],missed:0,cursor:at+3,streak:5,best:5});
    check(b.title+" 连对跨过儿化位置",[perfect.streak,perfect.best],[4,4]);
    const otherMiss=resume({...old,errors:[hui],missed:1,cursor:at+3,streak:2,best:at});
    check(b.title+" 儿答对不能让整组算连对",otherMiss.streak,1);
    check(b.title+" 已完成历史不变",resume({...old,cursor:old.total}).total,old.total);
    if(id===-29) for(const [missed,best] of [[[7,11,16,23,32,40,49,63],12],[[7,11,16,23,32,40,49,61,72],10]]) {
      const legacy=cells.map(c=>({...c,review:undefined,pinyin:c.text==="字"?"zi4":c.pinyin}));
      legacy.splice(at,1,hui,er);
      let prior=f.newRun(b,legacy.length);
      const attempts=[];
      for(let i=0;i<75;i++) {
        const answer=typed=>{
          const {flow,...event}=f.flowAnswer(prior,legacy[i],typed,prior.elapsed+100);
          prior=flow;
          attempts.unshift({...event,created_at:flow.updated});
        };
        if(missed.includes(i))answer("");
        answer(legacy[i].pinyin);
      }
      const next=f.compactRun(prior,cells.length,attempts);
      check("重复错字合并后重算最高连对 "+best,[next.best,next.legacyBest,next.missed,next.cursor],[best,undefined,missed.length,74]);
      if(best===10) {
        const partial=f.compactRun(prior,cells.length,attempts.slice(0,10));
        check("记录不足时标明合并前成绩",[partial.best,partial.legacyBest],[10,11]);
      }
    }
    for(const offset of [0,1,2]) {
      const prior={...f.newRun(b,cells.length+1),cursor:at+offset,rev:81};
      const resumed=f.compactRun(prior,cells.length);
      check(b.title+" 连打旧位置 "+offset,[resumed.cursor,resumed.total,resumed.rev],[at+Math.max(0,offset-1),cells.length,81]);
      check(b.title+" 逐题旧位置 "+offset,a.articlePosition(b,{total:b.tokens.length+1,next_index:idx+offset}),idx+Math.max(0,offset-1));
    }
  }
  console.log("共 "+total+" 项，通过 "+(total-fail)+" 项，未过 "+fail+" 项。含针对已知问题的反例，不能换算为软件总体准确率。");
  if(fail)process.exitCode=1;
}finally{await server.close();}
