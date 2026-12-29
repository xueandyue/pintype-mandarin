import { compactRun } from "./flow";
import { gameModes } from "./growth";
import type { Flight } from "./endless";
import type { Trip, Ticket } from "./survival";
import { attemptDay } from "./outcomes";
import { afterDays, localDay, scheduleAnswer } from "./reviewSchedule";
import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import type { Article, AttemptInput, CustomWord, Snapshot } from "./types";

const KEY = "pintype.snapshot.v1";
export const emptySnapshot = (): Snapshot => ({ favorites:[],favorite_articles:[],flights:[], speed_days: [], flows: [], papers: [], recent: [], attempts: [], mistakes: [], words: [], articles: [], progress: [], daily_counts: [], mode_counts: {}, correct_count: 0, today_count: 0, streak_days: 0, total_count: 0 });
const dateKey = () => new Date().toLocaleDateString("sv-SE");

type LocalSnapshot = Snapshot & { trips?: (Trip | Ticket)[] };
function readLocal(): LocalSnapshot {
  const value = localStorage.getItem(KEY);
  let stored: Partial<Snapshot> = {};
  if (value) {
    try { stored = JSON.parse(value) as Partial<Snapshot>; }
    catch { throw new Error("本地学习数据无法解析，原数据已保留；请勿清除应用数据。"); }
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
      throw new Error("本地学习数据结构异常，原数据已保留；请勿清除应用数据。");
    }
  }
  const snapshot = { ...emptySnapshot(), ...stored };
  const rows:unknown[]=[snapshot.attempts,snapshot.mistakes,snapshot.words,snapshot.articles,
    snapshot.progress,snapshot.flights,snapshot.papers,snapshot.flows,snapshot.favorites];
  if (!rows.every(list=>Array.isArray(list) && list.every(row=>row && typeof row==="object" && !Array.isArray(row)))
    || !Array.isArray(snapshot.favorite_articles)
    || snapshot.flights.some(f=>!f.id || typeof f.active!=="boolean" || !Number.isFinite(f.best)
      || f.active && (!Array.isArray(f.deck) || f.deck.length!==6 || !Array.isArray(f.misses)))
    || snapshot.papers.some(p=>!p.id || !Array.isArray(p.items) || !Array.isArray(p.results)
      || p.results.length>p.items.length || p.items.some(i=>!i?.text || !i.pinyin))
    || snapshot.flows.some(r=>!r.id || !Array.isArray(r.errors) || !Number.isSafeInteger(r.cursor)
      || !Number.isSafeInteger(r.total) || r.cursor<0 || r.cursor>r.total || r.total<=0)) {
    throw new Error("本地学习数据结构异常，原数据已保留；请勿清除应用数据。");
  }
  snapshot.mistakes = snapshot.mistakes.map((m) => ({ ...m, correct_streak: m.review_due === undefined ? 0 : m.correct_streak ?? 0, review_due: m.review_due ?? localDay() }));
  const speeds = new Map<string,Snapshot["speed_days"][number]>();
  for (const r of snapshot.flows) {
    if (r.cursor!==r.total || r.elapsed<1000 || r.total<=0) continue;
    const day=new Date(r.updated).toLocaleDateString("sv-SE"), key=day+!!r.plain;
    const row=speeds.get(key) ?? {day,plain:!!r.plain,runs:0,chars:0,elapsed:0,missed:0};
    row.runs++;row.chars+=r.total;row.elapsed+=r.elapsed;row.missed+=r.missed;
    speeds.set(key,row);
  }
  snapshot.speed_days=[...speeds.values()];
  const scoredAttempts = snapshot.attempts.filter((a) => !a.mode.startsWith("retry:"));
  const today = localDay(), since = afterDays(today, -13);
  snapshot.recent = [];
  snapshot.correct_count = scoredAttempts.filter((a) => a.correct).length;
  snapshot.total_count = scoredAttempts.length;
  snapshot.mode_counts = {}; const daily = new Map<string, { count: number; correct_count: number; game_right:number; modes:Set<string> }>();
  for (const a of snapshot.attempts) {
    snapshot.mode_counts[a.mode] = (snapshot.mode_counts[a.mode] ?? 0) + 1;
    if (a.mode.startsWith("retry:")) continue;
    const day = attemptDay(a);
    if (day >= since && day <= today) snapshot.recent.push(a);
    const value = daily.get(day) ?? { count: 0, correct_count: 0, game_right:0, modes:new Set<string>() };
    if(a.correct){value.modes.add(a.mode.replace(/^plain:/,''));if(gameModes.includes(a.mode)) value.game_right++;}
    value.count++; if (a.correct) value.correct_count++; daily.set(day, value);
  }
  snapshot.daily_counts = [...daily].map(([day, {modes,...value}]) => ({ day, ...value, kinds:modes.size }));
  snapshot.today_count = daily.get(dateKey())?.count ?? 0;
  const date = new Date(); if (!snapshot.today_count) date.setDate(date.getDate() - 1);
  snapshot.streak_days = 0;
  while (daily.has(date.toLocaleDateString("sv-SE"))) { snapshot.streak_days++; date.setDate(date.getDate() - 1); }
  return snapshot;
}
function writeLocal(snapshot: Snapshot) { localStorage.setItem(KEY, JSON.stringify(snapshot)); }

export async function loadSnapshot(): Promise<Snapshot> {
  if (isTauri()) return invoke<Snapshot>("get_snapshot");
  return readLocal();
}

function storeFlight(snapshot:Snapshot,flight:Flight) {
  const prior=snapshot.flights.find(f=>f.id===flight.id);
  if(prior && (!prior.active || !("rev" in prior) || prior.rev+1!==flight.rev) ||
    !prior && (flight.rev!==0 || snapshot.flights.some(f=>f.active))) throw Error("航程已经改变，请重新加载。");
  snapshot.flights=[flight.active?flight:flight.result!,...snapshot.flights.filter(f=>f.id!==flight.id)];
}

export async function saveFlight(flight:Flight) {
  if(isTauri()) return invoke<void>("save_endless",{flight});
  const snapshot=readLocal();
  storeFlight(snapshot,flight);
  writeLocal(snapshot);
}

function storeTrip(snapshot:LocalSnapshot,trip:Trip) {
  const rows=snapshot.trips ?? [];
  const record=trip.active ? trip : trip.summary;
  const prior=rows.find(r=>r.id===trip.id);
  const rev=trip.rev;
  if(!record || record.id!==trip.id || record.rev!==rev || rev===undefined || !Number.isSafeInteger(rev) || rev<0)
    throw Error("行程记录与版本不匹配");
  if(prior && JSON.stringify(record)===JSON.stringify(prior)) return;
  const valid=prior ? "active" in prior && prior.active && (prior.rev??0)+1===rev :
    trip.active && rev===0 && !rows.some(r=>"active" in r && r.active);
  if(!valid) throw Error("行程已发生变化，请重新读取存档。");
  snapshot.trips=[record,...rows.filter(r=>r.id!==trip.id)];
}

export async function loadTrips():Promise<(Trip | Ticket)[]> {
  if (isTauri()) return invoke("load_survival");
  return readLocal().trips ?? [];
}

export async function checkpoint(trip:Trip) {
  if(isTauri()) return invoke<void>("save_survival",{trip});
  const snapshot=readLocal();
  storeTrip(snapshot,trip);
  writeLocal(snapshot);
}

function checkArticle(snapshot:Snapshot, flow:import("./types").FlowRun, answer?:AttemptInput) {
  if(flow.articleId<=0) return;
  const article=snapshot.articles.find(a=>a.id===flow.articleId);
  if(!article || (article.revision??0)!==(flow.articleRevision??0))
    throw Error("连打进度已变化，请重新读取。");
  if(answer && flow.articleRevision===undefined) {
    const position=flow.cursor-Number(answer.correct);
    let count=0, matched=false;
    for(const token of article.tokens) {
      const chars=[...token.text], sounds=token.pinyin.trim().split(/\s+/);
      if(chars.length!==sounds.length) throw Error("连打进度已变化，请重新读取。");
      const offset=position-count;
      if(offset>=0 && offset<chars.length)
        matched=chars[offset]===answer.item_text && sounds[offset]===answer.expected;
      count+=chars.length;
    }
    if(count!==flow.total || !matched) throw Error("连打进度已变化，请重新读取。");
  }
  if(flow.replaces && (flow.rev??0)<=1) {
    const total=article.tokens.reduce((n,t)=>n+t.pinyin.trim().split(/\s+/).length,0);
    if(flow.total!==total) throw Error("连打进度已变化，请重新读取。");
    snapshot.flows=snapshot.flows.filter(r=>!(r.id===flow.replaces && r.articleId===flow.articleId &&
      !!r.plain===!!flow.plain && r.cursor<r.total &&
      (r.total!==total || (r.articleRevision??0)!==(article.revision??0))));
  }
}

export async function saveAttempt(input: AttemptInput): Promise<void> {
  if (isTauri()) {
    await invoke("save_attempt", { input });
    return;
  }
  const snapshot = readLocal();
  if (input.event_id && snapshot.attempts.some((attempt) => (attempt as typeof attempt & { event_id?: string }).event_id === input.event_id)) return;
  if(input.progress) {
    const id=Number(input.progress.article_key.replace(/^plain:/,""));
    const article=snapshot.articles.find(a=>a.id===id);
    if(id>0 && (!article || (article.revision??0)!==(input.progress.article_revision??0)))
      throw Error("文章内容已变化，请重新选择文章。");
    const saved=snapshot.progress.find(p=>p.article_key===input.progress!.article_key);
    if((saved?.progress_version??0)!==(input.progress.progress_version??0))
      throw Error("文章进度已变化，请从最新进度继续。");
  }
  if (input.paper) {
    const paper=input.paper;
    const previous=snapshot.papers.find(p=>p.id===paper.id);
    if ((previous?.results.length??0)+1!==paper.results.length)
      throw Error("测评进度已变化，请重新读取。");
    snapshot.papers=[paper,...snapshot.papers.filter(p=>p.id!==paper.id)];
  }
  if (input.flow) {
    const flow = input.flow;
    checkArticle(snapshot,flow,input);
    const savedRun=snapshot.flows.find(r=>r.id===flow.id);
    const prior=savedRun && compactRun(savedRun,flow.total);
    const other=snapshot.flows.some(r=>r.id!==flow.id && r.articleId===flow.articleId &&
      !!r.plain===!!flow.plain && r.cursor<r.total);
    const clock=prior?.elapsed??0;
    const invalidVersion=flow.rev===undefined
      ? !!prior?.rev || (!!prior && flow.updated<prior.updated) ||
        flow.cursor!==(prior?.cursor??0)+Number(input.correct) ||
        input.mode.startsWith("retry:")!==!!prior?.correcting || clock+input.elapsed_ms!==flow.elapsed
      : flow.rev!==(prior?.rev??0)+1;
    if(other || invalidVersion || flow.cursor>(prior?.cursor??0)+1 ||
      flow.elapsed<clock || (flow.baseElapsed!==undefined && flow.baseElapsed!==clock) ||
      (flow.answerId && (flow.answerId!==input.event_id || flow.parentId!==prior?.answerId)) ||
      (prior && (prior.cursor===prior.total || flow.cursor<prior.cursor || prior.articleId!==flow.articleId ||
        prior.total!==flow.total || !!prior.plain!==!!flow.plain)))
      throw Error("连打进度已变化，请重新读取。");
    snapshot.flows=[flow,...snapshot.flows.filter(r=>r.id!==flow.id)];
  }
  if (input.survival) storeTrip(snapshot,input.survival);
  if(input.endless) storeFlight(snapshot,input.endless);
  const { endless:_endless, paper: _paper, flow: _flow, survival: _survival, ...answer } = input;
  snapshot.attempts.unshift({ id: Date.now(), ...answer, created_at: new Date().toISOString() });
  const scoredAttempts = snapshot.attempts.filter((attempt) => !attempt.mode.startsWith("retry:"));
  snapshot.total_count = scoredAttempts.length;
  snapshot.today_count = scoredAttempts.filter((item) => new Date(item.created_at).toLocaleDateString("sv-SE") === dateKey()).length;
  snapshot.correct_count = scoredAttempts.filter((attempt) => attempt.correct).length;
  const matching = snapshot.mistakes.filter((m) => m.item_text === input.item_text && m.expected === input.expected);
  const schedule = scheduleAnswer(matching, input);
  if (input.progress && !input.mode.startsWith('retry:')) {
    snapshot.progress = snapshot.progress.filter((p) => p.article_key !== input.progress!.article_key);
    snapshot.progress.push({...input.progress,progress_version:(input.progress.progress_version??0)+1});
  }
  const tags = input.tags.length ? input.tags : ["未分类错误"];
  for (const category of tags) {
    if (input.correct) continue;
    const existing = snapshot.mistakes.find((m) => m.item_text === input.item_text && m.expected === input.expected && m.typed === input.typed && m.category === category);
    if (existing) { existing.count += 1; existing.last_seen = new Date().toISOString(); existing.context = input.context ?? existing.context; }
    else snapshot.mistakes.unshift({ id: Date.now() + snapshot.mistakes.length, item_text: input.item_text, expected: input.expected, typed: input.typed, category, count: 1, last_seen: new Date().toISOString(), correct_streak: 0, context: input.context });
  }
  for (const m of snapshot.mistakes.filter((m) => m.item_text === input.item_text && m.expected === input.expected)) Object.assign(m, schedule);
  writeLocal(snapshot);
}

export async function saveCustomWord(word: string, pinyin: string, note = ""): Promise<CustomWord> {
  if (isTauri()) return invoke<CustomWord>("save_custom_word", { word, pinyin, note });
  const snapshot = readLocal();
  const existing = snapshot.words.find((w) => w.word === word);
  const created = { id: existing?.id ?? Date.now(), word, pinyin, note, created_at: existing?.created_at ?? new Date().toISOString() };
  snapshot.words = [created, ...snapshot.words.filter((w) => w.word !== word)]; writeLocal(snapshot); return created;
}

export async function deleteCustomWord(id: number): Promise<void> {
  if (isTauri()) { await invoke("delete_custom_word", { id }); return; }
  const snapshot = readLocal(); snapshot.words = snapshot.words.filter((item) => item.id !== id); writeLocal(snapshot);
}

export async function saveArticle(article: Omit<Article, "id" | "created_at"> & { id?: number }): Promise<Article> {
  if (isTauri()) return invoke<Article>("save_article", { input: article });
  const snapshot = readLocal();
  const existing = snapshot.articles.find((a) => a.id === article.id);
  if(article.id!==undefined && (!existing || article.edit_version!==(existing.edit_version??0)))
    throw Error("文章已修改或删除，请另存草稿或重新打开文章。");
  const saved: Article = { ...article, edit_version:existing ? (existing.edit_version??0)+1 : 0, revision:existing?.revision??0, id: article.id ?? Date.now(), created_at: existing?.created_at ?? new Date().toISOString() };
  const contentKey = (list: Article["tokens"]) => list.map((t) => `${t.text}\u0000${t.pinyin}`).join("\u0001");
  if (existing && contentKey(existing.tokens) !== contentKey(saved.tokens)) {
    saved.revision=(existing.revision??0)+1;
    snapshot.progress = snapshot.progress.filter((p) => p.article_key !== String(saved.id) && p.article_key !== "plain:"+saved.id);
    snapshot.flows = snapshot.flows.filter(r=>r.articleId!==saved.id || r.cursor===r.total);
  }
  snapshot.articles = [saved, ...snapshot.articles.filter((a) => a.id !== saved.id)]; writeLocal(snapshot); return saved;
}

export async function saveFlowTime(flow: import('./types').FlowRun) {
  if (isTauri()) return invoke<void>('save_flow_time', { flow });
  const snapshot = readLocal();
  checkArticle(snapshot,flow);
  const saved = snapshot.flows.find(r=>r.id===flow.id);
  if (saved) {
    const prior=compactRun(saved,flow.total);
    if (prior.cursor !== flow.cursor || prior.total!==flow.total || saved.cursor >= saved.total || saved.updated !== flow.updated)
      throw Error('连打进度已变化，请重新加载。');
    saved.elapsed = Math.max(saved.elapsed,flow.elapsed);
  } else {
    if (flow.cursor || flow.correcting || snapshot.flows.some(r=>r.articleId===flow.articleId && !!r.plain===!!flow.plain && r.cursor<r.total))
      throw Error('连打进度已变化，请重新加载。');
    snapshot.flows.unshift(flow);
  }
  writeLocal(snapshot);
}

export async function pronunciationUrl(termId: string): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    const path = await invoke<string | null>("pronunciation_asset_path", { termId });
    return path ? convertFileSrc(path) : null;
  } catch { return null; }
}

export async function deleteArticle(id: number, editVersion: number): Promise<void> {
  if (isTauri()) { await invoke("delete_article", { id, editVersion }); return; }
  const snapshot = readLocal();
  const current = snapshot.articles.find(article => article.id === id);
  if (!current || (current.edit_version ?? 0) !== editVersion)
    throw Error("文章已修改或删除，本次未删除任何记录。请核对最新文章。");
  snapshot.articles = snapshot.articles.filter((article) => article.id !== id);
  snapshot.favorite_articles=snapshot.favorite_articles.filter(a=>a!==id);
  snapshot.flows = snapshot.flows.filter(r=>r.articleId!==id);
  snapshot.progress = snapshot.progress.filter((progress) => progress.article_key !== String(id) && progress.article_key !== "plain:"+id); writeLocal(snapshot);
}

export type WordInput = Pick<CustomWord,"word"|"pinyin"|"note">;
export type ArticleInput = Pick<Article,"title"|"content"|"tokens">;
export type Change=
  | {action:"Words";items:WordInput[];replace:boolean}
  | {action:"Articles";items:ArticleInput[]}
  | {action:"Delete";ids:number[]}
  | {action:"Star";items:import("./types").Favorite[];value:boolean}
  | {action:"Mark";id:number;value:boolean};

export async function manageLibrary(change:Change):Promise<number>{
  if(isTauri())return invoke<number>("manage_library",{change});
  const s=readLocal();
  let n=0;
  const created_at=new Date().toISOString();
  if(change.action==="Words"){
    let last=s.words.reduce((id,w)=>Math.max(id,w.id),Date.now());
    for(const item of change.items){
      const current=s.words.find(w=>w.word===item.word);
      if(current && !change.replace)continue;
      if(current)Object.assign(current,item);
      else s.words.unshift({...item,id:++last,created_at});
      n++;
    }
  }else if(change.action==="Articles"){
    let last=s.articles.reduce((id,a)=>Math.max(id,a.id),Date.now());
    for(const item of change.items){
      if(s.articles.some(a=>a.content===item.content))continue;
      s.articles.unshift({...item,id:++last,created_at});n++;
    }
  }else if(change.action==="Delete"){
    const before=s.words.length;
    s.words=s.words.filter(w=>!change.ids.includes(w.id));
    n=before-s.words.length;
  }else if(change.action==="Star"){
    for(const item of change.items){
      const i=s.favorites.findIndex(a=>a.text===item.text && a.pinyin===item.pinyin);
      if(i===-1 && change.value){s.favorites.unshift(item);n++;}
      if(i!==-1 && !change.value){s.favorites.splice(i,1);n++;}
    }
  }else{
    s.favorite_articles=s.favorite_articles.filter(id=>id!==change.id);
    if(change.value)s.favorite_articles.push(change.id);
    n=1;
  }
  writeLocal(s);return n;
}
