import { useState } from "react";
import { afterDays, localDay } from "./reviewSchedule";
import type { SpeedDay } from "./types";
import "./typing.css";

function summarize(rows: SpeedDay[]) {
  let chars=0, elapsed=0, missed=0, runs=0;
  for (const row of rows) {
    chars+=row.chars;
    elapsed+=row.elapsed;
    missed+=row.missed;
    runs+=row.runs;
  }
  return {
    chars, runs, speed:elapsed ? Math.round(chars*60000/elapsed) : null,
    accuracy:chars ? Math.round(100*(chars-missed)/chars)+"%" : "—"
  };
}

export function SpeedTrend({days,plain,onMode}:{
  days:SpeedDay[]; plain:boolean; onMode:(plain:boolean)=>void;
}) {
  const [period,setPeriod]=useState(7);
  const [selected,setSelected]=useState("");
  const today=localDay();
  const first=afterDays(today,1-period);
  const prior=afterDays(first,-period);
  const rows=days.filter(d=>d.plain===plain && d.day>=prior && d.day<=today);
  const current=rows.filter(d=>d.day>=first);
  const now=summarize(current);
  const before=summarize(rows.filter(d=>d.day<first));
  const delta=now.speed!==null && before.speed!==null ? now.speed-before.speed : null;
  const points=Array.from({length:period},(_,i)=>{
    const day=afterDays(first,i);
    const data=summarize(current.filter(d=>d.day===day));
    const date=day.slice(5).replace("-","/");
    const detail=date+" · "+(data.speed===null?"没有完篇记录":
      data.speed+" 字 / 分　"+data.runs+" 篇 · "+data.chars+" 字　首答正确率 "+data.accuracy);
    return {...data,day,date,detail};
  });
  const peak=Math.max(1,...points.map(p=>p.speed??0));
  const active=points.find(p=>p.day===selected)??points.filter(p=>p.runs).at(-1);
  return <section className="panel speed-trend">
    <div className="speed-head"><h3>连打速度趋势</h3>
      <div className="segmented" role="group" aria-label="字速统计方式">
        {[false,true].map(value=><button key={String(value)} aria-pressed={value===plain}
          aria-label={value?"查看无声调字速":"查看带声调字速"} className={value===plain?"selected":""}
          onClick={()=>{setSelected("");onMode(value);}}>{value?"无声调全拼":"带声调"}</button>)}
      </div>
      <div className="segmented" role="group" aria-label="统计天数">
        {[7,30].map(n=><button key={n} className={period===n?"selected":""} aria-pressed={period===n}
          onClick={()=>{setSelected("");setPeriod(n);}}>近 {n} 天</button>)}
      </div>
    </div>
    {now.runs ? <>
      <div className="speed-summary">
        <div>平均字速<strong>{now.speed} <small>字 / 分</small></strong></div>
        <div>较前 {period} 天<strong>{delta===null?"—":(delta>0?"+":"")+delta}<small>{delta===null?" 暂无对比":" 字 / 分"}</small></strong></div>
        <div>首答正确率<strong>{now.accuracy}</strong></div>
        <div>完成 {now.runs} 篇<strong>{now.chars} <small>字</small></strong></div>
      </div>
      <div className="speed-bars" role="group" aria-label="每日平均字速">
        {points.map((p,i)=><button title={p.detail} aria-label={p.detail} key={p.day} aria-pressed={active===p}
          onMouseEnter={()=>setSelected(p.day)} onFocus={()=>setSelected(p.day)} onClick={()=>setSelected(p.day)}>
          <i style={{height:p.speed===null?2:Math.max(4,p.speed*84/peak)}} className={p.runs?"":"empty"}/>
          <span>{i===period-1?"今天":period===7||i%7===0 && i<27?p.date:""}</span>
        </button>)}
      </div>
      <p className="speed-detail">{active?.detail}</p>
    </> : <p className="speed-empty">近 {period} 天还没有{plain?"无声调全拼":"带声调"}的连打记录。完成一篇连续打字后，就能在这里查看字速。</p>}
    <small>按完篇日期统计，每输入一个音节计一个字，儿化合写计一次。含纠正用时，排除暂停和不足 1 秒的练习。</small>
  </section>;
}
