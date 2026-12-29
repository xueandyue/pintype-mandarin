import { saveAttempt } from "./storage";
import type { AttemptInput } from "./types";

// Older builds used one array. New events have a key of their own so two
// windows never overwrite each other's append, even while SQLite is busy.
export const FLOW_QUEUE = "pintype.flow.pending.v1";
const prefix = "pintype.flow.event.";
export const FLOW_CONFLICTS = "pintype.flow.conflicts.v1";
export function flowConflicts(): AttemptInput[] {
  const rows = JSON.parse(localStorage.getItem(FLOW_CONFLICTS) ?? "[]");
  if (!Array.isArray(rows)) throw Error("无法读取本机连打冲突记录，原记录已保留。");
  return rows;
}
export function isFlowConflict(error:unknown) {
  return String(error).includes("连打进度已变化");
}
export function flowQueueKeys() {
  const keys=[FLOW_QUEUE];
  for(let i=0;i<localStorage.length;i++) {
    const key=localStorage.key(i);
    if(key?.startsWith(prefix)) keys.push(key);
  }
  return keys;
}
const keyOf = (a:AttemptInput) => a.event_id ?? JSON.stringify(a);
function legacy():AttemptInput[] {
  return JSON.parse(localStorage.getItem(FLOW_QUEUE)??"[]");
}
function pending():AttemptInput[] {
  const list=legacy();
  for(const key of flowQueueKeys().slice(1)) {
    const value=localStorage.getItem(key);
    if(value) list.push(JSON.parse(value));
  }
  // Storage key enumeration has no guaranteed order. A parent must be
  // checked before its children, including after the app restarts.
  // 1.0.0 could rotate a failed answer to the end of the queue.
  return list.sort((a,b)=>((a.flow?.rev??0)-(b.flow?.rev??0)) ||
    (a.flow?.updated??"").localeCompare(b.flow?.updated??"") ||
    ((a.flow?.elapsed??0)-(b.flow?.elapsed??0)));
}
export function pendingArticle(articleId:number,plain:boolean) {
  return pending().some(a=>a.flow?.articleId===articleId && !!a.flow.plain===plain);
}
function acknowledge(id:string) {
  localStorage.removeItem(prefix+id);
  const list=legacy();
  const keep=list.filter(a=>keyOf(a)!==id);
  if(keep.length===list.length) return;
  if(keep.length) localStorage.setItem(FLOW_QUEUE,JSON.stringify(keep));
  else localStorage.removeItem(FLOW_QUEUE);
}
function archived(id:string) {
  return flowConflicts().some(a=>keyOf(a)===id);
}
async function drain() {
  const blocked=new Map<string,unknown>();
  const retried=new Set<string>();
  for (;;) {
    const next=pending().find(a=>!blocked.has(a.flow?.id??keyOf(a)));
    if(!next) {
      if(blocked.size) throw blocked.values().next().value;
      return;
    }
    const id=keyOf(next);
    try {
      if(next.flow?.parentId && archived(next.flow.parentId))
        throw Error("连打进度已变化，上一条答案存在冲突。");
      await saveAttempt(next);
    } catch(error) {
      if(next.flow?.id && isFlowConflict(error)) {
        // Preserve the rejected answer before acknowledging it. A sibling
        // with the same run ID can still be the valid next revision.
        const records=new Map(flowConflicts().map(a=>[keyOf(a),a]));
        records.set(id,next);
        localStorage.setItem(FLOW_CONFLICTS,JSON.stringify([...records.values()]));
      } else {
        if(!retried.has(id)) retried.add(id);
        else blocked.set(next.flow?.id??id,error);
        continue;
      }
    }
    acknowledge(id);
  }
}
let active:Promise<void>|undefined;
export function flushFlow() {
  if(!active) {
    const locks=globalThis.navigator?.locks;
    const draining=locks ? locks.request("pintype.flow.flush",drain).then(()=>undefined) : drain();
    active=draining.finally(()=>{active=undefined;});
  }
  return active;
}

export function queueFlow(input:AttemptInput) {
  const id=keyOf(input);
  const key=prefix+id;
  // Synchronous by design: the caller only advances the UI after this succeeds.
  const queued=()=>!!localStorage.getItem(key) || legacy().some(a=>keyOf(a)===id);
  if(!queued()) localStorage.setItem(key,JSON.stringify(input));
  return (async()=>{
    // Another window may already be finishing a drain when we enqueue.
    do {
      try {await flushFlow();}
      catch(error) {if(queued()) throw error;}
    } while(queued());
    if(archived(id)) throw Error("连打进度已变化。本次冲突记录已单独保存在本机，未计入成绩。");
  })();
}
