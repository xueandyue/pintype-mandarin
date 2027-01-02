import { convert } from "pinyin-pro";
import { contextualTokens, readingBank, reviewContext } from "./articles";
import { analyzePinyin, canonicalPinyin, readingUnits, validateReading } from "./pinyin";
import type { Article, Attempt, AttemptInput, FlowError, FlowRun, TrainingItem } from "./types";

export type Glyph = { text: string; pinyin: string; context: string; sentence: string; sentenceId: number; review?:string; after: string };

export const marked = (py: string) => convert(py.replace(/5\b/g, "").replaceAll("v","ü"), {format:"numToSymbol"});
export function glyphs(article: Article) {
  const cells: Glyph[] = [];
  let sentenceId = 0;
  let previousEnd = 0;
  for (const token of contextualTokens(article)) {
    const problem = validateReading(token.text, token.pinyin);
    if (problem) throw new Error("请先校对「" + token.text + "」的拼音。" + problem);
    const sounds = canonicalPinyin(token.pinyin).split(" ");
    const chars = readingUnits(token.text,sounds)!;
    const sentence = token.sentence ?? token.text;
    const end = token.end ?? token.text.length;
    const after = sentence.slice(end).match(/^[，。！？、；：,.!?…]+/u)?.[0] ?? "";
    let start = token.start ?? 0;
    // Offsets restart even when consecutive sentences have identical text.
    if (start < previousEnd || cells[cells.length - 1]?.sentence !== sentence) sentenceId++;
    previousEnd = end;
    chars.forEach((text, i) => {
      // Retain a small window even for unpunctuated imports.
      const context = [...sentence.slice(Math.max(0,start-18),start+text.length+18)].filter(c=>c.length>1 || !/[\uD800-\uDFFF]/.test(c)).join("").trim();
      const review=sentence.indexOf(text)!==sentence.lastIndexOf(text) ? reviewContext(sentence,start,text) : context;
      cells.push({ text, pinyin: sounds[i], context, sentence, sentenceId, review, after: i===chars.length-1 ? after : "" });
      start += text.length;
    });
  }
  if (!cells.length) throw new Error("没有可练习的汉字，请先在文章训练中校对。");
  return cells;
}

export function newRun(article: Article, total: number, plain=false): FlowRun {
  return { rev:0, articleRevision:article.revision??0, plain, id: crypto.randomUUID(), articleId: article.id, title: article.title, total, cursor: 0,
    elapsed: 0, missed: 0, streak: 0, best: 0, errors: [], updated: new Date().toISOString() };
}

export function flowAnswer(run: FlowRun, cell: Glyph, typed: string, elapsed: number, hint=false): AttemptInput & { flow: FlowRun } {
  const result = analyzePinyin(cell.pinyin, typed,run.plain);
  const tags = hint ? ["非独立作答"] : typed ? result.tags : ["主动跳过"];
  const first = !run.correcting;
  const error: FlowError = {text: cell.text, pinyin: cell.pinyin, typed, context: cell.review ?? cell.context, tags};
  const keep = first && !result.correct && run.errors.length < 80 &&
    !run.errors.some(e => e.text===cell.text && e.pinyin===cell.pinyin);
  const streak = first && result.correct ? run.streak+1 : 0;
  const answerId="flow:"+crypto.randomUUID();
  const flow: FlowRun = {
    ...run, baseElapsed:run.elapsed, replaces:run.rev===0 ? run.replaces : undefined, parentId:run.answerId, answerId, rev:(run.rev??0)+1, cursor: run.cursor + Number(result.correct), elapsed,
    missed: run.missed + Number(first && !result.correct), streak, best: Math.max(run.best,streak),
    errors: keep ? [...run.errors, error] : run.errors,
    correcting: result.correct ? undefined : error, updated: new Date().toISOString()
  };
  return { flow, event_id: answerId, mode: (first ? "" : "retry:") + (run.plain ? "plain:flow" : "flow"),
    item_text: cell.text, expected: cell.pinyin, typed, correct: result.correct, context: cell.review ?? cell.context,
    elapsed_ms: Math.max(0, elapsed-run.elapsed), tags };
}

export function metrics(run: FlowRun, elapsed=run.elapsed) {
  const attempted = run.cursor + Number(!!run.correcting);
  const accuracy = attempted ? Math.round(100*(attempted-run.missed)/attempted) + "%" : "—";
  const speed = elapsed >= 1000 ? Math.round(run.cursor * 60000 / elapsed) : "—";
  const seconds = Math.floor(elapsed / 1000);
  const clock = [Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,"0")).join(":");
  return { accuracy, speed, clock };
}

// Old runs kept only the first miss per (text, pinyin). Compare all possible
// placements with the stored counters. A complete first-answer trace can
// disambiguate repeated characters without guessing their position.
function migratedBest(run:FlowRun,at:number,attempts:Attempt[]) {
  const cells=glyphs(readingBank()[-run.articleId-1]);
  const pair=cells[at];
  cells.splice(at,1,{...pair,text:"会",pinyin:"hui4"},{...pair,text:"儿",pinyin:"er5"});
  const count=run.cursor+Number(!!run.correcting);
  cells.length=count;
  // These were the other changed syllables in the two legacy articles.
  const oldSounds:Record<string,string>={"字":"zi4","尝":"chang2","方":"fang1"};
  const keys=cells.map(c=>c.text+" "+(oldSounds[c.text]??c.pinyin));
  const errors=run.errors.map(e=>e.text+" "+e.pinyin);
  const matches=(i:number,j:number)=>keys[i]===errors[j] && cells[i].context===run.errors[j].context;
  const results=new Set<number>();
  const visited=new Set<string>();
  function visit(i:number,j:number,missed:number,streak:number,best:number,merged:number,peak:number,trace?:Attempt[]) {
    if(results.size>1 || missed>run.missed || best>run.best || run.missed-missed>count-i || errors.length-j>run.missed-missed) return;
    if(i===count) {
      if(j===errors.length && missed===run.missed && best===run.best && streak===run.streak) results.add(peak);
      return;
    }
    const state=[i,j,missed,streak,best,merged,peak].join(",");
    if(visited.has(state)) return;
    visited.add(state);
    const last=i===count-1;
    const correct=trace?.[i].correct;
    const repeated=errors.indexOf(keys[i]);
    const first=matches(i,j);
    if(correct!==true && (!last || run.streak===0) && (first || (repeated>=0 && repeated<j))) {
      visit(i+1,j+Number(first),missed+1,0,best,0,peak,trace);
    }
    if(correct!==false && !(last && run.correcting)) {
      // Count 会儿 only after both first answers are correct.
      const next=i===at ? merged : i===at+1 && !streak ? 0 : merged+1;
      visit(i+1,j,missed,streak+1,Math.max(best,streak+1),next,Math.max(peak,next),trace);
    }
  }
  const solve=(trace?:Attempt[])=>{
    visited.clear();
    visit(0,0,0,0,0,0,0,trace);
  };
  solve();
  if(results.size>1 && attempts.length) {
    const mode=run.plain ? "plain:flow" : "flow";
    const rows=attempts.filter(a=>a.mode===mode).reverse();
    results.clear();
    for(let start=0;start+count<=rows.length;start++) {
      if(!cells.every((c,i)=>rows[start+i].item_text===c.text && rows[start+i].expected===keys[i].slice(c.text.length+1))) continue;
      const trace=rows.slice(start,start+count);
      // The old table has no run id. Reject unrelated previous playthroughs.
      if(Math.abs(Date.parse(trace[count-1].created_at)-Date.parse(run.updated))<=30000) solve(trace);
    }
  }
  return results.size===1 ? [...results][0] : undefined;
}

// Only two legacy built-in routes contained 一会儿. Keep old event IDs,
// revision and elapsed time so pending answers still use optimistic locking.
export function compactRun(run:FlowRun,total:number,attempts:Attempt[]=[]) {
  const at=run.articleId===-29 && total===79 ? 56 : run.articleId===-51 && total===74 ? 38 : -1;
  if(at<0 || run.total!==total+1 || run.cursor>=run.total) return run;
  const cursor=run.cursor-Number(run.cursor>at);
  const isPair=(e:FlowError)=>["会","儿"].includes(e.text) && e.context.includes("一会儿");
  const merged=(e:FlowError)=>({...e,text:"会儿",pinyin:"huir4"});
  const first=run.errors.find(isPair);
  const pairMisses=new Set(run.errors.filter(isPair).map(e=>e.text));
  const errors=run.errors.filter(e=>!isPair(e) || e===first).map(e=>e===first ? merged(e) : e);
  // A pause after correcting 会 but before 儿 must resume as a retry.
  const pending=run.correcting ?? (run.cursor===at+1 ? first : undefined);
  const correcting=pending && cursor===at ? merged(pending) : pending;
  const missed=run.missed-Number(pairMisses.size===2);
  const crosses=run.cursor>at && run.cursor-run.streak<=at+1 && run.streak>0;
  const streak=crosses ? run.streak-1 : run.streak;
  // Combining two positions can shorten the old maximum by at most one.
  // When the old summary has several solutions, keep a guaranteed lower bound.
  const exact=run.cursor<=at || !run.best || pairMisses.size===2 ? run.best
    : !run.missed ? run.best-Number(crosses && run.streak===run.best)
    : migratedBest(run,at,attempts);
  const best=exact ?? run.best-1;
  const legacyBest=exact===undefined ? run.best : undefined;
  return {...run,total,cursor,errors,correcting,legacyBest,missed:Math.min(missed,cursor+Number(!!correcting)),
    streak:Math.min(cursor,streak),best:Math.min(cursor,Math.max(best,streak))};
}

export function resumeReadings(run:FlowRun,cells:Glyph[]) {
  if(run.articleId>=0) return run;
  const update=(e:FlowError,cell?:Glyph)=> {
    const matches=cell ? [cell] : cells.filter(c=>c.text===e.text && (c.context===e.context || c.review===e.context));
    if(matches.length!==1 || matches[0].text!==e.text) return e;
    const target=matches[0];
    return {...e,context:target.review??target.context,pinyin:target.pinyin};
  };
  const errors=run.errors.map(e=>update(e,run.correcting && e.context===run.correcting.context &&
    e.text===run.correcting.text && e.pinyin===run.correcting.pinyin ? cells[run.cursor] : undefined));
  return {...run,errors:errors.filter((e,i)=>errors.findIndex(x=>x.text===e.text && x.pinyin===e.pinyin)===i),
    correcting:run.correcting ? update(run.correcting,cells[run.cursor]) : undefined};
}

export function rematch(run: FlowRun): TrainingItem[] {
  return run.errors.map((e,i)=>({ id: "flow-review-"+i, text:e.text, pinyin:e.pinyin, context:e.context }));
}
