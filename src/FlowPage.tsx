import {usePreferences} from "./preferences";
import {usePlaybackMessage,usePromptVoice} from "./usePromptVoice";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { plainLetters, spelling, inputStatus } from "./pinyin";
import { SpeedTrend } from "./SpeedTrend";
import { readingBank, scenes } from "./readingBank";
import { compactRun, flowAnswer, glyphs, marked, metrics, newRun, rematch, resumeReadings, type Glyph } from "./flow";
import { flushFlow, pendingArticle, queueFlow, flowQueueKeys, flowConflicts, isFlowConflict } from "./flowStorage";
import { loadSnapshot, saveFlowTime } from "./storage";
import { playPronunciation, stopPronunciation } from "./audio";
import type { Article, FlowRun, Snapshot, TrainingItem, SpeedDay } from "./types";
import "./flow.css";

type Props = {
  plain: boolean;
  snapshot: Snapshot;
  initial?: Article;
  onLock: (active: boolean) => void;
  onRefresh: () => Promise<void>;
  onReview: (items: TrainingItem[]) => void;
  onImport: () => void;
};
type Round = { article: Article; cells: Glyph[]; run: FlowRun };

export function FlowHistory({runs,days,initialPlain}:{runs:FlowRun[];days:SpeedDay[];initialPlain?:boolean}) {
  const [plain,setPlain]=useState(initialPlain??!!runs.find(r=>r.cursor===r.total)?.plain);
  useEffect(()=>{if(initialPlain!==undefined) setPlain(initialPlain);},[initialPlain]);
  const records = runs.filter(r=>r.cursor===r.total && !!r.plain===plain).slice(0,10);
  return <><SpeedTrend days={days} plain={plain} onMode={setPlain}/>
    {!!records.length && <section className="panel flow-history">
    <div className="section-head"><h3>连打记录 · {plain?"无声调全拼":"带声调"}</h3><small>最近 {records.length} 次完篇 · 含纠正用时</small></div>
    <div className="flow-row"><span>文章</span><span>字数</span><span>字 / 分</span><span>首答正确率</span><span>用时</span><span>完成日期</span></div>
    {records.map(r=>{
      const {accuracy,speed,clock}=metrics(r);
      return <div className="flow-row" key={r.id}><strong title={r.title}>{r.title}</strong><span>{r.total}</span>
        <b>{speed}</b><span>{accuracy}</span><span>{clock}</span><span>{new Date(r.updated).toLocaleDateString("zh-CN")}</span></div>;
    })}
  </section>}</>;
}

export function FlowPage({snapshot,initial,plain,onLock,onRefresh,onReview,onImport}:Props) {
  const [scene,setScene]=useState("");
  const [search,setSearch]=useState("");
  const [limit,setLimit]=useState(6);
  const [round,setRound]=useState<Round>();
  const [problem,setProblem]=useState("");
  const pool=useMemo(()=>[...snapshot.articles,...readingBank()],[snapshot.articles]);
  const active=(id:number)=>snapshot.flows.find(r=>r.articleId===id && !!r.plain===plain && r.cursor<r.total);
  const filtered=useMemo(()=>pool.filter(a=>(!scene || (scene==="mine" ? a.id>0 : "type" in a && a.type===scene)) &&
    (a.title+a.content).includes(search.trim())).sort((a,b)=>Number(!!active(b.id))-Number(!!active(a.id))),[pool,scene,search,snapshot.flows,plain]);
  const starting=useRef(false);
  async function start(article:Article) {
    if(starting.current) return;
    starting.current=true;
    onLock(true);
    try {
      if(flowQueueKeys().some(k=>localStorage.getItem(k))) {
        try {await flushFlow();}
        catch(error) {
          if(pendingArticle(article.id,plain))
            throw Error("还有上次连打的记录等待保存，请重试。"+String(error));
        }
      }
      const latest=await loadSnapshot();
      if(article.id>0) {
        const current=latest.articles.find(a=>a.id===article.id);
        if(!current) {await onRefresh();throw Error("文章已删除，请重新选文。");}
        article=current;
      }
      const cells=glyphs(article);
      const previous=latest.flows.find(r=>r.articleId===article.id && !!r.plain===plain && r.cursor<r.total);
      const saved=previous && compactRun(previous,cells.length,latest.attempts);
      const compatible=saved && saved.total===cells.length && (saved.articleRevision??0)===(article.revision??0);
      const run=compatible ? {...resumeReadings(saved,cells),title:article.title} : {...newRun(article,cells.length,plain),replaces:saved?.id};
      setProblem("");
      setRound({article,cells,run});
      window.scrollTo(0,0);
    } catch(error) {
      onLock(false);
      setRound(undefined);
      setProblem(error instanceof Error ? error.message : String(error));
      window.scrollTo(0,0);
    }
    finally {starting.current=false;}
  }
  useEffect(()=>{ if(initial) void start(initial); },[initial]);
  if (round) return <FlowPractice key={round.run.id} round={round} onRefresh={onRefresh}
    onFinished={()=>onLock(false)} onBack={()=>{onLock(false);setRound(undefined);window.scrollTo(0,0);}}
    resumeAgain={!!active(round.article.id)} onAgain={()=>start(round.article)}
    onReview={onReview}/>;
  const conflicts=flowConflicts();
  async function exportConflicts() {
    const json=JSON.stringify(conflicts,null,2);
    if(isTauri()) {
      try {
        setProblem("");
        const path=await invoke<string|null>("export_file",{name:null,csv:null,conflicts:json});
        if(path) window.alert("冲突记录已保存到 "+path);
      } catch(e) {setProblem(String(e));}
      return;
    }
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([json],{type:"application/json"}));
    link.download="PinType-连打冲突记录.json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  return <div className="content-page flow-page">
    <div className="page-intro"><div><span className="section-kicker">按自己的节奏练习</span>
      <h1>连续打字</h1><p>{plain?"直接连写全拼，拼对一个字自动前进，不用按空格或回车。":"输入一个音节和声调数字，光标自动移到下一个字。打错时原地改正。"}</p></div>
      <button className="secondary-button" onClick={onImport}>导入文章</button></div>
    {conflicts.length>0 && <p role="status">有 {conflicts.length} 条连打记录与已保存进度冲突，已单独保留，未计入成绩。
      <button className="text-link" onClick={exportConflicts}>导出冲突记录</button></p>}
    <section className="panel flow-demo">
      <div className="flow-sample">{[["深","shēn"],["圳","zhèn"],["是","shì"],["一",""],["座",""]].map(([ch,py],i)=>
        <span key={ch} className={i<3?"past":i===3?"current":""}><small>{py}</small>{ch}</span>)}</div>
      <div><h3>试试一口气打完一句话</h3><p>切到英文输入法，直接键入 <b>{plain?"shenzhenshi":"shen1zhen4shi4"}</b>。<br/>{plain?"拼错可退格修改，":"轻声用 5 或 0，"}ü 用 v，标点自动略过。</p>
      <button className="text-link" onClick={()=>start(readingBank()[1])}>{active(-2)?"继续":"开始"}《深圳的一天》 →</button></div>
    </section>
    {problem && <p role="alert" className="inline-error">{problem}</p>}
    <div className="section-head"><h3>选择文章 · {filtered.length}</h3>
      <input className="search-input" aria-label="搜索连打文章" placeholder="搜索标题或内容" value={search} onChange={e=>{setSearch(e.target.value);setLimit(6);}}/></div>
    <div className="coach-tabs">{["",...scenes,"mine"].map(s=><button key={s} className={s===scene?"active":""}
      onClick={()=>{setScene(s);setSearch("");setLimit(6);}}>{s==="mine"?"我的文章":s||"全部"}</button>)}</div>
    <div className="flow-list">{filtered.slice(0,limit).map(a=>{
      const previous=active(a.id);
      const size=a.tokens.reduce((sum,t)=>sum+t.pinyin.trim().split(/\s+/).length,0);
      const saved=previous && compactRun(previous,size);
      return <button key={a.id} className="panel flow-choice" onClick={()=>start(a)}>
        <span className="flow-info">{a.id>0?"我的文章":readingBank()[-a.id-1].type} · {size} 音节</span>
        <strong>{a.title}</strong><span>{a.content.slice(0,64)}</span>
        <b>{saved?"继续连打 · "+saved.cursor+" / "+size:"开始连打"} →</b>
      </button>;
    })}</div>
    {!filtered.length && <p className="stats-empty">没有匹配的文章。可以更换分类或导入自己的文章。</p>}
    {filtered.length>limit && <button className="secondary-button" onClick={()=>setLimit(n=>n+12)}>显示更多文章</button>}
    <FlowHistory runs={snapshot.flows} days={snapshot.speed_days} initialPlain={plain}/>
  </div>;
}

type PracticeProps = {
  round: Round; resumeAgain:boolean; onFinished:()=>void; onBack:()=>void; onAgain:()=>void; onRefresh:()=>Promise<void>;
  onReview:(items:TrainingItem[])=>void;
};

function FlowPractice({round,resumeAgain,onFinished,onBack,onAgain,onRefresh,onReview}:PracticeProps) {
  const {cells}=round;
  const [run,setRun]=useState(round.run);
  const [draft,setDraft]=useState("");
  const [paused,setPaused]=useState(false);
  const [problem,setProblem]=useState("");
  const prefs=usePreferences();
  const [message,setMessage]=usePlaybackMessage(prefs.volume);
  const [busy,setBusy]=useState(false);
  const [elapsed,setElapsed]=useState(run.elapsed);
  const input=useRef<HTMLInputElement>(null);
  const clock=useRef({base:run.elapsed,since:0});
  const [unsaved,setUnsaved]=useState(false);
  const failure=useRef<ReturnType<typeof flowAnswer> | undefined>(undefined);
  const latest=useRef("");
  const justComposed=useRef<string|null>(null);
  const done=run.cursor===run.total;
  const cell=cells[run.cursor];
  const context=cell?.context;
  const replayContext=useCallback(()=>{
    if(!context) return;
    const ticket=latest.current;
    void playPronunciation({id:"flow",text:context,pinyin:"",context})
      .then(source=>{ if(ticket===latest.current) setMessage(source); })
      .catch(e=>{
        const reason=e instanceof Error ? e.message : String(e);
        if(ticket===latest.current && !reason.includes("取消")) setMessage(reason);
      });
  },[context]);
  usePromptVoice("flow",cell && !paused && !problem ? {text:cell.sentence,pinyin:""} : undefined,cell?.sentenceId,replayContext);
  const {accuracy,speed,clock:time}=metrics(run,elapsed);
  const now=()=>Math.round(clock.current.base+(clock.current.since ? performance.now()-clock.current.since : 0));
  function begin() { if(!clock.current.since) clock.current.since=performance.now(); }
  function pause() {
    clock.current={base:now(),since:0};
    setElapsed(clock.current.base);
    setPaused(true);
    stopPronunciation();
  }
  useEffect(()=>{
    if(done || paused) return;
    input.current?.focus();
    const timer=window.setInterval(()=>setElapsed(now()),250);
    const key=(e:KeyboardEvent)=>{if(e.key==="Escape" && !e.isComposing) pause();};
    const hide=()=>{ if(document.hidden) pause(); };
    window.addEventListener("keydown",key);
    window.addEventListener("blur",pause);
    document.addEventListener("visibilitychange",hide);
    return ()=>{
      clearInterval(timer);
      window.removeEventListener("keydown",key);
      window.removeEventListener("blur",pause);
      document.removeEventListener("visibilitychange",hide);
      stopPronunciation();
    };
  },[done,paused]);

  function persist(answer:ReturnType<typeof flowAnswer>) {
    setBusy(true);
    latest.current=answer.event_id!;
    try {
      const saving=queueFlow(answer);
      setUnsaved(false);
      setRun(answer.flow);
      setDraft("");
      setElapsed(answer.flow.elapsed);
      setMessage("");
      if(answer.flow.cursor===answer.flow.total) {
        clock.current={base:answer.flow.elapsed,since:0};
        stopPronunciation();
      }
      void saving.then(async()=>{
        if(latest.current!==answer.event_id) return;
        failure.current=undefined;
        if(answer.flow.cursor===answer.flow.total) { await onRefresh(); onFinished(); }
        setBusy(false);
      }).catch(error=>{
        if(latest.current!==answer.event_id) return;
        // Failed writes remain in the durable queue. Replaying is idempotent.
        failure.current=answer;
        pause();
        setProblem(String(error));
        setBusy(false);
      });
    } catch(error) {
      setUnsaved(true);
      failure.current=answer;
      pause();
      setProblem(String(error));
      setBusy(false);
    }
  }
  function submit(value:string,hint=false) {
    if(paused || done || problem) return;
    begin();
    persist(flowAnswer(run,cell,value.trim(),now(),hint));
  }
  async function leave() {
    if(busy) return;
    setBusy(true);
    try {
      if (!done && clock.current.base > run.elapsed) await saveFlowTime({...run, elapsed:clock.current.base});
      await onRefresh(); onBack();
    }
    catch(error) {setProblem(String(error));setBusy(false);}
  }
  function change(value:string) {
    if(!value.trim()) {setDraft("");setMessage("");return;}
    if(run.plain) {
      const letters=plainLetters(value);
      if(!/^[a-z]+$/.test(letters)) {setMessage("无声调全拼只输入字母，ü 请用 v。");return;}
      begin();
      setMessage("");
      if(letters===spelling(cell.pinyin)) submit(letters);
      else setDraft(letters);
      return;
    }
    if(!/^[a-züvāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ:]+[0-5]?$/i.test(value)) {
      setMessage("请切换到英文输入法，一次输入一个音节，声调用 1 至 5。");
      return;
    }
    begin();
    setMessage("");
    if(/[0-5]$/.test(value)) submit(value);
    else setDraft(value);
  }
  if(problem && unsaved && failure.current) return <section className="panel flow-stop" role="alert">
    <h2>这次答案尚未保存</h2>
    <p>「{failure.current.item_text}」{failure.current.typed || "查看提示"} 只保留在当前窗口。请勿关闭窗口，释放本机存储空间后重试。</p>
    <p>{problem}</p>
    <button className="primary-button" disabled={busy} onClick={()=>{
      setProblem("");
      if(failure.current) persist(failure.current);
    }}>重试保存</button>
    <button className="text-link" disabled={busy} onClick={async()=>{
      if(!window.confirm("这次答案未能暂存，返回后无法找回。确定放弃这次答案吗？")) return;
      setBusy(true);
      try {await onRefresh();onBack();} catch(e) {setProblem(String(e));setBusy(false);}
    }}>放弃这次答案并返回</button>
  </section>;
  if(isFlowConflict(problem)) return <section className="panel flow-stop" role="alert">
    <h2>请从最新进度继续</h2><p>{problem}</p>
    <button className="primary-button" disabled={busy} onClick={async()=>{
      setBusy(true);
      try {await onRefresh(); onBack();}
      catch(e){setProblem("连打进度已变化，读取失败。"+String(e));setBusy(false);}
    }}>重新读取最新进度</button></section>;
  if(problem) return <section className="panel flow-stop"><h2>保存或刷新中断</h2><p>{problem}</p>
    <button className="primary-button" disabled={busy} onClick={()=>{
      setProblem("");
      if(failure.current) persist(failure.current);
      else void leave();
    }}>重试</button>
    <button className="text-link" disabled={busy} onClick={async()=>{
      try {await onRefresh(); onBack();} catch(e){setProblem(String(e));}
    }}>{failure.current?"保留待保存记录并返回选文":"返回选文"}</button></section>;
  if(done && busy) return <section className="panel flow-stop" role="status">正在保存连打成绩…</section>;
  if(done) return <div className="content-page">
    <section className="panel flow-result"><span className="section-kicker">完成连打 · {run.plain?"无声调全拼":"带声调"} · {run.total} 音节</span>
      <h1>{run.title}</h1><div className="flow-metrics">
      <div><b>{speed}</b>字 / 分</div><div><b>{accuracy}</b>首答正确率</div><div><b>{run.legacyBest && run.best<run.legacyBest ? '≥' : ''}{run.best}</b>最高连对</div><div><b>{time}</b>用时</div></div>
      {run.legacyBest && run.best<run.legacyBest ? <p>旧版最高连对为 {run.legacyBest}。合并“会儿”后，逐题记录不足，显示可确认的最低值。</p> : null}
      <p>{run.missed ? "有 "+run.missed+" 个位置首次未答对，已全部改正。" : "所有字都一次打对了。"}</p>
      <div className="button-row">
        {!!run.errors.length && <button className="primary-button" disabled={busy} onClick={()=>onReview(rematch(run))}>带调重练错字 · {run.errors.length}</button>}
        <button className="secondary-button" disabled={busy} onClick={onAgain}>{resumeAgain?"继续上次进度":"再打一次"}</button>
        <button className="text-link" disabled={busy} onClick={onBack}>{busy?"保存中…":"返回选文"}</button>
      </div>
    </section>
    {!!run.errors.length && <section className="panel flow-history"><h3>首答错音 · 按字和读音合并，最多列出 80 项</h3>
      {run.errors.map(e=><div className="flow-mistake" key={e.text+e.pinyin}><strong>{e.text}</strong>
        <span>{e.context}</span><span>{e.typed||"查看提示"} → <b>{e.pinyin}</b></span><small>{e.tags.join(" · ")}</small></div>)}</section>}
  </div>;
  if(paused) return <section className="panel flow-stop"><span className="section-kicker">{run.title} · {run.cursor} / {run.total} 音节</span>
    <h2>计时已暂停</h2><p>已提交的字会保存，下次可从当前位置继续。</p>
    <div className="button-row"><button className="primary-button" autoFocus onClick={()=>setPaused(false)}>继续连打</button>
    <button className="secondary-button" disabled={busy} onClick={()=>void leave()}>保存并返回</button></div></section>;

  const start=Math.floor(run.cursor/8)*8;
  const mistake=run.correcting;
  const live=inputStatus(cell.pinyin,draft,!!run.plain);
  const off=prefs.live && live.wrong;
  const letters=spelling(cell.pinyin);
  const feedback=draft && !prefs.live ? "" : !draft && cell.text.endsWith("儿") && cell.text.length>1 ? (run.plain?"儿化连写，韵母后加 r。":"儿化连写，韵母后加 r，再输入声调数字。") : off ? "拼写有偏差，退格修改或按 Enter 提交。" : prefs.tones && live.needsTone ? "拼写匹配，请补上声调。" :
    draft ? (live.done ? "按空格或 Enter 提交。" : "当前拼写匹配，继续输入。") :
    run.cursor ? (run.plain?"拼对一个字自动前进，无需空格。":"输入声调数字后自动前进，标点无需输入。") : "英文输入法 · 首次键入开始计时 · 查看提示记为首答错误";
  return <div className="content-page flow-practice">
    <div className="section-head"><div><span className="section-kicker">{run.plain?"无声调全拼":"带声调连打"} · {run.cursor} / {run.total} 音节</span><h2>{run.title}</h2></div>
      <button className="secondary-button" onClick={pause}>暂停 / 返回　Esc</button></div>
    <div className="flow-track"><i style={{width:(run.cursor/run.total*100)+"%"}}/></div>
    <div className="flow-metrics"><div><b>{speed}</b>字 / 分</div><div><b>{accuracy}</b>首答正确率</div>
      <div><b>{run.streak}</b>连续正确</div><div><b>{time}</b>用时</div></div>
    <section className="panel flow-sheet" onClick={()=>input.current?.focus()}>
      <div className="flow-context">{cell.context}</div>
      <div className="flow-glyphs">{cells.slice(start,start+16).map((g,i)=>{
        const at=start+i;
        const current=at===run.cursor;
        return <span key={at} data-rhotic={g.text.endsWith("儿") && g.text.length>1 || undefined} className={at<run.cursor?"past":current?(mistake||off)?"current missed":"current":""}>
          <small>{at<run.cursor || (current && mistake)?marked(g.pinyin):current?draft:""}</small>
          {g.text}<em>{g.after}</em></span>;
      })}</div>
      <div className={"flow-input"+(off||mistake?" needs-fix":"")}>
        <strong>{cell.text}</strong>
        <input ref={input} aria-label={"输入「"+cell.text+"」的拼音"} value={draft} spellCheck={false} autoComplete="off"
          placeholder={run.plain?"全拼连写，无需声调":"输入拼音和声调数字"} maxLength={12}
          onPaste={e=>{e.preventDefault();setMessage("连打按实际输入计时，请逐字键入。");}}
          onChange={e=>{if((e.nativeEvent as InputEvent).isComposing) return; if(justComposed.current!==null){const last=justComposed.current;justComposed.current=null;if(last===e.target.value) return;} change(e.target.value);}}
          onCompositionEnd={e=>{const value=e.currentTarget.value;justComposed.current=value;if(value!==draft) change(value);}}
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing) return;
            if(e.key==="Enter" || e.key===" ") {e.preventDefault();if(draft && !e.repeat) submit(draft);}
          }}/>
        <button className="text-link" onClick={replayContext}>听语境</button>
        {!mistake && <button className="text-link" onClick={()=>submit("",true)}>不会，提示</button>}
      </div>
      <div className="flow-feedback" role="status">{mistake && <span>{mistake.typed||"已查看提示"} → <b>{run.plain?letters:cell.pinyin}</b>　{mistake.tags.join(" · ")}，请重新输入</span>}
        {message && <div>{message}</div>}
        {!message && (!mistake || draft) && <div className={off?"live-off":draft?"live-match":""}>{feedback}</div>}</div>
    </section>
    <div className="flow-foot">{run.plain?"只需字母　·　ü 用 v　·　提交前修改不记错":"轻声用 5 或 0　·　ü 用 v　·　自动注音「一」「不」按本调或轻声"}　·　离开窗口自动暂停</div>
  </div>;
}
