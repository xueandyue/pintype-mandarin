import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "vite";

const server=await createServer({
  configFile:false, server:{middlewareMode:true,hmr:false,watch:null}, optimizeDeps:{noDiscovery:true}
});
try {
  const load=name=>server.ssrLoadModule("/src/"+name+".ts");
  const {phraseBank,characterBank,corePhrases,neutralPractice}=await load("data");
  const {makeArticleTokens,readingBank}=await load("articles");
  const {analyzePinyin,validateReading,validateEntry}=await load("pinyin");
  const {glyphs,flowAnswer,marked,newRun,resumeReadings}=await load("flow");
  const {stages}=await load("listening");
  const {arcadeWords}=await load("arcadeWords");
  const {preparePool}=await load("arcadeEngine");
  const {partitionMistakes}=await load("practiceReadings");
  const {suggest}=await load("library");
  const sounds=(text,words=[])=>makeArticleTokens(text,words).map(t=>t.pinyin).join(" ");
  const words=new Map(phraseBank.map(w=>[w.text,w.pinyin]));
  assert.equal(words.size,phraseBank.length);
  // Independent examples: agreement between two consumers of a bad dictionary is insufficient.
  const examples={
    "早上":"zao3 shang5","晚上":"wan3 shang5","上午":"shang4 wu3","上班":"shang4 ban1",
    "晚上上课":"wan3 shang5 shang4 ke4","朋友":"peng2 you5","知识":"zhi1 shi5",
    "学生":"xue2 sheng5","老师":"lao3 shi1","男子和女子":"nan2 zi3 he2 nv3 zi3",
    "孩子":"hai2 zi5","妻子":"qi1 zi5","行李":"xing2 li5","清楚":"qing1 chu5",
    "刨子":"bao4 zi5","故事":"gu4 shi5","行头":"xing2 tou5","薄荷":"bo4 he5","舒服":"shu1 fu5",
    "舍不得":"she3 bu5 de5","靠得住":"kao4 de5 zhu4","来得及":"lai2 de5 ji2",
    "衣服":"yi1 fu5","闺女":"gui1 nv5","片子":"pian1 zi5","啰唆":"luo1 suo5","钥匙":"yao4 shi5","月亮":"yue4 liang5",
    "我买东西":"wo3 mai3 dong1 xi5","东西南北":"dong1 xi1 nan2 bei3",
    "找东西方便多了":"zhao3 dong1 xi5 fang1 bian4 duo1 le5",
    "气候温和":"qi4 hou4 wen1 he2","屋里很温和":"wu1 li3 hen3 wen1 huo5",
    "他得了奖":"ta1 de2 le5 jiang3","我得了九十分":"wo3 de2 le5 jiu3 shi2 fen1",
    "同学得了奖":"tong2 xue2 de2 le5 jiang3","同学得了第一名":"tong2 xue2 de2 le5 di4 yi1 ming2",
    "同学得了重感冒":"tong2 xue2 de2 le5 zhong4 gan3 mao4","学得了":"xue2 de5 liao3",
    "水温和天气有关":"shui3 wen1 he2 tian1 qi4 you3 guan1","水温和水压都很稳定":"shui3 wen1 he2 shui3 ya1 dou1 hen3 wen3 ding4",
    "这水温和着呢":"zhe4 shui3 wen1 huo5 zhe5 ne5","水温和了":"shui3 wen1 huo5 le5",
    "有只想飞的小鸟":"you3 zhi1 xiang3 fei1 de5 xiao3 niao3","有只带斑点的小狗":"you3 zhi1 dai4 ban1 dian3 de5 xiao3 gou3",
    "我只想喝水":"wo3 zhi3 xiang3 he1 shui3","我只看到一只鸟":"wo3 zhi3 kan4 dao4 yi1 zhi1 niao3",
    "我只带了一只猫":"wo3 zhi3 dai4 le5 yi1 zhi1 mao1","有只看门狗":"you3 zhi1 kan1 men2 gou3",
    "有只想回家的人":"you3 zhi3 xiang3 hui2 jia1 de5 ren2","这水温和不烫":"zhe4 shui3 wen1 huo5 bu4 tang4",
    "水温和海拔有关":"shui3 wen1 he2 hai3 ba2 you3 guan1",
    "他后来得了奖":"ta1 hou4 lai2 de2 le5 jiang3","他得了结石":"ta1 de2 le5 jie2 shi2",
    "我得了结此事":"wo3 dei3 liao3 jie2 ci3 shi4","我们得过且过":"wo3 men5 de2 guo4 qie3 guo4",
    "他得了重感冒":"ta1 de2 le5 zhong4 gan3 mao4","我今天得了第一名":"wo3 jin1 tian1 de2 le5 di4 yi1 ming2",
    "他得过奖":"ta1 de2 guo5 jiang3","我得了解情况":"wo3 dei3 liao3 jie3 qing2 kuang4",
    "我得分清是非":"wo3 dei3 fen1 qing1 shi4 fei1","我得分很高":"wo3 de2 fen1 hen3 gao1",
    "这道题我答得了":"zhe4 dao4 ti2 wo3 da2 de5 liao3",
    "吃得了苦":"chi1 de5 liao3 ku3","他得去上课":"ta1 dei3 qu4 shang4 ke4",
    "性格非常温和":"xing4 ge2 fei1 chang2 wen1 he2","态度十分温和":"tai4 du4 shi2 fen1 wen1 he2",
    "这位老师性格很温和":"zhe4 wei4 lao3 shi1 xing4 ge2 hen3 wen1 he2",
    "一个温和的人":"yi1 ge4 wen1 he2 de5 ren2","温和地说":"wen1 he2 de5 shuo1",
    "天气很温和":"tian1 qi4 hen3 wen1 he2","屋里特别温和":"wu1 li3 te4 bie2 wen1 huo5",
    "这碗粥还温和着呢":"zhe4 wan3 zhou1 hai2 wen1 huo5 zhe5 ne5",
    "他的语气很温和":"ta1 de5 yu3 qi4 hen3 wen1 he2","水温和气温":"shui3 wen1 he2 qi4 wen1",
    "我得过马路":"wo3 dei3 guo4 ma3 lu4","我还得分两次还钱":"wo3 hai2 dei3 fen1 liang3 ci4 huan2 qian2",
    "粗心大意":"cu1 xin1 da4 yi5","文章大意":"wen2 zhang1 da4 yi4",
    "好地方":"hao3 di4 fang5","地方政府":"di4 fang1 zheng4 fu3",
    "地道战":"di4 dao4 zhan4","地道的家乡菜":"di4 dao5 de5 jia1 xiang1 cai4",
    "地铁开通了":"di4 tie3 kai1 tong1 le5","思想开通":"si1 xiang3 kai1 tong5",
    "银行行长":"yin2 hang2 hang2 zhang3","这行字行不行":"zhe4 hang2 zi4 xing2 bu4 xing2",
    "我家长年住在这里":"wo3 jia1 chang2 nian2 zhu4 zai4 zhe4 li3",
    "孩子长大了":"hai2 zi5 zhang3 da4 le5","长江很长":"chang2 jiang1 hen3 chang2",
    "重庆的重量":"chong2 qing4 de5 zhong4 liang4","重新开始":"chong2 xin1 kai1 shi3",
    "音乐让人快乐":"yin1 yue4 rang4 ren2 kuai4 le4",
    "还钱，还要还书":"huan2 qian2 hai2 yao4 huan2 shu1",
    "老师教学生学习":"lao3 shi1 jiao1 xue2 sheng5 xue2 xi2","教学楼":"jiao4 xue2 lou2",
    "你得跑得快才能得到奖励":"ni3 dei3 pao3 de5 kuai4 cai2 neng2 de2 dao4 jiang3 li4",
    "着急地看着我":"zhao2 ji2 de5 kan4 zhe5 wo3","睡着了":"shui4 zhao2 le5",
    "他把种子种在地里":"ta1 ba3 zhong3 zi5 zhong4 zai4 di4 li3",
    "她背着书包":"ta1 bei1 zhe5 shu1 bao1","他在背书":"ta1 zai4 bei4 shu1",
    "文件夹":"wen2 jian4 jia1","坚持不懈":"jian1 chi2 bu4 xie4",
    "理发店":"li3 fa4 dian4","洗发水":"xi3 fa4 shui3","头发":"tou2 fa5","发现":"fa1 xian4",
    "把子弹放好":"ba3 zi3 dan4 fang4 hao3","我有点心事":"wo3 you3 dian3 xin1 shi4",
    "吃点心":"chi1 dian3 xin5","温和的天气":"wen1 he2 de5 tian1 qi4",
    "一种子弹":"yi1 zhong3 zi3 dan4","早上学拼音":"zao3 shang5 xue2 pin1 yin1",
    "早上上班":"zao3 shang5 shang4 ban1","上课":"shang4 ke4",
    "逮捕":"dai4 bu3","喧嚣":"xuan1 xiao1","辗转":"zhan3 zhuan3",
  };
  for(const [text,expected] of Object.entries(examples)) {
    assert.equal(sounds(text),expected,text);
    if(words.has(text)) assert.equal(words.get(text),expected,text);
  }
  // Inspect the target in both article exercises and continuous typing, without
  // depending on unrelated syllables or on a specific grouping of other words.
  const cases=[
    ['只','zhi3',['这只会打乱我的安排','这只会破坏原来的计划','这只有一张新的桌子','这只有一扇小小的门']],
    ['只','zhi3 zhi1',['这只有一只可爱的猫']],
    ['只','zhi1',['这只会使用工具的乌鸦','上周一只会唱歌的鸟飞走了','那只会飞的老鹰','有只想飞的老鹰','他养了只带斑点的蜥蜴','那只会唱歌的百灵鸟']],
    ['只','zhi3',['我只喝水','我只吃水果','他只说了一句话','我只听音乐','我只喜欢你','我只认识他','她只用了五分钟','只接受现金','这只是猜测','他只有我一个朋友']],
    ['只','zhi3',['周一只开半天门','周二只喝水','我星期一只上半天班','我周一只想休息','初一只看书','礼拜三只营业半天','这只说明一个问题','这只代表我的意见','这只需要一分钟','这只是我的看法','这只会让情况更糟','那只是他的朋友','这只有一个答案','这只能说明问题','只是我的观点']],
    ['只','zhi3',['这只有一个正确的答案','这只会增加你的负担','这只会带来新的问题','上周一只开半天门','我上周一只喝水']],
    ['只','zhi1',['上周一只猫跑了','上周一只小猫跑进家里','那只有翅膀的鸟','这只会唱歌的鸟']],
    ['只','zhi1 zhi1',['一只猫和一只狗']],
    ['只','zhi1',['第一只小猫','这只想飞的小鸟','那只带斑点的小狗','这只会唱歌的鸟','这只小猫','这只鸟','那只手表','这只花猫','那只花蝴蝶']],
    ['和','he2',['水温和 pH 值有关','水温和pH值有关','水温和PH值都很重要','水温和 气温','水温和 CO₂ 浓度','水温和20℃相差不大']],
    ['和','huo5',['这水温和极了','这水温和多了','水温和一些','水温和得很']],
    ['只','zhi3 zhi1',['我只买了一只猫','我只吃了一只苹果','我只需要一只笔']],
    ['只','zhi1',['有只想飞的鸽子','有只想飞的小麻雀','有只想飞的金丝雀','有只带花纹的蝴蝶','那只小猫','三只小狗','船只','他买了只手表','我养了只猫','那只有斑点的猫']],
    ['长','zhang3',['长高','他想长高','他正在长高','孩子长高很多','孩子长高了','校长高兴','队长高声说']],
    ['长','chang2',['长短','这条河很长','长期','长高比']],
    ['和','he2',['水温和空气温度','水温和空气温度相差很大','水温和室外温度相差很大','水温和酸碱度需要测量','水温和溶氧量','气候温和']],
    ['和','huo5',['屋里很温和','这水温和不烫','水温和了','这碗粥还温和着呢']],
    ['点儿','dianr3',['给我一点儿时间','我有一点儿时间','一点儿也不']],
    ['会儿','huir4',['等一会儿时间','一会儿时间就到了','这会儿时间','一会儿见']],
    ['儿','er2',['儿时的记忆','女儿','儿子','儿童','一会儿子就回来了']]
  ];
  for(const [target,expected,samples] of cases) for(const content of samples) {
    const tokens=makeArticleTokens(content);
    const cells=glyphs({content,tokens});
    assert.equal(cells.filter(c=>c.text===target).map(c=>c.pinyin).join(' '),expected,content);
    assert.equal(tokens.map(t=>t.pinyin).join(' '),cells.map(c=>c.pinyin).join(' '),content);
  }
  assert.deepEqual(makeArticleTokens('水温和空气温度').map(t=>t.text),['水温','和','空气','温度']);
  assert.equal(sounds('水温和空气温度',[{word:'温和',pinyin:'wen1 huo5'}]),'shui3 wen1 huo5 kong1 qi4 wen1 du4');
  assert.equal(sounds('一点儿时间',[{word:'点儿',pinyin:'dian3 er2'}]),'yi1 dian3 er2 shi2 jian1');
  assert.deepEqual(makeArticleTokens('那只有翅膀的鸟').slice(0,3).map(t=>t.text),['那','只','有']);
  assert.equal(makeArticleTokens('这只有一个正确的答案')[1].text,'只有');
  assert.equal(makeArticleTokens('那只有翅膀的鸟',[{word:'只有',pinyin:'zhi3 you3'}])[1].pinyin,'zhi3 you3');
  const entries=neutralPractice.map(w=>w.text+" "+w.pinyin).sort();
  assert.equal(new Set(entries).size,594);
  assert.equal(new Set(neutralPractice.map(w=>w.text)).size,591);
  // Change this baseline only after independently checking the edited entries.
  assert.equal(createHash("sha256").update(entries.join("\n")).digest("hex"),
    "92ad56ba5470914f740ea52986b144e048572a1e506542b40debe1a3f988fa88","必读轻声词表变更，请复核");
  for(const w of neutralPractice) {
    assert.equal(validateReading(w.text,w.pinyin),null,w.text);
    assert.ok(w.pinyin.includes("5"),w.text);
    assert.ok(analyzePinyin(w.pinyin,w.pinyin.replaceAll("5","0")).correct,w.text);
    assert.ok(!analyzePinyin(w.pinyin,w.pinyin.replace("5","4")).correct,w.text);
  }
  for(const w of [...characterBank,...phraseBank,...neutralPractice].filter(x=>x.context)) {
    const start=w.context.indexOf(w.text);
    assert.ok(start>=0,w.text);
    assert.equal(sounds(w.context).split(" ").slice(start,start+w.text.length).join(" "),w.pinyin,w.context);
  }
  for(const w of [...corePhrases,...arcadeWords,...stages.flatMap(s=>s.items)]) {
    assert.equal(sounds(w.text),w.pinyin,w.text);
  }
  for(const text of ["早上","晚上","朋友","知识"]) {
    assert.equal(stages[1].items.find(w=>w.text===text)?.pinyin,examples[text]);
    const old={text,id:"weak-"+text,pinyin:examples[text].replace("5","4"),focus:true,note:"声调"};
    assert.equal(preparePool([old],"boss",2)[0].pinyin,examples[text]);
  }
  for(const [context,pinyin] of [["早上","shang5"],["上班","shang4"],["行李","li5"]]) {
    const weak={text:context==="上班"?"上":context[1],context,pinyin,id:"weak",focus:true,note:"声调"};
    const [item]=preparePool([weak],"boss",2);
    assert.equal(item.pinyin,pinyin);
    assert.equal(item.context,context);
  }
  const bankError={id:"weak-bank",text:"行",context:"银【行】行长",pinyin:"hang2",note:"声调",focus:true};
  assert.equal(preparePool([bankError],"boss",2)[0].context,bankError.context);
  assert.equal(suggest("早上",[]),"zao3 shang5");
  assert.equal(validateEntry("早上","zǎo shang"),null);
  assert.equal(sounds("早上好",[{word:"早上",pinyin:"zao3 shang4"}]),"zao3 shang4 hao3");
  assert.equal(sounds("性格很温和",[{word:"温和",pinyin:"wen1 huo5"}]),"xing4 ge2 hen3 wen1 huo5");
  assert.equal(sounds("他得了奖",[{word:"得",pinyin:"dei3"}]),"ta1 dei3 le5 jiang3");
  const bank=readingBank();
  assert.equal(bank.length,60);
  assert.equal(bank.reduce((n,a)=>n+a.tokens.length,0),4439);
  for(const article of bank) {
    const cells=glyphs(article);
    assert.equal(cells.map(g=>g.pinyin).join(" "),sounds(article.content),article.title);
    for(const t of article.tokens) assert.equal(t.sentence.slice(t.start,t.end),t.text);
  }
  const article=bank.find(a=>a.title==="深圳的一天"),cells=glyphs(article);
  assert.equal(cells.length,34);
  assert.deepEqual(cells.filter(c=>c.text==="上").map(c=>[c.review,c.pinyin]),
    [["早上","shang5"],["上班","shang4"],["路上","shang5"]]);
  const run={...newRun(article,34),cursor:14},cell=cells[14];
  assert.equal(marked(cell.pinyin),"shang");
  for(const typed of ["shang","shang0","shang5"]) {
    const answer=flowAnswer(run,cell,typed,100);
    assert.equal(answer.correct,true);
    assert.equal(answer.flow.cursor,15);
    assert.equal(answer.flow.errors.length,0);
  }
  const error=flowAnswer(run,cell,"shang4",100);
  assert.equal(error.correct,false);
  assert.equal(error.flow.cursor,14);
  assert.equal(error.context,"早上");
  assert.equal(flowAnswer(error.flow,cell,"shang5",200).mode,"retry:flow");
  const stale={...error.flow.errors[0],context:cell.context,pinyin:"shang4"};
  const oldRun={...error.flow,errors:[stale],correcting:stale};
  const resumed=resumeReadings(oldRun,cells);
  assert.equal(resumed.correcting.pinyin,"shang5");
  assert.equal(resumed.errors[0].pinyin,"shang5");
  assert.equal(oldRun.correcting.pinyin,"shang4");
  const mistakes=[{item_text:"早上",expected:"zao3 shang4"},{item_text:"上",expected:"shang4",context:cell.context},
    {item_text:"上",expected:"shang4",context:"上班"},{item_text:"上",expected:"shang5",context:"早上"}];
  assert.deepEqual(partitionMistakes({words:[],articles:[],mistakes}).active,mistakes.slice(2));
  assert.equal(partitionMistakes({words:[{word:"早上",pinyin:"zao3 shang4"}],articles:[],mistakes}).active.length,3);
  console.log("必读轻声 594 项、语境对照",Object.keys(examples).length,"项、60 篇文章及听写、游戏、旧版续练检查通过");
} finally {
  await server.close();
}
