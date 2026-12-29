import { contextWindow } from "./articles";
import { characterBank, phraseBank, refreshGameWord } from "./data";
import { matchesTopic, reviewItems, shuffle, weakTopic } from "./learning";
import { analyzePinyin, canonicalPinyin, validateReading } from "./pinyin";
import { localDay } from "./reviewSchedule";
import type { AttemptInput, Mistake, TrainingItem } from "./types";

export const stations = ["松林站", "月湾站", "云桥站", "星海站"];
export const routes = { daily: "每日专列", personal: "错词专列" };
export type Route = keyof typeof routes;
export type Supply = "heart" | "shield" | "double";
export const size = 5;
export const total = stations.length * size;
type Miss = { item: TrainingItem; typed: string; tags: string[]; due: number; recovered?: boolean };
type Feedback = { item: TrainingItem; typed: string; tags: string[]; blocked: boolean; echo: boolean };
// Legacy saves have no revision and are treated as revision zero.
type Revision = { rev?: number; answerId?: string };
export type Ticket = Revision & {
  id: string; route: Route; timed: boolean; day: string; score: number; best: number;
  cursor: number; right: number; recovered: number; won: boolean; abandoned: boolean;
};
export type Trip = Revision & {
  id: string; route: Route; timed: boolean; day: string; active: boolean; deck: TrainingItem[];
  cursor: number; right: number; combo: number; best: number; score: number; lives: number;
  shield: boolean; double: boolean; draft?: string; elapsed: number; turns: number; supplied: number;
  misses: Miss[]; feedback?: Feedback; banner: string; summary?: Ticket;
};

export function resumeTrip(trip:Trip):Trip {
  if(!trip.active) return trip;
  return {...trip,
    deck:trip.deck.map((item,i)=>i<trip.cursor ? item : refreshGameWord(item)),
    misses:trip.misses.map(m=>({...m,item:refreshGameWord(m.item)})),
    feedback:trip.feedback && {...trip.feedback,item:refreshGameWord(trip.feedback.item)}};
}

const bank = phraseBank.filter(w=>w.text.length>=2 && w.text.length<=4 && !validateReading(w.text,w.pinyin));
const asWord = (w: TrainingItem):TrainingItem=>({id:w.id,text:w.text,pinyin:w.pinyin,context:w.context});

// A stable permutation keeps the daily route identical across replays that day.
function timetable(day:string) {
  let n = Number(day.replaceAll("-",""));
  const deck = [...bank];
  for(let i=deck.length-1;i>0;i--) {
    n = (Math.imul(n,1664525)+1013904223)>>>0;
    const j = Math.floor(n/4294967296*(i+1));
    [deck[i],deck[j]] = [deck[j],deck[i]];
  }
  return deck;
}

export function personalWords(mistakes:Mistake[]) {
  const found = new Map<string,TrainingItem>();
  for(const m of reviewItems(mistakes)) {
    const context=m.context || (m.text.length===1 ? characterBank.find(c=>c.text===m.text && c.pinyin===m.expected)?.context : undefined);
    if(found.has(m.text) || m.text.length>4 || (m.text.length===1 && !context && !characterBank.some(c=>c.text===m.text && c.pinyin===m.expected)) ||
       validateReading(m.text,m.expected)) continue;
    found.set(m.text,{id:m.key,text:m.text,pinyin:canonicalPinyin(m.expected),focus:true,context:context && contextWindow(context,m.text,96)});
  }
  return [...found.values()];
}

export function timetableFor(route:Route, day:string, mistakes:Mistake[]) {
  const personal = route==="personal" ? personalWords(mistakes) : [];
  const topic = route==="personal" ? weakTopic(mistakes) : null;
  const pool = route==="daily" ? timetable(day) : shuffle(bank);
  const personalSet=shuffle(personal.slice(0,40)).slice(0,total);
  const reserved=new Set(personalSet.map(w=>w.text));
  const chosen:TrainingItem[]=[];
  const used=new Set<string>();
  const take=(words:TrainingItem[],limit:number)=>{
    for(const w of words) {
      if(limit<=0 || chosen.length>=total) break;
      if(used.has(w.text) || (!w.focus && reserved.has(w.text))) continue;
      chosen.push(w.focus ? w : asWord(w));
      used.add(w.text);
      limit--;
    }
  };
  const basics=pool.filter(w=>w.text.length===2 && w.note?.startsWith("基础"));
  const advanced=pool.filter(w=>w.text.length>2 || w.note?.includes("多音字"));
  const relevant=topic ? pool.filter(w=>matchesTopic(w,topic)) : [];
  for(let i=0;i<stations.length;i++) {
    const stop=(i+1)*size;
    take(personalSet,Math.ceil((personalSet.length-usedPersonal())/(stations.length-i)));
    if(topic) take(relevant,Math.min(2,stop-chosen.length));
    take(i===0?basics:i===1?pool.filter(w=>w.text.length===2):advanced,stop-chosen.length);
    take(pool,stop-chosen.length);
  }
  function usedPersonal(){return chosen.filter(w=>w.focus).length;}
  return chosen;
}

export function depart(route:Route,timed:boolean,mistakes:Mistake[],day=localDay()):Trip {
  const deck=timetableFor(route,day,mistakes);
  if(deck.length!==total) throw new Error("题库不足，请重新加载。");
  return {id:crypto.randomUUID(),rev:0,route,timed,day,active:true,deck,cursor:0,right:0,combo:0,best:0,
    score:0,lives:3,shield:false,double:false,elapsed:0,turns:0,supplied:0,misses:[],banner:"输入完整拼音，按 Enter 提交。"};
}
export const stopIndex=(trip:Trip)=>Math.min(stations.length-1,Math.floor(trip.cursor/size));
export const atStation=(trip:Trip)=>trip.cursor<total && trip.cursor>0 && trip.cursor%size===0 && trip.supplied<trip.cursor/size;
export const returning=(trip:Trip)=>trip.misses.find(m=>m.recovered===undefined && (m.due<=trip.cursor || trip.cursor===total));
export const target=(trip:Trip)=>returning(trip)?.item ?? trip.deck[trip.cursor];
export const budget=(trip:Trip)=>1000*(18-2*stopIndex(trip)+Math.max(0,(target(trip)?.text.length??2)-2)*3);
export function advanceTrip(trip:Trip):Trip {
  return {...trip,rev:(trip.rev??0)+1};
}
export function resupply(trip:Trip, choice:Supply):Trip {
  if(!trip.active || trip.feedback || !atStation(trip) || (choice==="heart" && trip.lives===3) || (choice==="shield" && trip.shield)) return trip;
  return {...advanceTrip(trip), supplied:trip.supplied+1, lives:trip.lives+Number(choice==="heart"),
    shield:trip.shield || choice==="shield",double:choice==="double",
    banner:choice==="heart"?"生命恢复 1 格":choice==="shield"?"护盾就绪 · 抵挡下一次失误":"双倍车票 · 本站新词得分翻倍"};
}
export function arrive(trip:Trip,abandoned=false):Trip {
  const {id,route,timed,day,score,best,cursor,right}=trip;
  const won=!abandoned && cursor===total && trip.lives>0;
  // Automatic arrival is part of the final answer, not a second write.
  const next=abandoned ? advanceTrip(trip) : trip;
  return {...next,active:false,summary:{id,rev:next.rev,answerId:next.answerId,route,timed,day,score,best,cursor,right,won,abandoned,
    recovered:trip.misses.filter(m=>m.recovered).length}};
}

export function answer(trip:Trip, raw:string, elapsed:number, timeout=false) {
  if(!trip.active || trip.feedback || atStation(trip)) throw new Error("当前没有可作答的题目");
  const typed=raw.trim();
  const echo=returning(trip);
  const item=target(trip);
  const judge=analyzePinyin(item.pinyin,typed);
  const correct=!timeout && judge.correct;
  const tags=timeout ? ["未及时作答",...(!typed?[]:judge.tags)] : !typed ? ["主动跳过"] : judge.tags;
  const blocked=!correct && trip.shield;
  const lives=trip.lives-Number(!correct && !blocked);
  const combo=correct?trip.combo+1:0;
  const points=correct ? (echo ? 80 : (100+10*Math.min(10,combo-1))*(trip.double?2:1)) : 0;
  const cursor=trip.cursor+Number(!echo);
  const misses=trip.misses.map(m=>m===echo?{...m,recovered:correct}:m);
  if(!correct && !echo) misses.push({item,typed,tags,due:cursor+2});
  // Concurrent windows can submit the same turn; only retries of this specific
  // answer may bypass the revision check via the shared event deduplicator.
  const answerId=crypto.randomUUID();
  let next:Trip={...advanceTrip(trip),answerId,cursor,misses,lives,combo,best:Math.max(combo,trip.best),shield:trip.shield && !blocked,draft:undefined,
    right:trip.right+Number(correct && !echo),score:trip.score+points,elapsed:0,turns:trip.turns+1,
    feedback:correct?undefined:{item,typed,tags,echo:!!echo,blocked},
    banner:correct ? (echo?"返场答对":"正确")+"  +"+points+"　"+item.text+" · "+item.pinyin : "继续前进，注意声韵调。"};
  if(!lives || (cursor===total && !returning(next))) next=arrive(next);
  const attempt:AttemptInput={mode:echo?"retry:survival":"survival",item_text:item.text,expected:item.pinyin,
    context:item.context,typed,correct,tags,elapsed_ms:Math.round(elapsed),event_id:"trip:"+trip.id+":"+answerId,survival:next};
  return {next,attempt};
}
