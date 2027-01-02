import {usePromptVoice} from "./usePromptVoice";
import {updatePreferences, usePreferences} from "./preferences";
import { useEffect, useRef, useState } from "react";
import { currentWord, fly, fork, land, launch, legSize, resumeFlight, steer, timeLimit, type Flight } from "./endless";
import { paints, type Growth } from "./growth";
import { marked } from "./flow";
import { saveAttempt, saveFlight } from "./storage";
import type { AttemptInput, Snapshot, TrainingItem } from "./types";
import { Sky } from "./Sky";
import "./flight.css";

type Props={
  snapshot:Snapshot; growth:Growth; onActive:(locked:boolean)=>void;
  onRefresh:()=>Promise<void>; onReview:(items:TrainingItem[])=>void; onGrowth:()=>void;
};
type Move={next:Flight;attempt?:AttemptInput;leave?:boolean;saved?:boolean};
export function EndlessPage({snapshot,growth,onActive,onRefresh,onReview,onGrowth}:Props){
  const {sound}=usePreferences();
  // The countdown's submit callback must see changes without restarting the timer.
  const soundRef=useRef(sound);
  soundRef.current=sound;
  const audio=useRef<AudioContext|null>(null);
  function chime(correct:boolean,combo:number){
    try{
      const ctx=audio.current??=new AudioContext();
      void ctx.resume().catch(()=>{});
      const base=correct?392*Math.pow(2,Math.min(combo,12)/12):180;
      const notes=correct && combo%5===0?[base,base*1.25,base*1.5]:[base];
      notes.forEach((pitch,i)=>{
        const tone=ctx.createOscillator(), gain=ctx.createGain();
        const at=ctx.currentTime+i*0.085;
        tone.type=correct?"sine":"triangle";
        tone.frequency.setValueAtTime(pitch,at);
        if(!correct) tone.frequency.exponentialRampToValueAtTime(95,at+0.16);
        gain.gain.setValueAtTime(0.001,at);
        gain.gain.exponentialRampToValueAtTime(0.075,at+0.012);
        gain.gain.exponentialRampToValueAtTime(0.001,at+0.2);
        tone.connect(gain).connect(ctx.destination);
        tone.start(at);tone.stop(at+0.21);
      });
    }catch{ /* Playback is optional. */ }
  }
  const [flight,setFlight]=useState<Flight>();
  const [paint,setPaint]=useState(()=>{
    const n=Number(localStorage.getItem("pintype.paint"));
    return paints[n]?.level<=growth.level?n:0;
  });
  const [draft,setDraft]=useState("");
  const [paused,setPaused]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [remaining,setRemaining]=useState(0);
  const [startXP,setStartXP]=useState(growth.xp);
  const failed=useRef<Move|undefined>(undefined);
  const input=useRef<HTMLInputElement>(null);
  const lock=useRef(false);
  const alive=useRef(true);
  const start=useRef(0);
  const text=useRef("");
  const frozen=useRef(0);
  const saved=snapshot.flights.find((r):r is Flight=>r.active);
  const logs=snapshot.flights.filter(r=>!r.active);
  const best=logs.reduce((n,r)=>Math.max(n,r.score),0);
  const f=flight;
  const asking=f?.active && !f.feedback && !fork(f);
  const voiceNotice=usePromptVoice("endless",f && asking && !paused && !error ? currentWord(f) : undefined);

  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;onActive(false);void audio.current?.close();};},[]);
  function show(next?:Flight){
    setFlight(next);setPaused(false);
    text.current=next?.draft??"";setDraft(text.current);
    start.current=0;frozen.current=next?.elapsed??0;
    if(next?.active) setRemaining(timeLimit(next)-next.elapsed);
    onActive(!!next?.active);
  }
  async function store(move:Move){
    if(lock.current) return;
    lock.current=true;setBusy(true);setError("");onActive(true);
    try{
      if(!move.saved){
        if(move.attempt) await saveAttempt(move.attempt);
        else await saveFlight(move.next);
      }
      failed.current=undefined;
      try{await onRefresh();}
      catch{
        if(alive.current){
          failed.current={...move,saved:true};
          setError("已保存，但未能读取最新记录。请重试。");
        }
        return;
      }
      if(alive.current) show(move.leave?undefined:move.next);
    }catch(e){
      failed.current=move;
      if(alive.current) setError("保存中断，请重试。"+String(e));
    }finally{
      lock.current=false;
      if(alive.current)setBusy(false);
    }
  }
  function elapsed(){
    return frozen.current+(start.current?performance.now()-start.current:0);
  }
  function submit(skip=false){
    if(!f || !asking || lock.current || paused || error) return;
    const t=elapsed();
    if(!skip&&!text.current.trim() && t<timeLimit(f)) return;
    const move=fly(f,skip?"":text.current,t);
    if(soundRef.current) chime(move.attempt.correct,move.next.combo);
    void store(move);
  }
  function pause(){
    if(!f?.active||lock.current||paused||error) return;
    frozen.current=elapsed();start.current=0;
    setPaused(true);
  }
  useEffect(()=>{
    if(!f?.active||paused||busy||error) return;
    if(asking){
      start.current=performance.now();
      input.current?.focus();
    }
    const timer=asking?window.setInterval(()=>{
      const left=timeLimit(f)-elapsed();
      setRemaining(Math.max(0,left));
      if(left<=0) submit();
    },70):undefined;
    function key(e:KeyboardEvent){
      if(e.isComposing||e.repeat||e.ctrlKey||e.altKey||e.metaKey) return;
      if(e.key==="Escape") pause();
      if(f && fork(f) && !f.feedback && (e.key==="1"||e.key==="2")){
        e.preventDefault();
        void store({next:steer(f,e.key==="1"?"calm":"storm",snapshot.mistakes)});
      }
    }
    function hide(){if(document.hidden)pause();}
    window.addEventListener("keydown",key);
    window.addEventListener("blur",pause);
    document.addEventListener("visibilitychange",hide);
    if(document.hidden || !document.hasFocus())pause();
    return ()=>{
      window.clearInterval(timer);
      window.removeEventListener("keydown",key);
      window.removeEventListener("blur",pause);
      document.removeEventListener("visibilitychange",hide);
    };
  },[f,paused,busy,error]);

  function begin(){
    setStartXP(growth.xp);
    window.scrollTo(0,0);
    if(saved) show(resumeFlight(saved));
    else void store({next:launch(snapshot.mistakes,paint)});
  }
  if(error) return <section className="panel air-stop"><h2>已暂停航程</h2><p role="alert">{error}</p>
    <button className="primary-button" disabled={busy} onClick={()=>{if(failed.current)void store(failed.current);}}>重试保存</button>
    <button className="text-link" disabled={busy} onClick={async()=>{
      if(!window.confirm("将放弃未能保存的操作，重新读取上一次存档。确定返回吗？"))return;
      setBusy(true);
      try{await onRefresh();failed.current=undefined;setError("");show();}
      catch(e){setError("读取失败，请重试。"+String(e));}
      finally{setBusy(false);}
    }}>重新读取存档</button></section>;
  if(!f) return <div className="content-page air-page">
    <section className="air-shell">
      <div className="air-cover"><Sky paint={saved?.paint??paint} progress={saved?Math.min(6,saved.turns-(saved.leg-1)*6):2}
        storm={saved?.route==="storm"} leg={saved?.leg??1}/>
        <div className="air-sign"><small>无尽挑战　/　最高 {best} 分</small><h1>云海远航</h1></div></div>
      <div className="air-body">
        <div className="air-row"><div><h2>{saved?"第 "+saved.leg+" 段 · "+saved.score+" 分":"能飞过多少片云海？"}</h2>
          <p>{saved?"已答 "+saved.turns+" 题 · 耐久 "+saved.lives+" / 3 · 保留上次航线":"用数字声调连写，按 Enter 提交。每段 6 题，自选下一段航线。"}</p></div>
          <button className="primary-button" disabled={busy} onClick={begin}>{saved?"继续航程":"开始远航"} →</button></div>
        {!saved && <div className="air-paints"><strong>气球涂装</strong>{paints.map((p,i)=><button key={p.name}
          disabled={busy||growth.level<p.level} aria-pressed={paint===i} onClick={()=>{setPaint(i);localStorage.setItem("pintype.paint",String(i));}}>
          <i style={{background:p.main}}/>{p.name}{growth.level<p.level?" · Lv."+p.level:""}</button>)}</div>}
        <div className="air-rules">
          <div><strong>♥　3 格耐久</strong><p>答错、跳过或超时扣 1 格，失误后可看正音。每连对 5 题补一层护盾，最多一层。</p></div>
          <div><strong>↗　航线选择</strong><p>平流线修复 1 格耐久，风暴线每题少 4 秒、本段双倍分。词库逐步加难，穿插错音库里的词。</p></div>
          <div><strong>✦　成长奖励</strong><p>首答正确 +5 经验。航程分数单独记录，涂装不影响得分。按 Esc 可暂停、存档或结算。</p></div>
        </div>
        <div className="air-row"><button className="text-link" disabled={busy} onClick={onGrowth}>Lv.{growth.level} · 查看任务与成就 →</button>
          <label><input type="checkbox" checked={sound} onChange={e=>{
            const value=e.target.checked;
            if(updatePreferences({sound:value}) && value) chime(true,1);
          }}/> 游戏音效</label></div>
      </div>
    </section>
    {!!logs.length && <section className="panel air-log"><h3>最近航程</h3>{logs.slice(0,6).map(r=><div key={r.id}>
      <span>{r.day}</span><span>{"landed" in r && r.landed?"主动降落":"耐久耗尽"}</span><span>答对 {r.right} / {r.turns}</span><span>最高连对 {r.best}</span><b>{r.score} 分</b></div>)}</section>}
  </div>;
  if(paused) return <section className="panel air-stop"><span className="section-kicker">第 {f.leg} 段 · {f.score} 分</span>
    <h2>航程已暂停</h2><p>保存后可从当前题继续。选择降落会结算本局。</p>
    <div className="button-row">
      <button className="primary-button" autoFocus disabled={busy} onClick={()=>setPaused(false)}>继续飞行</button>
      <button className="secondary-button" disabled={busy} onClick={()=>void store({next:{...f,rev:f.rev+1,draft:text.current,elapsed:Math.round(frozen.current)},leave:true})}>保存并返回</button>
      <button className="text-link" disabled={busy} onClick={()=>void store({next:land(f)})}>降落并结算</button></div>
    </section>;
  const progress=f.turns-(f.leg-1)*legSize;
  const storm=f.route==="storm";
  const word=currentWord(f);
  const miss=f.feedback;
  return <div className="content-page air-page">
    <section className="air-shell">
      <div className="air-bar"><strong>第 {f.leg} 段 · {storm?"风暴 ×2":"平流线"}　{progress} / 6</strong>
        <span className="air-hearts" aria-label={"耐久 "+f.lives}>{"♥".repeat(f.lives)}{"♡".repeat(3-f.lives)}</span>
        <span>连对 {f.combo}{f.shield?" · 已护盾":""}</span><b key={f.score} className="air-score">{f.score} 分</b>
        {f.active && <button disabled={busy} onClick={pause}>暂停 · Esc</button>}</div>
      <Sky leg={f.leg} paint={f.paint} progress={progress} storm={storm}/>
      <div className="air-body">
        {!f.active?<div className="air-end">
          <small>云海远航 · {f.result?.landed?"平稳降落":"耐久耗尽"}</small>
          <h2>{f.score} 分{f.score>0&&f.score===best?" · 最佳航程":""}</h2>
          <p>答对 {f.right} / {f.turns} 题　最高连对 {f.best}　本次游玩经验 +{Math.max(0,growth.xp-startXP)}　Lv.{growth.level}</p>
          {miss && <p>最后一题　{miss.word.text} · {miss.word.pinyin}　{miss.tags.join(" · ")}</p>}
          <div className="button-row">
            <button className="primary-button" disabled={busy} onClick={begin}>再飞一次</button>
            {!!f.misses.length && <button className="secondary-button" onClick={()=>onReview(f.misses.map(m=>m.word))}>重练错词 · {f.misses.length}</button>}
            <button className="text-link" onClick={onGrowth}>成长记录</button>
            <button className="text-link" onClick={()=>{show();window.scrollTo(0,0);}}>返回出发地</button>
          </div></div>:miss?<div className="air-end">
            <small>{f.banner}　{miss.tags.join(" · ")}</small>
            <h2>{miss.word.text}　{marked(miss.word.pinyin)}</h2>
            <p>你的输入　{miss.typed||"未输入"}　　正确拼音　{miss.word.pinyin}</p>
            <button className="primary-button" autoFocus disabled={busy} onClick={()=>void store({next:{...f,rev:f.rev+1,feedback:undefined,banner:"重新出发，稳住节奏。"}})}>继续 →</button>
          </div>:fork(f)?<div className="air-fork">
            <h2>第 {f.leg} 段完成，选择下一条航线</h2><p>{f.banner}</p>
            <div>{(["calm","storm"] as const).map(r=><button key={r} disabled={busy} onClick={()=>void store({next:steer(f,r,snapshot.mistakes)})}>
              <strong>{r==="calm"?"1　平流线":"2　风暴线"}</strong>
              <span>{r==="calm"?(f.lives===3?"耐久已满，按常速飞行":"恢复 1 格耐久，常速飞行"):"每题少 4 秒，本段得分 ×2"}</span></button>)}</div>
          </div>:<>
            <div className="air-meter"><i style={{width:100*remaining/timeLimit(f)+"%",background:remaining<=4000?"#ed7656":undefined}}/></div>
            <div className="air-row air-question">
              <div><small>{word.focus?"错词返场":"目标词语"} · {Math.ceil(remaining/1000)} 秒</small><h2>{word.text}</h2>{word.context && <small>语境 · {word.context}</small>}</div>
              <input ref={input} aria-label="输入目标拼音" autoComplete="off" spellCheck={false} value={draft} readOnly={busy}
                placeholder="输入带调拼音，按 Enter" maxLength={55}
                onChange={e=>{text.current=e.target.value;setDraft(e.target.value);}}
                onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing&&!e.repeat){e.preventDefault();submit();}}}/>
              <button className="primary-button" disabled={busy||!draft.trim()} onClick={()=>submit()}>提交</button>
              <button className="text-link" disabled={busy} onClick={()=>submit(true)}>跳过</button>
            </div>
            <div className="air-row air-banner"><span key={f.turns} role="status">{f.banner}{voiceNotice && " · "+voiceNotice}</span><span>Lv.{growth.level}　任务 {growth.done} / 3</span></div>
          </>}
      </div>
    </section>
    {!!f.misses.length&&!f.active && <section className="panel air-log"><h3>本局错词 · 最近 40 个不同词语</h3>
      {f.misses.map(m=><div key={m.word.text}><b>{m.word.text}</b><span>{m.typed||"未输入"}</span><span>{m.word.pinyin}</span><span>{m.tags.join(" · ")}</span></div>)}</section>}
  </div>;
}
