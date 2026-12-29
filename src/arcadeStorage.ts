import { invoke, isTauri } from "@tauri-apps/api/core";
import { saveAttempt } from "./storage";
import type { AttemptInput } from "./types";
import type { GameRecord } from "./arcadeEngine";

type Pending = { key: string; kind: "attempt"; value: AttemptInput } | { key: string; kind: "run"; value: GameRecord };
type Queued = Pending & { queuedAt?: number; sequence?: number };
export const QUEUE = "pintype.arcade.pending.v1";
const PREFIX = "pintype.arcade.event.";
const RUNS = "pintype.arcade.runs.v1";
const DAMAGED = 'pintype.arcade.damaged.';
export const isDamagedGameKey=(key:string)=>key.startsWith(DAMAGED);
export function damagedGameKeys() {
  const keys:string[]=[];
  for(let i=0;i<localStorage.length;i++) {
    const key=localStorage.key(i);
    if(key && isDamagedGameKey(key)) keys.push(key);
  }
  return keys;
}

// Move only after preserving the original. Never treat a database failure as
// malformed input: an otherwise valid attempt must remain retryable.
function isolate(key:string,raw:string) {
  localStorage.setItem(DAMAGED+crypto.randomUUID(),JSON.stringify({key,raw}));
  if(localStorage.getItem(key)===raw) localStorage.removeItem(key);
}
function valid(entry:Queued):boolean {
  if(!entry || typeof entry.key!=='string' || !entry.key || !entry.value) return false;
  const count=(n:number)=>Number.isSafeInteger(n) && n>=0;
  if((entry.queuedAt!==undefined && !count(entry.queuedAt)) ||
     (entry.sequence!==undefined && !count(entry.sequence))) return false;
  if(entry.kind==='attempt') {
    const a=entry.value;
    return a.event_id===entry.key && typeof a.mode==='string' && /^(retry:)?(rain|boss|sprint)$/.test(a.mode) &&
      typeof a.item_text==='string' && !!a.item_text && typeof a.expected==='string' && !!a.expected &&
      typeof a.typed==='string' && typeof a.correct==='boolean' && count(a.elapsed_ms) &&
      Array.isArray(a.tags) && a.tags.every(tag=>typeof tag==='string') &&
      (a.context==null || typeof a.context==='string') && [a.flow,a.progress,a.paper,a.survival,a.endless].every(v=>v==null);
  }
  if(entry.kind!=='run') return false;
  const r=entry.value;
  return r.id===entry.key && ['rain','boss','sprint'].includes(r.mode) && ['easy','normal','hard'].includes(r.difficulty) &&
    [r.chapter,r.score,r.correct,r.attempted,r.max_combo,r.stars,r.elapsed_ms].every(count) &&
    (r.created_at===undefined || typeof r.created_at==='string') &&
    ((r.tone_total===undefined && r.tone_correct===undefined) ||
      (count(r.tone_total) && count(r.tone_correct) && r.tone_correct<=r.tone_total)) &&
    r.correct<=r.attempted && r.stars<=3 && typeof r.won==='boolean' && typeof r.completed==='boolean';
}
function decode(key:string,raw:string):Queued[]|undefined {
  let data;
  try {data=JSON.parse(raw);} catch {return;}
  if(key===QUEUE) return Array.isArray(data) ? data : undefined;
  return valid(data) && key===PREFIX+data.key ? [data] : undefined;
}
let active: Promise<void> | undefined;
let sequence = 0;

export function gameQueueKeys() {
  const keys = [QUEUE];
  for (let i=0; i<localStorage.length; i++) {
    const key=localStorage.key(i);
    if (key?.startsWith(PREFIX)) keys.push(key);
  }
  return keys;
}

// Keep enqueue synchronous: Arcade clears the in-memory events only after
// these writes succeed. Different windows never replace a shared array.
function enqueue(entry: Pending) {
  if (!entry.key) throw Error('游戏记录缺少编号');
  const key=PREFIX+entry.key;
  if (localStorage.getItem(key)===null) {
    localStorage.setItem(key,JSON.stringify({...entry,queuedAt:Date.now(),sequence:++sequence}));
  }
}
export function enqueueAttempts(attempts: AttemptInput[]) {
  for (const value of attempts) enqueue({key:value.event_id!,kind:'attempt',value});
}
export function enqueueRun(value: GameRecord) {
  enqueue({key:value.id,kind:'run',value});
}
export async function loadGameRuns(): Promise<GameRecord[]> {
  if (isTauri()) return invoke<GameRecord[]>('get_game_runs');
  return JSON.parse(localStorage.getItem(RUNS) ?? '[]');
}

async function persist(entry: Pending) {
  if (entry.kind==='attempt') await saveAttempt(entry.value);
  else if (entry.kind!=='run') throw Error('游戏待保存记录格式异常');
  else if (isTauri()) await invoke('save_game_run',{input:entry.value});
  else {
    const runs=await loadGameRuns();
    if (!runs.some(run=>run.id===entry.key)) localStorage.setItem(RUNS,JSON.stringify([entry.value,...runs]));
  }
}

async function drain() {
  // Old builds used a single queue. A partial failure can replay the prefix
  // safely: attempt event IDs and result IDs are both idempotent.
  const raw=localStorage.getItem(QUEUE);
  if (raw!==null) {
    const legacy=decode(QUEUE,raw);
    let damaged=!legacy;
    for (const entry of legacy??[]) {
      if(valid(entry)) await persist(entry);
      else damaged=true;
    }
    if(damaged) isolate(QUEUE,raw);
    else if (localStorage.getItem(QUEUE)===raw) localStorage.removeItem(QUEUE);
  }
  const entries=gameQueueKeys().slice(1).flatMap(key=>{
    const value=localStorage.getItem(key);
    if (value===null) return [];
    const entry=decode(key,value)?.[0];
    if(!entry) {isolate(key,value);return [];}
    return [{key,entry,value}];
  });
  entries.sort((a,b)=>(a.entry.queuedAt??0)-(b.entry.queuedAt??0) ||
    (a.entry.sequence??0)-(b.entry.sequence??0));
  for (const {key,entry,value} of entries) {
    await persist(entry);
    if(localStorage.getItem(key)===value) localStorage.removeItem(key);
  }
}

export async function exportDamagedGames() {
  const data=JSON.stringify(damagedGameKeys().map(key=>({key,original:localStorage.getItem(key)})),null,2);
  if(isTauri()) return invoke<string|null>('export_file',{name:null,csv:null,conflicts:data});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));
  link.download='PinType-街机异常记录.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  return link.download;
}

// A later build may recognize more formats. Only remove an archived copy
// after every event has passed validation and been queued and acknowledged.
export async function retryDamagedGames() {
  const restored=new Map<string,string>();
  for(const key of damagedGameKeys()) {
    const raw=localStorage.getItem(key);
    if(!raw) continue;
    let source;
    try {source=JSON.parse(raw);} catch {continue;}
    if(typeof source?.key!=='string' || typeof source.raw!=='string') continue;
    // Do not retry a known conflict after the other payload leaves the queue.
    if(source.conflict) continue;
    let entries=decode(source.key,source.raw);
    // Recover a missing wrapper ID only when the storage key and payload ID
    // agree. Never invent answer data or replay conflicting identities.
    if(!entries && source.key.startsWith(PREFIX)) {
      let record;
      try {record=JSON.parse(source.raw);} catch {continue;}
      if(!record || record.key!=null) continue;
      const repaired={...record,key:source.key.slice(PREFIX.length)};
      if(valid(repaired)) entries=[repaired];
    }
    if(!entries?.length || !entries.every(valid)) continue;
    const conflict=entries.some(entry=>{
      const pendingKey=PREFIX+entry.key;
      const value=localStorage.getItem(pendingKey);
      if(value===null) return false;
      const pending=decode(pendingKey,value)?.[0];
      return pending?.kind!==entry.kind || JSON.stringify(pending.value)!==JSON.stringify(entry.value);
    });
    if(conflict) {
      if(localStorage.getItem(key)===raw) localStorage.setItem(key,JSON.stringify({...source,conflict:true}));
      continue;
    }
    for(const entry of entries) enqueue(entry);
    restored.set(key,raw);
  }
  await flushGames();
  let count=0;
  for(const [key,raw] of restored) {
    if(localStorage.getItem(key)!==raw) continue;
    localStorage.removeItem(key);
    count++;
  }
  return count;
}

export async function flushGames(): Promise<void> {
  // Check again after awaiting: another event may arrive while the current
  // batch is finishing, including between its last write and lock release.
  do {
    if (!active) {
      const locks=globalThis.navigator?.locks;
      const batch=locks ? locks.request('pintype.arcade.flush',drain).then(()=>undefined) : drain();
      active=batch.finally(()=>{active=undefined;});
    }
    await active;
  } while (gameQueueKeys().some(key=>localStorage.getItem(key)!==null));
}
