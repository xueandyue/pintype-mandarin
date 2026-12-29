import { attemptDay } from "./outcomes";
import type { DailyCount, Snapshot } from "./types";
import { afterDays, localDay } from "./reviewSchedule";

export const gameModes=["rain","sprint","survival","boss","endless"];
export function quests(row?:DailyCount) {
  return [
    {name:"热身五题",tip:"首答正确 5 题",value:row?.correct_count??0,target:5,xp:15},
    {name:"换种练法",tip:"在 2 种模式各答对一题",value:row?.kinds??0,target:2,xp:20},
    {name:"游戏时间",tip:"任意游戏首答正确 5 题",value:row?.game_right??0,target:5,xp:25},
  ].map(q=>({...q,done:q.value>=q.target}));
}
const bonus=(row:DailyCount)=>quests(row).reduce((sum,q)=>sum+(q.done?q.xp:0),0);
export function rank(xp:number){
  // Cumulative cost of n levels = 100n + 10n(n-1).
  const n=Math.floor((Math.sqrt(8100+40*xp)-90)/20);
  const need=100+n*20;
  const earned=xp-10*n*(n+9);
  const level=n+1;
  const title=["初航者","逐风者","领航员","云海船长","极光探索者"][Math.min(4,Math.floor(n/3))];
  return {level,earned,need,title,xp};
}
export function growth(snapshot:Snapshot,today=localDay()){
  const {daily_counts:days,mode_counts:m}=snapshot;
  const row=days.find(d=>d.day===today);
  const usedWords=snapshot.recent.some(a=>a.correct && (a.mode==="words"||a.mode==="plain:words") &&
    attemptDay(a)===today);
  const tasks=quests(row);
  const count=(key:string)=>(m[key]??0)+(m["plain:"+key]??0);
  let best=0,chain=0,previous="",perfectDays=0;
  for(const d of [...days].sort((a,b)=>a.day.localeCompare(b.day))){
    chain=previous && afterDays(previous,1)===d.day?chain+1:1;
    previous=d.day;
    best=Math.max(chain,best);
    if(quests(d).every(q=>q.done)) perfectDays++;
  }
  const top=snapshot.flights.reduce((v,r)=>Math.max(v,r.best),0);
  const far=snapshot.flights.reduce((v,r)=>Math.max(v,Math.floor(r.turns/6)),0);
  const badges=([
    ["初次启航","累计首答正确",snapshot.correct_count,1,"题","✦"],
    ["百发有功","累计首答正确",snapshot.correct_count,100,"题","百"],
    ["千里之行","累计首答正确",snapshot.correct_count,1000,"题","千"],
    ["三日同行","最长连续练习",best,3,"天","☀"],
    ["一周不辍","最长连续练习",best,7,"天","七"],
    ["听声识字","完成听音练习",count("listening")+count("assessment_audio")+count("contrast"),30,"题","听"],
    ["指尖飞舞","连续打字首答",count("flow"),200,"字","键"],
    ["温故知新","完成错音复习",count("review"),20,"题","习"],
    ["全能玩家","体验不同游戏",gameModes.filter(k=>count(k)>0).length,5,"种","◆"],
    ["乘风破浪","无尽挑战最高连对",top,10,"题","∞"],
    ["穿越云海","单局完成航段",far,5,"段","☁"],
    ["满载而归","三项任务全完成",perfectDays,3,"天","✧"],
  ] as const).map(([name,tip,value,target,unit,icon])=>({name,tip,value,target,unit,icon,done:value>=target}));
  const unlocked=badges.filter(b=>b.done);
  const taskXP=days.reduce((sum,d)=>sum+bonus(d),0);
  const badgeXP=unlocked.length*30;
  const baseXP=5*snapshot.correct_count;
  const dailyXP=row?row.correct_count*5+bonus(row):0;
  return {...rank(baseXP+taskXP+badgeXP),usedWords,tasks,badges,unlocked,baseXP,taskXP,badgeXP,dailyXP,best,
    done:tasks.filter(t=>t.done).length};
}
export type Growth=ReturnType<typeof growth>;
export const paints=[
  {name:"珊瑚日出",level:1,main:"#fa7451",shade:"#c73b43",light:"#ffdb88"},
  {name:"松石海风",level:2,main:"#30cdb4",shade:"#087b89",light:"#bcfbe3"},
  {name:"紫夜星尘",level:4,main:"#a98afd",shade:"#6847bf",light:"#ffcae0"},
  {name:"金色极光",level:7,main:"#ffbf39",shade:"#d97623",light:"#fff8cc"},
];
