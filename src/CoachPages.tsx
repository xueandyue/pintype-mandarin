import { useEffect, useMemo, useState } from "react";
import { PaperChange } from "./ProgressCheck";
import { paperDay } from "./outcomes";
import { guides, makePaper, pairDeck, pairs, profile, report, topics, writtenReport } from "./coach";
import { playPronunciation, stopPronunciation } from "./audio";
import { usePreferences } from "./preferences";
import { usePlaybackMessage } from "./usePromptVoice";
import { SpeakingPractice } from "./SpeakingPractice";
import type { Paper, Snapshot, TrainingItem } from "./types";
import "./coach.css";
import { Lesson } from "./Lesson";

export type Drill = (index: number) => void;
const percent = (right:number, count:number) => count ? Math.round(right/count*100) + "%" : "—";
export function SkillTable({ snapshot, onTrain }: {snapshot: Snapshot; onTrain: Drill}) {
  const rows = useMemo(()=>profile(snapshot),[snapshot]);
  return <section className="panel coach-box">
    <div className="section-head"><div><span className="section-kicker">最近 7 天 · 首答</span><h3>专项正确率</h3></div><small>对比前 7 天</small></div>
    <p>声母、韵母和声调只统计能对齐并识别的音节。跳过或查看提示仍计首答错误，不推断具体错音。多音词和听音按整题计分，听音不重复计入拼写专项。无声调全拼只计声母和韵母。</p>
    {rows.map((r,i)=>{
      const diff = r.prior && r.count ? Math.round(100*r.right/r.count)-Math.round(100*r.priorRight/r.prior) : null;
      return <div key={r.skill} className="skill-line">
        <strong>{r.skill==="多音字"?"多音词整题":r.skill}</strong><div className="bar-track"><i style={{width:r.count ? percent(r.right,r.count) : 0}}/></div>
        <b>{percent(r.right,r.count)}</b><span>{r.count ? r.right+" / "+r.count : "尚无记录"}</span>
        <small>{diff===null ? "暂无对比" : (diff>0?"+":"")+diff+" 个百分点"}</small>
        <button className="text-link" onClick={()=>onTrain(i)}>练习 →</button>
      </div>;
    })}
  </section>;
}

export function PaperReport({paper,onTrain,papers}: {paper:Paper;onTrain:Drill;papers?:Paper[]}) {
  const rows=report(paper).sort((a,b)=>a.right/a.count-b.right/b.count);
  const first=rows[0];
  return <section className="panel coach-box">
    <span className="section-kicker">{paperDay(paper)} · {paper.items.length===50?"综合测评":"文字测评"}</span>
    <h2>答对 {paper.results.filter(Boolean).length} / {paper.items.length} 题</h2>
    {papers && <PaperChange paper={paper} papers={papers}/>}
    <p>{first && first.right<first.count ? "建议从「"+first.skill+"」开始练习。":"本次全部答对，可以换一套题巩固。"} 每组按整题首答计分，样本较少时可结合近 7 天记录判断。</p>
    <div className="score-grid">{rows.map(r=><button className="score-cell" key={r.skill} onClick={()=>onTrain(topics.indexOf(r.skill))}><span>{r.skill} ↗</span><b>{r.right} / {r.count}</b></button>)}</div>
    {paper.results.includes(false) && <details><summary>查看本次错题</summary>{paper.items.map((item,i)=>paper.results[i]===false && <p key={i}>{item.text} {item.context && "（"+item.context+"）"} · {paper.answers?.[i] != null && <span>{paper.answers[i] || "跳过"} → </span>}<strong>{item.pinyin}</strong> · {item.skill}</p>)}</details>}
  </section>;
}

export function AssessmentPage({snapshot,onStart,onTrain}: {snapshot:Snapshot;onStart:(paper:Paper)=>void;onTrain:Drill}) {
  const [audio,setAudio]=useState(true);
  const [partial,setPartial] = useState<Paper>();
  const [selected,setSelected]=useState("");
  const done=snapshot.papers.filter(p=>p.results.length===p.items.length);
  const pending=snapshot.papers.filter(p=>p.results.length<p.items.length);
  const paper=done.find(p=>p.id===selected)??done[0];
  return <div className="content-page">
    <div className="page-intro"><div><span className="section-kicker">了解自己的薄弱点</span><h1>能力测评</h1><p>平翘舌 10 题、前后鼻音 10 题、n / l 5 题、声调 10 题、多音字 5 题，可加 10 道听写。</p></div></div>
    <section className="panel coach-box">
      {pending.map(active=><div key={active.id} className="resume-box"><strong>{active.day} · 已完成 {active.results.length} / {active.items.length} 题</strong>{active.results.length>=40 && <button className="secondary-button" onClick={()=>setPartial(writtenReport(active))}>查看文字部分报告</button>}<button className="primary-button" onClick={()=>onStart(active)}>继续测评 →</button></div>)}
      <h3>新测评</h3><p>每题只答一次，完成后查看报告。每次提交自动保存，答错会加入错音库。听写需有本机中文语音或录音。</p>
      <div className="button-row"><div className="segmented">{[true,false].map(v=><button key={String(v)} className={audio===v?"selected":""} onClick={()=>setAudio(v)}>{v?"综合 · 50 题":"纯文字 · 40 题"}</button>)}</div>
      <button className="primary-button" onClick={()=>onStart(makePaper(audio,done.find(p=>p.items.length===(audio?50:40))))}>开始新测评 →</button></div>
    </section>
    {partial && <PaperReport paper={partial} onTrain={onTrain}/>}
    {paper && <><div className="filter-toolbar"><h3>测评记录</h3><select aria-label="查看历史测评" value={paper.id} onChange={e=>setSelected(e.target.value)}>{done.map((p,i)=><option key={p.id} value={p.id}>{paperDay(p)} · {p.results.filter(Boolean).length}/{p.items.length} · 第 {done.length-i} 次</option>)}</select></div><PaperReport paper={paper} papers={snapshot.papers} onTrain={onTrain}/></>}
    <SkillTable snapshot={snapshot} onTrain={onTrain}/>
  </div>;
}

function Articulation({index}:{index:number}) {
  const tones = ["M12 12 H88","M12 41 L88 11","M12 38 Q49 76 88 16","M12 10 L88 55"];
  if (index===7) return <div className="tone-sketch">{tones.map((d,i)=><div key={d}><svg viewBox="0 0 100 66" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"/></svg>{["一声","二声","三声","四声"][i]}</div>)}</div>;
  const labels = index<3 ? ["舌尖靠近上齿背","舌尖向后抬"] : index===3 ? ["气流通过鼻腔","气流从舌两侧通过"] : ["舌尖抵上齿龈","舌根抬向软腭"];
  return <div className="articulation">{labels.map((label,i)=>{
    const back = index>=4 && i===1;
    const curl = index<3 && i===1;
    return <div key={label}><svg viewBox="0 0 148 90" role="img" aria-label={label+"，口腔侧面示意，左为嘴唇"}>
      <path d="M8 37 L21 35 Q51 7 102 21 Q118 24 128 42 L140 41 M8 61 Q22 63 31 74 L125 82" fill="none" stroke="#a8aabc" strokeWidth="3" strokeLinecap="round"/>
      <path d="M21 35 l1 11 h7 l1 -16" fill="#fff" stroke="#a8aabc" strokeWidth="2"/>
      <path d={back?"M30 58 Q78 54 100 23 Q125 32 122 76 L55 72 Z":curl?"M48 32 Q52 56 80 49 Q116 44 122 76 L52 72 Q31 69 48 32Z":index<3?"M31 43 Q72 52 82 51 Q114 48 122 76 L52 72 Q32 63 31 43Z":"M34 28 Q53 49 86 52 Q114 51 122 76 L52 72 Q31 57 34 28Z"} fill="#c6bdf6" stroke="#7765d4" strokeWidth="2"/>
      <circle cx={back?100:curl?48:index<3?31:34} cy={back?23:curl?32:index<3?43:28} r="4" fill="#5743bd"/>
    </svg><span><b>{topics[index].split(" / ")[i]}</b> · {label}</span></div>;
  })}</div>;
}
export function ContrastPage({initial,onStart}: {initial:number;onStart:(items:TrainingItem[],title:string)=>void}) {
  const [index,setIndex]=useState(initial);
  const [playing,setPlaying]=useState(false);
  const [recording,setRecording]=useState(false);
  const [status,setStatus]=usePlaybackMessage(usePreferences().volume);
  const [example,setExample]=useState(0);
  const block=Math.floor(example/8);
  const pair=pairs[index][example];
  useEffect(()=>()=>stopPronunciation(),[]);
  async function listen(items:TrainingItem[], speed=1) {
    setPlaying(true);
    try {
      for (const item of items) {
        setStatus("正在播放「"+item.text+"」");
        const source=await playPronunciation(item,speed,{single:items.length>1});
        setStatus(source);
      }
    }
    catch (e) {setStatus(e instanceof Error?e.message:"语音不可用，请尝试拼写练习。");}
    finally {setPlaying(false);}
  }
  return <div className="content-page">
    <div className="page-intro"><div><span className="section-kicker">听差别，练发音</span><h1>易混音对比</h1><p>选一组字，先交替听，再录下自己的读音。熟悉后试试盲听辨音。</p></div></div>
    <div className="coach-tabs">{guides.map((_,i)=><button key={i} disabled={playing||recording} className={index===i?"active":""} onClick={()=>{setIndex(i);setExample(0);setStatus("");}}>{topics[i]}</button>)}</div>
    <section className="panel coach-box">
      <div className="section-head"><h3>{topics[index]} · 发音教学</h3><span className="soft-label">{example+1} / {pairs[index].length}</span></div>
      <p>{guides[index]}</p>
      <Articulation index={index}/>
      <Lesson key={index} index={index} disabled={playing||recording} listen={listen}/>
      <div className="pair-grid">{pair.map(item=><button className="score-cell" key={item.id} disabled={playing || recording} onClick={()=>void listen([item])}><strong>{item.text}</strong><b>{item.pinyin}</b><span>▶ 单独听</span></button>)}</div>
      <div className="coach-tabs"><select aria-label="选择对比组" disabled={playing||recording} value={block} onChange={e=>{setExample(Number(e.target.value)*8);setStatus("");}}>{Array.from({length:Math.ceil(pairs[index].length/8)},(_,i)=><option key={i} value={i}>第 {i+1} 组</option>)}</select>{pairs[index].slice(block*8,block*8+8).map((p,i)=><button key={i} disabled={playing||recording} className={example===block*8+i?"active":""} onClick={()=>{setExample(block*8+i);setStatus("");}}>{p[0].text} · {p[1].text}</button>)}</div>
      <div className="button-row"><button className="secondary-button" disabled={playing || recording} onClick={()=>void listen([...pair,...pair])}>▶ 交替听两遍</button><span role="status">{status}</span></div>
      <SpeakingPractice items={pair} disabled={playing} key={index+"-"+example} onRecordingChange={setRecording}/>
      <div className="button-row coach-actions"><button className="secondary-button" disabled={playing||recording} onClick={()=>onStart(pairDeck(index,false,block),topics[index]+" · 看字拼写")}>看字拼写</button><button className="primary-button" disabled={playing||recording} onClick={()=>onStart(pairDeck(index,true,block),topics[index]+" · 盲听辨音")}>开始盲听辨音 →</button></div>
    </section>
  </div>;
}
