import { phraseBank, refreshGameWord } from "./data";
import { analyzePinyin, validateReading } from "./pinyin";
import { shuffle } from "./learning";
import { personalWords } from "./survival";
import { localDay } from "./reviewSchedule";
import type { AttemptInput, Mistake, TrainingItem } from "./types";

export type Route="calm"|"storm";
type Miss={word:TrainingItem;typed:string;tags:string[]};
type Log={id:string;day:string;turns:number;score:number;best:number;right:number;active:false;landed:boolean};
export type Flight={
  id:string; rev:number; day:string; active:boolean; turns:number; score:number; best:number;
  right:number; combo:number; lives:number; shield:boolean; paint:number;
  deck:TrainingItem[]; recent:string[]; route:Route; leg:number;
  elapsed:number; draft:string; misses:Miss[]; feedback?:Miss; result?:Log; banner:string;
};
export type FlightRecord=Flight|Log;
const bank=phraseBank.filter(w=>w.text.length>=2 && w.text.length<=4 && !validateReading(w.text,w.pinyin));
const pools=["基础","进阶","拓展"].map(l=>bank.filter(w=>w.note?.startsWith(l)));
export const legSize=6;
export function resumeFlight(f:Flight):Flight {
  if(!f.active) return f;
  const cursor=f.turns-(f.leg-1)*legSize;
  const refresh=(m:Miss)=>({...m,word:refreshGameWord(m.word)});
  return {...f,deck:f.deck.map((word,i)=>i<cursor ? word : refreshGameWord(word)),
    misses:f.misses.map(refresh),feedback:f.feedback && refresh(f.feedback)};
}
export const fork=(f:Flight)=>f.turns===f.leg*legSize;
export const currentWord=(f:Flight)=>f.deck[f.turns%legSize];
export function timeLimit(f:Flight){
  const extra=Math.max(0,currentWord(f).text.length-2)*4;
  return 1000*(Math.max(9,21-f.leg)-(f.route==="storm"?4:0)+extra);
}
function nextDeck(leg:number,avoid:string[],mistakes:Mistake[]){
  const used=new Set(avoid);
  const deck:TrainingItem[]=[];
  const weak=shuffle(personalWords(mistakes).filter(w=>w.text.length>=2 && !used.has(w.text))).slice(0,leg===1?1:2);
  const tier=leg<3?0:leg<6?1:2;
  const add=(w:TrainingItem)=>{
    if(used.has(w.text) || deck.length===legSize) return;
    used.add(w.text);
    deck.push({id:w.id,text:w.text,pinyin:w.pinyin,focus:w.focus,context:w.context});
  };
  weak.forEach(add);
  for(const w of shuffle(pools[tier])){
    add(w);
    if(deck.length===legSize) break;
  }
  for(const w of bank){
    if(deck.length===legSize) break;
    add(w);
  }
  if(deck.length!==legSize) throw Error("词库不足，未能生成下一段航程。");
  return shuffle(deck);
}
export function launch(mistakes:Mistake[],paint:number):Flight {
  return {id:crypto.randomUUID(),rev:0,day:localDay(),active:true,turns:0,score:0,best:0,
    right:0,combo:0,lives:3,shield:false,paint,deck:nextDeck(1,[],mistakes),recent:[],
    route:"calm",leg:1,elapsed:0,draft:"",misses:[],banner:"输入带声调的拼音，按 Enter 提交。"};
}
export function steer(f:Flight,route:Route,mistakes:Mistake[]):Flight {
  if(!f.active||!fork(f)||f.feedback) throw Error("尚未到达航线选择点");
  const recent=[...f.recent,...f.deck.map(w=>w.text)].slice(-36);
  return {...f,rev:f.rev+1,route,leg:f.leg+1,recent,deck:nextDeck(f.leg+1,recent,mistakes),
    lives:route==="calm"?Math.min(3,f.lives+1):f.lives,
    banner:route==="calm"?"平流线 · 稳住节奏":"风暴线 · 每题少 4 秒，本段得分翻倍"};
}
export function land(f:Flight,landed=true):Flight {
  return {...f,active:false,rev:f.rev+Number(landed),result:{id:f.id,day:localDay(),turns:f.turns,score:f.score,
    best:f.best,right:f.right,landed,active:false}};
}
export function fly(f:Flight,raw:string,elapsed:number){
  if(!f.active||fork(f)||f.feedback) throw Error("当前不能作答");
  const word=currentWord(f);
  const typed=raw.trim();
  const timeout=elapsed>=timeLimit(f);
  const result=analyzePinyin(word.pinyin,typed);
  const correct=!timeout && result.correct;
  const tags=timeout?["未及时作答",...result.tags.filter(()=>!!typed)]:typed?result.tags:["主动跳过"];
  const combo=correct?f.combo+1:0;
  const shielded=!correct&&f.shield;
  const lives=f.lives-Number(!correct&&!shielded);
  const shield=correct && (f.shield || combo%5===0);
  const points=correct?(100+Math.min(10,combo-1)*10)*(f.route==="storm"?2:1):0;
  const feedback=correct?undefined:{word,typed,tags};
  let next:Flight={...f,rev:f.rev+1,turns:f.turns+1,score:f.score+points,combo,best:Math.max(f.best,combo),
    right:f.right+Number(correct),lives,shield,elapsed:0,draft:"",feedback,
    misses:feedback?[feedback,...f.misses.filter(m=>m.word.text!==word.text)].slice(0,40):f.misses,
    banner:correct?"+"+points+" 分　"+word.text+" · "+word.pinyin+(shield&&!f.shield?"　获得护盾":""):
      (shielded?"护盾挡住了这次失误":"耐久 −1")};
  if(!lives) next=land(next,false);
  const attempt:AttemptInput={event_id:"endless:"+crypto.randomUUID(),mode:"endless",item_text:word.text,
    expected:word.pinyin,context:word.context,typed,correct,tags,elapsed_ms:Math.round(Math.min(timeLimit(f),elapsed)),endless:next};
  return {next,attempt};
}
