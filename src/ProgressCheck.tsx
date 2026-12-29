import { useMemo } from "react";
import { comparePaper, paperDay, retest } from "./outcomes";
import type { Paper, Snapshot } from "./types";
import "./outcomes.css";

export function PaperChange({paper,papers}:{paper:Paper;papers:Paper[]}) {
  const result=comparePaper(paper,papers);
  if(!result) return <p>已保留本次基准。另一天完成相同类型的测评后，可对比两次答对的题数。</p>;
  return <p className="paper-change">与 {paperDay(result.prior)} 的同类测评相比，
    上次答对 {result.before} 题，本次答对 {result.now} 题，
    <strong>{result.change===0?"持平":(result.change>0?"多":"少")+"答对 "+Math.abs(result.change)+" 题"}</strong>。两套题的难度可能有差异。</p>;
}

export function ProgressCheck({snapshot,onAssess}:{snapshot:Snapshot;onAssess:()=>void}){
  const data=useMemo(()=>retest(snapshot.recent),[snapshot.recent]);
  const paper=snapshot.papers.find(p=>p.items.length===p.results.length);
  return <section className="panel coach-box outcomes">
    <div className="section-head">
      <div><span className="section-kicker">学习效果 · 两周对照</span><h3>之前答错的题，这次记住了吗？</h3></div>
      <button className="secondary-button" onClick={onAssess}>能力测评 →</button>
    </div>
    <div className="outcome-grid">
      <div><span>前 7 天首次答错</span><strong>{data.missed}</strong> 项</div>
      <div><span>最近 7 天再次遇到</span><strong>{data.tested}</strong> 项</div>
      <div><span>再次遇到时答对</span><strong>{data.tested?data.right+" / "+data.tested:"—"}</strong></div>
    </div>
    <p>{!data.tested && "还没有可对照的题目。"}按同一模式、汉字和读音配对，每周只看第一次作答，带调与无声调分开。即时重练和未再遇到的题目不计入复测结果。</p>
    {!!data.errors.length && <details><summary>再次答错 · {data.errors.length} 项</summary>
      {data.errors.map(a=><p key={a.mode+a.item_text+a.expected}><strong>{a.item_text}</strong>　{a.typed||"未填写"} → {a.expected}{a.mode.startsWith("plain:")?"（无声调练习）":""}</p>)}
    </details>}
    <div className="outcome-paper">
      <h3>{paper ? paperDay(paper)+" · 最近一次"+(paper.items.length===50?"综合":"文字")+"测评" : "建立测评基准"}</h3>
      {paper ? <><b>{paper.results.filter(Boolean).length} / {paper.items.length} 题</b><PaperChange paper={paper} papers={snapshot.papers}/></> :
        <p>先完成一套文字或综合测评，练习一段时间后再做同类测评。这里会显示两次成绩的变化。</p>}
    </div>
    <small>以上记录反映拼写、选音和听写表现，无法直接判断口语发音水平。</small>
  </section>;
}
