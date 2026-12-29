import { attemptDay } from "./outcomes";
import { characterBank, phraseBank, wordReading } from "./data";
import { parsePinyin, validateReading, analyzePinyin } from "./pinyin";
import { weaknessLabels, reviewItems, shuffle, matchesTopic } from "./learning";
import { localDay, afterDays } from "./reviewSchedule";
import type { Paper, Snapshot, TrainingItem } from "./types";

export const topics = [...weaknessLabels, "多音字", "听音"];
export const guides = [
  "先读 z，舌尖靠近上齿背。再把舌尖抬到齿龈后方读 zh，注意保持韵母和声调不变。",
  "c 和 ch 都要送气。舌尖靠近上齿背读 c，抬向齿龈后方读 ch，手心放嘴前感受气流。",
  "读 s 时舌尖靠近上齿背，读 sh 时舌尖稍向后抬。让气流持续通过窄缝，比较两种摩擦声。",
  "舌尖都抵住上齿龈。读 n 时气流走鼻腔，读 l 时气流沿舌头两侧流出。",
  "读 an 时舌尖收向上齿龈，读 ang 时舌尖放松、舌根抬起。不要在末尾加一个 g 音。",
  "读 en 时舌尖收向上齿龈，读 eng 时舌根抬向软腭。拉长韵母，留意最后的收音。",
  "都从 i 起音。读 in 时舌尖向上收，读 ing 时保持舌尖放松，抬起舌根收音。",
  "先听同一个音节的不同声调。单念时，一声高平、二声上扬、三声先降再升、四声快降。"
];
const examples = [
  "早zao3找zhao3 在zai4债zhai4 资zi1知zhi1 租zu1猪zhu1 走zou3肘zhou3 赞zan4站zhan4 自zi4志zhi4 造zao4照zhao4",
  "擦ca1插cha1 粗cu1出chu1 草cao3炒chao3 仓cang1昌chang1 村cun1春chun1 猜cai1拆chai1 词ci2池chi2 次ci4翅chi4",
  "四si4是shi4 三san1山shan1 苏su1书shu1 伞san3闪shan3 丝si1诗shi1 搜sou1收shou1 桑sang1商shang1 素su4树shu4",
  "南nan2蓝lan2 脑nao3老lao3 怒nu4路lu4 牛niu2流liu2 年nian2连lian2 泥ni2梨li2 女nv3旅lv3 农nong2龙long2",
  "班ban1帮bang1 山shan1商shang1 反fan3访fang3 蓝lan2狼lang2 蛮man2忙mang2 安an1肮ang1 胆dan3党dang3 盘pan2旁pang2",
  "真zhen1争zheng1 陈chen2城cheng2 盆pen2棚peng2 身shen1生sheng1 根gen1耕geng1 分fen1风feng1 门men2萌meng2 粉fen3讽feng3",
  "金jin1京jing1 林lin2零ling2 新xin1星xing1 亲qin1青qing1 民min2名ming2 贫pin2平ping2 信xin4性xing4 近jin4静jing4",
  "妈ma1麻ma2 马ma3骂ma4 汤tang1糖tang2 塔ta3榻ta4 衣yi1姨yi2 雨yu3玉yu4 花hua1滑hua2 黎li2力li4"
];
export const pairs = examples.map((line, index) => line.split(" ").map(pair =>
  [...pair.matchAll(/(\p{Script=Han})([a-z]+[1-4])/gu)].map(([,text,pinyin]): TrainingItem =>
    ({ id: "pair-" + text, text, pinyin, skill: weaknessLabels[index], kind: "pinyin" }))));
// Only use unambiguous characters for isolated audio. Rotate matching candidates
// so that common characters do not dominate the contrast sets.
const isolated = characterBank.filter(c=>!c.context && /[1-4]$/.test(c.pinyin));
const bySound = new Map<string, TrainingItem[]>();
for (const c of isolated) {
  const bucket = bySound.get(c.pinyin) ?? [];
  bucket.push(c);
  bySound.set(c.pinyin,bucket);
}
pairs.forEach((group,i)=>{
  const seen = new Set(group.map(([a,b])=>a.text+b.text));
  const [left,right] = topics[i].split(" / ");
  const candidates = isolated.flatMap(a=>{
    const py = parsePinyin(a.pinyin)!;
    let target = "";
    if (i<4 && py.initial===left) target = right + py.final + py.tone;
    if (i>=4 && i<7 && py.final.endsWith(left)) target = a.pinyin.slice(0,-1)+"g"+py.tone;
    if (i===7) target = a.pinyin.slice(0,-1)+(py.tone%4+1);
    return (bySound.get(target) ?? []).map(b=>[a,b]);
  });
  const taken = new Set(group.flat().map(c=>c.text));
  for (const diverse of [true,false]) {
    for (const [a,b] of candidates) {
      if (group.length>=40) break;
      if (seen.has(a.text+b.text) || seen.has(b.text+a.text) || (diverse && (taken.has(a.text)||taken.has(b.text)))) continue;
      group.push([a,b].map(c=>({ ...c, kind:"pinyin" as const, skill:topics[i] })));
      seen.add(a.text+b.text);
      taken.add(a.text); taken.add(b.text);
    }
  }
});
export function pairDeck(index: number, listen: boolean, block: number): TrainingItem[] {
  return shuffle(pairs[index].slice(block*8,block*8+8)).flatMap(pair => shuffle(pair).map(item => listen
    ? { ...item, kind: "contrast" as const, choices: shuffle(pair.map(i => i.pinyin)) } : item));
}

export const listeningBank: TrainingItem[] = [
 ['早晨','zao3 chen2'],['招手','zhao1 shou3'],['草原','cao3 yuan2'],['超市','chao1 shi4'],
 ['森林','sen1 lin2'],['声音','sheng1 yin1'],['牛奶','niu2 nai3'],['流量','liu2 liang4'],
 ['蓝天','lan2 tian1'],['南方','nan2 fang1'],['山林','shan1 lin2'],['商场','shang1 chang3'],
 ['真诚','zhen1 cheng2'],['争论','zheng1 lun4'],['金银','jin1 yin2'],['经营','jing1 ying2'],
 ['春天','chun1 tian1'],['城市','cheng2 shi4'],['清晨','qing1 chen2'],['星空','xing1 kong1'],
 ['飞机','fei1 ji1'],['河流','he2 liu2'],['海浪','hai3 lang4'],['道路','dao4 lu4'],
 ['阳光','yang2 guang1'],['雨伞','yu3 san3'],['绿色','lv4 se4'],['旅行','lv3 xing2']
].map(([text,pinyin]) => ({ id: 'listen-' + text!, text: text!, pinyin: wordReading(text!,pinyin!), note: '听音基础词' }));
for (const text of ["早上","晚上","朋友","知识"]) {
  const item=phraseBank.find(w=>w.text===text)!;
  listeningBank.push({...item,id:"listen-"+text,note:"听音 · 轻声"});
}
const audioSeen = new Set(listeningBank.map(item=>item.text));
for (const word of phraseBank) {
  if (listeningBank.length >= 120) break;
  if (word.text.length !== 2 || ["知道","知识","朋友","清楚","地方","起来","学生","关系","出来","这里","这样","自己","这些","组织"].includes(word.text) || word.note?.includes("多音字") || /[一不]/.test(word.text) || /5|3 3|3 \w+3/.test(word.pinyin) || audioSeen.has(word.text)) continue;
  audioSeen.add(word.text);
  listeningBank.push({...word,id:"listen-"+word.text,note:"听音常用词"});
}

export function makePaper(audio: boolean, previous?: Paper): Paper {
  const used = new Set<string>();
  const old = new Set(previous?.items.map(i => i.text));
  const items: TrainingItem[] = [];
  function take(pool: TrainingItem[], n: number, skill: string, kind: TrainingItem["kind"]) {
    const order = shuffle(pool).sort((a,b) => Number(old.has(a.text)) - Number(old.has(b.text)));
    for (const item of order) {
      if (used.has(item.text)) continue;
      used.add(item.text);
      items.push({ ...item, note: undefined, skill, kind });
      if (!--n) break;
    }
  }
  const counts = [4,3,3,5,4,3,3,10];
  counts.forEach((count,i) => {
    if (i === 7) {
      const pool = characterBank.slice(0,1100).filter(c => !c.context);
      [2,3,3,2].forEach((n,tone)=>take(pool.filter(c=>c.pinyin.endsWith(String(tone+1))),n,topics[i],"pinyin"));
    } else {
      const sides = shuffle([0,1]);
      const [a,b] = sides.map(side=>pairs[i].map(pair=>pair[side]));
      take(a,Math.ceil(count/2),topics[i],"pinyin");
      take(b,Math.floor(count/2),topics[i],"pinyin");
    }
  });
  take(phraseBank.filter(w=>w.note?.includes("多音字") && w.text.length===2),5,"多音字","words");
  const written = shuffle(items);
  if (audio) take(listeningBank,10,"听音","listening");
  return { id: crypto.randomUUID(), day: localDay(), items: [...written,...items.slice(written.length)], results: [] };
}

export function writtenReport(paper: Paper): Paper {
  return { ...paper, items:paper.items.slice(0,40), results:paper.results.slice(0,40), answers:paper.answers?.slice(0,40) };
}

export function report(paper: Paper) {
  return topics.map(skill=>{
    const values = paper.results.filter((_,i)=>paper.items[i].skill === skill);
    return {skill, count: values.length, right: values.filter(Boolean).length};
  }).filter(row=>row.count);
}

export function profile(snapshot: Snapshot) {
  const rows = topics.map(skill=>({skill, count:0, right:0, prior:0, priorRight:0}));
  const today = localDay(), week = afterDays(today,-6), start = afterDays(week,-7);
  for (const a of snapshot.recent) {
    const day = attemptDay(a);
    if (day < start || day > today || a.mode.startsWith("retry:") || a.tags.includes("未及时作答")) continue;
    const recent = day >= week;
    const add = (i:number, correct:boolean) => {
      const row = rows[i];
      if (recent) { row.count++; row.right += Number(correct); }
      else { row.prior++; row.priorRight += Number(correct); }
    };
    const plain=a.mode.startsWith("plain:");
    const skipped = a.tags.includes("主动跳过") || a.tags.includes("非独立作答");
    if (["listening","contrast","assessment_audio"].includes(a.mode)) {
      add(9, a.correct);
      continue;
    }
    // Whole-question scores are historical facts, even after a parser update.
    if (!plain && polyWords.has(a.item_text)) add(8, a.correct);
    const answer = analyzePinyin(a.expected, a.typed,plain);
    // Missing boundaries cannot be attributed to specific initials, finals or tones.
    if (skipped || answer.actual.length!==answer.expected.length) continue;
    answer.expected.forEach((syllable,idx)=>{
      const expected = parsePinyin(syllable);
      if (!expected) return;
      const actual = parsePinyin(answer.actual[idx] ?? "");
      if (!actual) return;
      for (let i=0;i<7;i++) {
        const sounds = topics[i].split(" / ");
        if (i<4 && sounds.includes(expected.initial)) add(i, expected.initial===actual?.initial);
        if (i>=4 && sounds.some(s=>expected.final.endsWith(s))) add(i,expected.final===actual?.final);
      }
      if(!plain) add(7, expected.tone===actual?.tone);
    });
  }
  return rows;
}
const polyWords = new Set(phraseBank.filter(w=>w.note?.includes("多音字")).map(w=>w.text));
export function weakSkills(snapshot: Snapshot) {
  // 测评的首答已计入分项统计，避免将整题错误重复算到其他音节维度。
  return profile(snapshot).map(row=>{
    const need = (row.count - row.right) / (row.count + 4);
    return { ...row, need };
  }).sort((a,b)=>b.need-a.need);
}

export function dailyPlan(snapshot: Snapshot, target: number, words: TrainingItem[], audio: boolean) {
  const remaining = Math.max(0,target-snapshot.today_count);
  if (!remaining) return [];
  const items: TrainingItem[] = [];
  const used = new Set<string>();
  const seen = new Set(snapshot.recent.map(a=>a.item_text));
  function take(pool: TrainingItem[], n: number, skill:string, kind:TrainingItem["kind"]) {
    for (const item of pool) {
      if (items.length>=remaining || n<=0) break;
      if (used.has(item.text) || validateReading(item.text, item.pinyin)) continue;
      used.add(item.text);
      items.push({...item,kind,skill});
      n--;
    }
  }
  const due = reviewItems(snapshot.mistakes).filter(item=>item.due).map(item=>({
    id:item.key, text:item.text, pinyin:item.expected, context:item.context || characterBank.find(c=>c.text===item.text && c.pinyin===item.expected)?.context
  }));
  take(due,Math.ceil(remaining*0.5),"到期复习","review");
  const ranking = weakSkills(snapshot);
  const weak = ranking.filter(r=>r.need>0 && r.skill!=="听音").slice(0,2);
  const topicsToday = weak.length ? weak.map(r=>r.skill) : [topics[Math.floor(Date.parse(localDay())/86400000)%7]];
  for (const topic of topicsToday) {
    const pool = topic==="多音字" ? words.filter(w=>polyWords.has(w.text)) :
      topic==="声调" ? characterBank.slice(0,1000) : characterBank.filter(c=>matchesTopic(c,topic));
    take(shuffle(pool).sort((a,b)=>Number(seen.has(a.text))-Number(seen.has(b.text))),
      Math.ceil(remaining*0.3/topicsToday.length),topic,topic==="多音字"?"words":"pinyin");
  }
  if (audio) take(shuffle(listeningBank).sort((a,b)=>Number(seen.has(a.text))-Number(seen.has(b.text))),Math.round(remaining*(ranking[0].skill==="听音" ? 0.3 : 0.15)),"听音","listening");
  const fresh = shuffle(words.filter(w=>!seen.has(w.text))).sort((a,b)=>Number(!a.note?.startsWith("基础"))-Number(!b.note?.startsWith("基础")));
  take(fresh.filter(w=>w.id.startsWith("custom-")),1,"我的生词","words");
  take(fresh,remaining,"近期未练词","words");
  take(shuffle(words),remaining,"词语巩固","words");
  return items;
}
