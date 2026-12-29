import { reviewContext } from "./articles";
import { afterDays, localDay } from "./reviewSchedule";
import type { Attempt, Paper, TrainingItem } from "./types";

export function paperDay(paper:Paper) {
  return paper.completedDay ?? paper.day;
}

// Compare completed papers of the same format, never two attempts on the same day.
export function comparePaper(paper:Paper, papers:Paper[]) {
  const size = paper.items.length;
  if (![40,50].includes(size) || paper.results.length !== size) return;
  const prior = papers.filter(p => p.id !== paper.id && p.items.length === size &&
    p.results.length === size && paperDay(p) < paperDay(paper))
    .sort((a,b) => paperDay(b).localeCompare(paperDay(a)))[0];
  if (!prior) return;
  const right = (p:Paper) => p.results.filter(Boolean).length;
  return { prior, before:right(prior), now:right(paper), change:right(paper)-right(prior) };
}

export function attemptDay(a:Attempt) {
  const raw=a.created_at;
  if(raw.length===10) return raw;
  const time=new Date(raw);
  return Number.isNaN(time.getTime()) ? raw.slice(0,10) : time.toLocaleDateString("sv-SE");
}

// Full timestamps may use different UTC offsets. Legacy date-only rows sort
// at local midnight, not UTC midnight. The database id breaks ties.
function attemptTime(a:Attempt) {
  const raw=a.created_at;
  const time=Date.parse(raw.length===10 ? raw+'T00:00:00' : raw);
  return Number.isNaN(time) ? Date.parse(raw.slice(0,10)+'T00:00:00') : time;
}

// Use the first recorded answer in each window, independent of the database's row order.
export function retest(attempts:Attempt[], today=localDay()) {
  const start = afterDays(today,-13), split = afterDays(today,-6);
  const older = new Map<string,Attempt>(), newer = new Map<string,Attempt>();
  for (const a of attempts) {
    if (a.mode.startsWith("retry:")) continue;
    const day = attemptDay(a);
    if (day < start || day > today) continue;
    const bucket = day < split ? older : newer;
    const key = JSON.stringify([a.mode, a.item_text, a.expected]);
    const prev = bucket.get(key);
    if (prev) {
      const diff = attemptTime(a) - attemptTime(prev);
      if (diff > 0 || (diff === 0 && a.id >= prev.id)) continue;
    }
    bucket.set(key,a);
  }
  let missed = 0, tested = 0, right = 0;
  const errors:Attempt[] = [];
  for (const [key,old] of older) {
    if (old.correct) continue;
    missed++;
    const current = newer.get(key);
    if (!current) continue;
    tested++;
    if (current.correct) right++;
    else errors.push(current);
  }
  return { missed, tested, right, errors };
}

export function promptContext(item:TrainingItem) {
  if(item.context) return item.context;
  if(!item.sentence || item.text===item.sentence || item.start===undefined ||
      item.end===undefined || item.end-item.start!==item.text.length) return;
  return reviewContext(item.sentence,item.start,item.text);
}

export function wrongDeck(items:TrainingItem[], errors:{text:string;expected:string;itemId?:string}[]) {
  const ids=new Set(errors.map(e=>e.itemId).filter(Boolean));
  const legacy=new Set(errors.filter(e=>!e.itemId).map(e=>e.text+"\t"+e.expected));
  const seen=new Set<string>();
  return items.flatMap(item=>{
    const key=item.text+"\t"+item.pinyin;
    if(!ids.has(item.id) && !legacy.delete(key)) return [];
    const context=promptContext(item);
    const prompt=key+"\t"+(context??"");
    if(seen.has(prompt)) return [];
    seen.add(prompt);
    return [{id:item.id,text:item.text,pinyin:item.pinyin,context}];
  });
}
