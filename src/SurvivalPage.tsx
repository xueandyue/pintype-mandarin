import {usePromptVoice} from "./usePromptVoice";
import {updatePreferences, usePreferences} from "./preferences";
import { useEffect, useMemo, useRef, useState } from "react";
import { NightRail, Stops } from "./NightRail";
import { advanceTrip, answer, arrive, atStation, budget, depart, personalWords, resupply, resumeTrip, returning,
  routes, size, stations, stopIndex, target, total, type Route, type Supply, type Ticket, type Trip } from "./survival";
import { checkpoint, loadTrips, saveAttempt } from "./storage";
import { localDay } from "./reviewSchedule";
import { marked } from "./flow";
import { analyzePinyin } from "./pinyin";
import type { AttemptInput, Mistake, TrainingItem } from "./types";
import "./survival.css";

type Props = {
  mistakes:Mistake[];
  onRefresh:()=>Promise<void>;
  onActive:(active:boolean)=>void;
  onExit:()=>void;
  onReview:(items:TrainingItem[])=>void;
};

function accuracy(right:number,count:number) {
  return count ? Math.round(100*right/count)+"%" : "—";
}

function bestOf(records:Ticket[], route:Route, timed:boolean, day:string) {
  return records.reduce((best,r)=>!r.abandoned && r.route===route && r.timed===timed &&
    (route==="personal" || r.day===day) ? Math.max(best,r.score) : best,0);
}

function History({tickets}:{tickets:Ticket[]}) {
  if (!tickets.length) return null;
  return <section className="panel rail-history"><h3>最近行程</h3>
    {tickets.slice(0,6).map(t=><div key={t.id}>
      <span>{t.day}</span><strong>{routes[t.route]} · {t.timed?"限时":"自在"}</strong>
      <span>{t.abandoned?"提前结束":t.won?"已到终点":"生命耗尽"}</span>
      <span>首答 {t.right} / {t.cursor}</span><b>{t.score} 分</b>
    </div>)}
  </section>;
}

function Depot({available,saved,records,start,resume,exit,busy}:{
  available:number;saved?:Trip;records:Ticket[];start:(route:Route,timed:boolean)=>void;
  resume:(trip:Trip)=>void;exit:()=>void;busy:boolean;
}) {
  const [route,setRoute]=useState<Route>(saved?.route??records[0]?.route??"daily");
  const [timed,setTimed]=useState(saved?.timed??records[0]?.timed??false);
  const best=bestOf(records,route,timed,localDay());
  return <>
    <div className="rail-panel rail-hub">
      <div className="rail-scenery">
        <NightRail progress={saved?.cursor??6} large/>
        <div className="rail-sign"><span>生存挑战　/　04 站</span><h1>星夜列车</h1></div>
        <button className="rail-ghost rail-exit" onClick={exit} disabled={busy}>返回首页</button>
      </div>
      <div className="rail-body">
        {saved ? <>
          <div className="rail-split"><div><small>未完成的行程 · {saved.day}</small>
            <h2>{routes[saved.route]} · {saved.timed?"限时":"自在"}模式</h2></div>
            <strong>{saved.score} 分　<span className="rail-heart">{"♥".repeat(saved.lives)}</span></strong></div>
          <Stops cursor={saved.cursor}/>
          <div className="rail-split"><p>已完成 {saved.cursor} / {total} 个新词，返回后保留进度和补给。</p>
            <button className="rail-main" disabled={busy} onClick={()=>resume(saved)}>继续行程 →</button></div>
        </> : <>
          <div className="rail-split"><h2>选择路线</h2><div className="rail-toggle">
            {[false,true].map(v=><button key={String(v)} aria-pressed={v===timed} onClick={()=>setTimed(v)} disabled={busy}>{v?"限时":"自在"}</button>)}
          </div></div>
          <div className="rail-options">
            {(["daily","personal"] as Route[]).map((r,i)=><button key={r} disabled={busy} className="rail-ticket" aria-pressed={route===r} onClick={()=>setRoute(r)}>
              <span className="rail-number">0{i+1}</span><strong>{routes[r]}</strong>
              <span>{i===0?"每天 20 个固定词，同日可重玩冲分。":available?"可用错词 "+available+" 个，优先从错音库选题。":"还没有合适的错词，先用分级词库热身。"}</span>
            </button>)}
          </div>
          <div className="rail-split rail-board"><div><strong>{route==="daily"?"今日":"历史"}最高　{best} 分</strong>
            <p>{timed?"每题 18 秒起，每过一站少 2 秒，长词有额外时间。":"不限时，想好再提交。"} 选择补给，带着生命抵达终点。</p></div>
            <button disabled={busy} className="rail-main" onClick={()=>start(route,timed)}>开始挑战 →</button></div>
        </>}
      </div>
    </div>
    <div className="rail-rules"><span><b>♥ 3 格生命</b>答错或超时扣一格，护盾可抵挡。</span>
      <span><b>✦ 站台补给</b>每 5 个新词到站，途中可选补给。</span>
      <span><b>↻ 错词返场</b>间隔两题再试，终点前补齐。</span></div>
    <History tickets={records}/>
  </>;
}

const supplies: {id:Supply;icon:string;name:string;desc:string}[]=[
  {id:"heart",icon:"♥",name:"热可可",desc:"恢复一格生命，最多三格"},
  {id:"shield",icon:"◇",name:"护身符",desc:"下一次失误不扣生命，可跨站保留"},
  {id:"double",icon:"×2",name:"双倍车票",desc:"下一站 5 个新词得分翻倍"},
];

export function Survival({mistakes,onActive,onReview,onRefresh,onExit}:Props) {
  const [trip,setTrip]=useState<Trip>();
  const [saved,setSaved]=useState<Trip>();
  const [records,setRecords]=useState<Ticket[]>([]);
  const [busy,setBusy]=useState(true);
  const [paused,setPaused]=useState(false);
  const [error,setError]=useState("");
  const {sound}=usePreferences();
  const audio=useRef<AudioContext | null>(null);
  function chime(notes:number[]) {
    if(!sound) return;
    try {
      const ctx=audio.current ?? (audio.current=new AudioContext());
      void ctx.resume().catch(()=>{});
      notes.forEach((hz,i)=>{
        const t=ctx.currentTime+i*0.09;
        const gain=ctx.createGain(), wave=ctx.createOscillator();
        wave.frequency.value=hz;
        gain.gain.setValueAtTime(.0001,t);
        gain.gain.exponentialRampToValueAtTime(.045,t+.012);
        gain.gain.exponentialRampToValueAtTime(.0001,t+.24);
        wave.connect(gain);gain.connect(ctx.destination);
        wave.start(t);wave.stop(t+.26);
      });
    } catch { /* Sound is optional. */ }
  }
  const [typed,setTyped]=useState("");
  const [elapsed,setElapsed]=useState(0);
  const [previousBest,setPreviousBest]=useState(0);
  const input=useRef<HTMLInputElement>(null);
  const clock=useRef({base:0,since:0});
  const lock=useRef(false);
  const retry=useRef<()=>void>(()=>{});
  const available=useMemo(()=>personalWords(mistakes).length,[mistakes]);
  const question=trip?.active && !trip.feedback && !atStation(trip);
  const voiceNotice=usePromptVoice("survival",trip && question && !paused && !error ? target(trip) : undefined,trip?.turns);
  const now=()=>Math.round(clock.current.base+(clock.current.since ? performance.now()-clock.current.since : 0));
  const freeze=()=>{clock.current={base:now(),since:0};};

  async function load(recover=false) {
    setBusy(true);setError("");
    try {
      if(recover) await onRefresh();
      const rows=await loadTrips();
      setTrip(undefined);setPaused(false);
      setSaved(rows.find((r):r is Trip=>"active" in r && r.active));
      setRecords(rows.filter((r):r is Ticket=>!("active" in r)));
    } catch(e) {retry.current=()=>void load(recover);setError("读取行程失败，"+String(e));}
    finally {setBusy(false);}
  }
  useEffect(()=>{void load();return ()=>{onActive(false);void audio.current?.close();};},[]);
  useEffect(()=>{onActive(!!trip?.active || busy);},[trip?.active,busy,onActive]);

  function enter(next:Trip) {
    setTrip(next);setPaused(false);setElapsed(next.elapsed);setTyped(next.draft??"");
    clock.current={base:next.elapsed,since:0};
    window.scrollTo(0,0);
  }

  async function commit(next:Trip, attempt?:AttemptInput, back=false) {
    if(lock.current) return;
    lock.current=true;
    freeze();
    setBusy(true);setError("");
    try {
      if(attempt) await saveAttempt(attempt);
      else await checkpoint(next);
      if(!next.active || back) await onRefresh();
      setSaved(next.active?next:undefined);
      if(next.summary) setRecords(list=>[next.summary!,...list.filter(r=>r.id!==next.id)]);
      if(back) {setTrip(undefined);setPaused(false);}
      else enter(next);
    } catch(e) {
      retry.current=()=>void commit(next,attempt,back);
      setError("保存或刷新失败，请重试。"+String(e));
    } finally {lock.current=false;setBusy(false);}
  }
  function resume(next:Trip) {
    setPreviousBest(bestOf(records,next.route,next.timed,next.day));
    enter(resumeTrip(next));
  }
  function start(route:Route,timed:boolean) {
    const next=depart(route,timed,mistakes);
    setPreviousBest(bestOf(records,route,timed,next.day));
    void commit(next);
  }
  function submit(timeout=false, skip=false) {
    if(!trip || !question || paused || lock.current || error || (!timeout && !skip && !typed.trim())) return;
    const ms=now();
    const late=trip.timed && (timeout || ms>=budget(trip));
    const {next,attempt}=answer(trip,skip?"":typed,late?budget(trip):ms,late);
    chime(next.summary?.won?[523,659,784,1047]:!attempt.correct?[294,196]:atStation(next)?[523,659,784]:[523,784]);
    void commit(next,attempt);
  }
  const timeoutRef=useRef(()=>submit(true));
  timeoutRef.current=()=>submit(true);
  useEffect(()=>{
    if(!trip || !question || paused || error || busy) return;
    input.current?.focus();
    clock.current={base:elapsed,since:performance.now()};
    const timer=window.setInterval(()=>{
      const tick=now();
      if(trip.timed && tick>=budget(trip)) timeoutRef.current();
      else setElapsed(tick);
    },100);
    return ()=>clearInterval(timer);
  },[trip,paused,busy,error]);
  function pause() {
    if(lock.current || paused || !trip?.active || error) return;
    if(question && trip.timed && now()>=budget(trip)) {submit(true);return;}
    freeze();setElapsed(clock.current.base);setPaused(true);
  }
  const pauseRef=useRef(pause);
  pauseRef.current=pause;
  useEffect(()=>{
    const blur=()=>pauseRef.current();
    const hide=()=>{if(document.hidden) blur();};
    const esc=(e:KeyboardEvent)=>{if(e.key==="Escape" && !e.isComposing) blur();};
    window.addEventListener("blur",blur);window.addEventListener("keydown",esc);
    document.addEventListener("visibilitychange",hide);
    return ()=>{window.removeEventListener("blur",blur);window.removeEventListener("keydown",esc);document.removeEventListener("visibilitychange",hide);};
  },[]);
  useEffect(()=>{if(trip?.active && !busy && (document.hidden || !document.hasFocus())) pauseRef.current();},[trip,busy]);

  useEffect(()=>{
    if(!trip?.active || trip.feedback || !atStation(trip) || paused || busy || error) return;
    const choose=(e:KeyboardEvent)=>{
      if(e.repeat || e.altKey || e.metaKey || e.ctrlKey || e.isComposing || !/^[123]$/.test(e.key)) return;
      e.preventDefault();
      const next=resupply(trip,supplies[Number(e.key)-1].id);
      if(next!==trip){chime([659,880]);void commit(next);}
    };
    window.addEventListener("keydown",choose);
    return ()=>window.removeEventListener("keydown",choose);
  },[trip,paused,busy,error,sound]);
  if(error) return <div className="panel rail-history" role="alert"><p>{error}</p>
    <button className="primary-button" disabled={busy} onClick={()=>retry.current()}>重试</button>
    <button className="text-link" disabled={busy} onClick={()=>{
      if(window.confirm("将放弃未保存的操作，重新读取最新行程。确定返回车站吗？")) void load(true);
    }}>重新读取存档</button></div>;
  if(!trip && busy) return <div className="loading-state">正在准备行程…</div>;
  if(!trip) return <Depot saved={saved} available={available} records={records} start={start} resume={resume} busy={busy} exit={onExit}/>;
  if(!trip.active) return <Results trip={trip} best={previousBest} onBack={()=>{setTrip(undefined);window.scrollTo(0,0);}}
    onAgain={()=>start(trip.route,trip.timed)} busy={busy} onReview={onReview}/>;
  const missed=trip.feedback;
  const stop=stopIndex(trip);
  const echo=returning(trip);
  const item=target(trip);
  const left=trip.timed?Math.max(0,budget(trip)-elapsed):0;
  const parts=question ? analyzePinyin(item.pinyin,typed).actual : [];
  const supply=(c:Supply)=>{const next=resupply(trip,c);if(next!==trip) {chime([659,880]);void commit(next);}};
  return <section className="rail-panel rail-game">
    <div className="rail-hud"><div><span className="rail-heart" aria-label={"剩余生命 "+trip.lives}>{"♥".repeat(trip.lives)}<i>{"♥".repeat(3-trip.lives)}</i></span>
      {trip.shield && <b>◇ 护盾</b>}{trip.double && <b>×2</b>}</div>
      <strong>{trip.score} 分　<small>连对 {trip.combo}</small></strong>
      <div><button className="rail-ghost" aria-pressed={sound} onClick={()=>{
        updatePreferences({sound:!sound});
        input.current?.focus();
      }}>{sound?"音效开":"音效关"}</button>
      <button disabled={busy || paused} className="rail-ghost" onClick={pause}>暂停　Esc</button></div></div>
    <NightRail progress={trip.cursor}/>
    <div className="rail-body">
      <Stops cursor={trip.cursor}/>
      {paused ? <div className="rail-center"><h2>行程已暂停</h2><p>本局已完成 {trip.cursor} 个新词，保存后可在生存挑战中续玩。</p>
        <div className="rail-actions">
          <button disabled={busy} className="rail-main" onClick={()=>setPaused(false)}>继续挑战</button>
          <button disabled={busy} className="rail-ghost" onClick={()=>void commit({...advanceTrip(trip),elapsed,draft:typed},undefined,true)}>保存并返回</button>
          <button disabled={busy} className="rail-ghost" onClick={()=>void commit(arrive(trip,true))}>结束本局</button>
        </div></div>
      : missed ? <div className="rail-center" role="status">
        <small>{missed.blocked?"护盾生效 · 未扣生命":"生命 −1"}　{missed.echo?"返场结束":trip.cursor>=total-2?"终点前再试一次":"再过两个新词会返场"}</small>
        <h2>{missed.item.text}　{marked(missed.item.pinyin)}</h2>
        <p>{missed.typed||"未作答"} → <b>{missed.item.pinyin}</b>　{missed.tags.join(" · ")}</p>
        <button className="rail-main" autoFocus disabled={busy} onClick={()=>void commit({...advanceTrip(trip),feedback:undefined})}>继续行程　↵</button>
      </div>
      : atStation(trip) ? <div className="rail-center">
        <h2>抵达{stations[stop-1]} · 选一份补给</h2><small>按 1、2、3 快速选择，也可以直接点击。</small>
        <div className="rail-options">{supplies.map((s,i)=>{
          const unavailable=(s.id==="heart" && trip.lives===3)||(s.id==="shield" && trip.shield);
          return <button className="rail-ticket" disabled={busy||unavailable} key={s.id} onClick={()=>supply(s.id)}>
            <b>{s.icon}</b><strong>{i+1} · {s.name}</strong><span>{unavailable?"已满，换一个吧":s.desc}</span></button>;
        })}</div>
      </div>
      : <form className="rail-center rail-question" onSubmit={e=>{e.preventDefault();submit();}}>
        <div className="rail-split rail-prompt"><span>{echo?"↻ 错词返场 · 正确 +80":stations[stop]+"　"+(trip.cursor%size+1)+" / "+size}
          {item.focus && " · 我的错词"}</span><span>{trip.timed?(left/1000).toFixed(1)+" 秒":"自在模式 · 不限时"}</span></div>
        {trip.timed && <div className="rail-clock"><i style={{width:left/budget(trip)*100+"%"}}/></div>}
        <h1 key={trip.turns}>{item.text}</h1>
        {item.context && <div className="rail-context">语境 · {item.context}</div>}
        <div className="rail-input">
          <input ref={input} aria-label="输入目标拼音" placeholder="输入带调拼音，支持连写" autoComplete="off" spellCheck={false}
            value={typed} disabled={busy} maxLength={60} onChange={e=>setTyped(e.target.value)}
            onKeyDown={e=>{if(e.key==="Enter" && (e.repeat||e.nativeEvent.isComposing))e.preventDefault();}}/>
          <button className="rail-main" disabled={busy || !typed.trim()} type="submit">提交 ↵</button>
          <button type="button" className="rail-ghost" disabled={busy} onClick={()=>submit(false,true)}>跳过</button>
        </div>
        <p className="rail-last" role="status">{typed ? "已输入 "+parts.length+" / "+item.pinyin.split(" ").length+" 个音节，按 Enter 提交" : trip.banner}{voiceNotice && " · "+voiceNotice}</p>
      </form>}
    </div>
  </section>;
}

function Results({trip,best,onAgain,onBack,onReview,busy}:{
  trip:Trip;best:number;onAgain:()=>void;onBack:()=>void;onReview:Props["onReview"];busy:boolean;
}) {
  const r=trip.summary!;
  return <>
    <div className="rail-panel rail-result">
      <div className="rail-scenery"><NightRail progress={r.cursor} large/>
        <div className="rail-sign"><span>{routes[r.route]}　/　{r.timed?"限时":"自在"}</span>
          <h1>{r.abandoned?"提前结束":r.won?"抵达星海站":"生命耗尽"}</h1></div></div>
      <div className="rail-body">
        <div className="rail-split"><h2>{r.score} 分　<small>{r.abandoned?"本局不计纪录":r.score>best?"✦ 新纪录":"最高 "+best+" 分"}</small></h2>
          <strong>新词 {r.cursor} / {total}</strong></div>
        <div className="rail-stats"><span>首答正确率 <b>{accuracy(r.right,r.cursor)}</b></span>
          <span>最高连对 <b>{r.best}</b></span><span>返场答对 <b>{trip.misses.some(m=>m.recovered!==undefined) ? r.recovered+" / "+trip.misses.filter(m=>m.recovered!==undefined).length : "—"}</b></span></div>
        <div className="rail-actions">
          <button className="rail-main" disabled={busy} onClick={onAgain}>再来一局</button>
          {!!trip.misses.length && <button className="rail-ghost" disabled={busy} onClick={()=>onReview(trip.misses.map(m=>m.item))}>复习本局错词 · {trip.misses.length}</button>}
          <button className="rail-ghost" onClick={onBack} disabled={busy}>返回车站</button>
        </div>
      </div>
    </div>
    {!!trip.misses.length && <section className="panel rail-history"><h3>本局错词 · 已加入错音库</h3>
      {trip.misses.map(m=><div key={m.item.id}><strong>{m.item.text}</strong><span>{m.typed||"未作答"}</span>
        <b>{m.item.pinyin}</b><span>{m.tags.join(" · ")}</span><span>{m.recovered===undefined?"未返场":m.recovered?"返场答对":"再练一次"}</span></div>)}</section>}
  </>;
}
