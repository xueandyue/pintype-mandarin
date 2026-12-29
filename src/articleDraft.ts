import { splitSentences } from "./articles";
import { readingUnits } from "./pinyin";
import type { ArticleToken } from "./types";

// true protects an entire reading (including older drafts and saved articles).
// A list protects only the syllables the user changed in this word.
export type EditorToken = ArticleToken & { corrected?: boolean | number[] };

function protectedAt(token:EditorToken,i:number) {
  return token.corrected===true || Array.isArray(token.corrected) && token.corrected.includes(i);
}

export function editReading(original:EditorToken, pinyin:string):EditorToken {
  const before=original.pinyin.trim().split(/\s+/);
  const after=pinyin.trim().split(/\s+/);
  const changed=after.map((_,i)=>i).filter(i=>protectedAt(original,i) || before[i]!==after[i]);
  const corrected=after.length!==[...original.text].length || changed.length===after.length
    ? true : changed.length ? changed : undefined;
  return {...original,pinyin,corrected};
}
export type ArticleDraftState = { title: string; content: string; tokens: EditorToken[] | null; editingId?: number; editVersion?: number; previewStale: boolean };
// The original key remains usable by old backups. Every other editor gets
// its own localStorage entry. A Web Lock lasts for this window's lifetime,
// including navigation away from the editor, and is released on close.
const KEY = "pintype.article.draft.v1";
const SLOT = "pintype.article.slot";
export function isDraftKey(key:string) {
  return key===KEY || (key.startsWith(KEY+".") && /^[a-f0-9-]{36}$/.test(key.slice(KEY.length+1)));
}

const DAMAGED="pintype.article.damaged.";
export function isDraftBackupKey(key:string) {
  return isDraftKey(key) || (key.startsWith(DAMAGED) && /^[a-f0-9-]{36}$/.test(key.slice(DAMAGED.length)));
}
export function draftKeys(includeDamaged=false) {
  const keys:string[]=[];
  for(let i=0;i<localStorage.length;i++) {
    const key=localStorage.key(i);
    if(key && (includeDamaged ? isDraftBackupKey(key) : isDraftKey(key))) keys.push(key);
  }
  return keys;
}

let releaseDraft:(()=>void)|undefined;
function claim(key:string): Promise<boolean> {
  return new Promise((resolve,reject)=>{
    void navigator.locks.request(key,{ifAvailable:true},lock=>{
      if(!lock) { resolve(false); return; }
      return new Promise<void>(release=>{
        releaseDraft?.();
        releaseDraft=release;
        resolve(true);
      });
    }).catch(reject);
  });
}

let windowDraft:Promise<string>|undefined;
async function selectDraft() {
  const fresh=()=>KEY+"."+crypto.randomUUID();
  // A duplicated tab can inherit sessionStorage, so never rely on its ID alone.
  const preferred=sessionStorage.getItem(SLOT);
  const saved=draftKeys();
  if(preferred && isDraftKey(preferred)) {
    const index=saved.indexOf(preferred);
    if(index>=0) saved.unshift(...saved.splice(index,1));
  }
  if(navigator.locks) {
    for(const key of new Set([...saved, KEY, fresh()])) {
      if(await claim(key)) {
        sessionStorage.setItem(SLOT,key);
        return key;
      }
    }
  }
  // In environments without Web Locks keep the editor isolated.
  const key=fresh();
  sessionStorage.setItem(SLOT,key);
  return key;
}

export function articleDraftKey() {
  return windowDraft ??= selectDraft();
}

// Access drafts left by other closed windows without reopening the app.
export async function nextArticleDraft(current:string) {
  if(!navigator.locks) return;
  for(const key of draftKeys()) {
    if(key===current || localStorage.getItem(key)===null) continue;
    if(await claim(key)) {
      sessionStorage.setItem(SLOT,key);
      windowDraft=Promise.resolve(key);
      return key;
    }
  }
}

// Store each sentence once, including the old sentences retained by a stale preview.
export function encodeArticleDraft(draft: ArticleDraftState): string {
  const sentences: string[] = [];
  const indices = new Map<string, number>();
  const tokens = draft.tokens?.map(({ sentence, ...token }) => {
    if (sentence === undefined) return token;
    let index = indices.get(sentence);
    if (index === undefined) { index = sentences.length; sentences.push(sentence); indices.set(sentence, index); }
    return { ...token, sentenceIndex: index };
  }) ?? null;
  return JSON.stringify({ ...draft, version: 2, sentences, tokens });
}

// Reuse the generator's sentence boundaries and UTF-16 offsets. Matching the
// concatenated Han text alone cannot detect a highlight on another occurrence.
export function coversArticle(content:string,tokens:ArticleToken[]) {
  let index=0;
  for(const sentence of splitSentences(content.trim())) {
    let end=0;
    for(const match of sentence.matchAll(/\p{Script=Han}/gu)) {
      const start=match.index!;
      if(start<end) continue;
      const token=tokens[index++];
      if(!token || token.sentence!==sentence || token.start!==start ||
          !/^\p{Script=Han}+$/u.test(token.text) || !sentence.startsWith(token.text,start)) return false;
      end=start+token.text.length;
      if(token.end!==end) return false;
    }
  }
  return index>0 && index===tokens.length;
}

export function decodeArticleDraft(value: string): ArticleDraftState | null {
  const data = JSON.parse(value);
  if (!data || typeof data.title !== "string" || typeof data.content !== "string") return null;
  if (data.version !== undefined && data.version !== 2) return null;
  if (data.tokens !== null && !Array.isArray(data.tokens)) return null;
  if (data.version === 2 && (!Array.isArray(data.sentences) || !data.sentences.every((s: unknown) => typeof s === "string"))) return null;
  const tokens: EditorToken[] | null = data.tokens?.map((token: EditorToken & { sentenceIndex?: number }) => {
    if (!token || typeof token.text !== "string" || typeof token.pinyin !== "string") throw new Error("Invalid draft token");
    const { sentenceIndex, ...reading } = token;
    if (data.version === 2) {
      if (sentenceIndex !== undefined && (!Number.isInteger(sentenceIndex) || sentenceIndex < 0 || sentenceIndex >= data.sentences.length)) throw new Error("Invalid sentence reference");
      return { ...reading, sentence: sentenceIndex === undefined ? undefined : data.sentences[sentenceIndex] };
    }
    // Older drafts did not distinguish manual corrections; keep them until an explicit reset.
    return { ...reading, corrected: true };
  }) ?? null;
  if(tokens && data.previewStale!==true && !coversArticle(data.content,tokens)) return null;
  return { title: data.title, content: data.content, tokens, editingId: Number.isInteger(data.editingId) ? data.editingId : undefined,
    editVersion: Number.isSafeInteger(data.editVersion) && data.editVersion >= 0 ? data.editVersion : undefined, previewStale: data.previewStale === true };
}

type DraftLoad = {draft:ArticleDraftState|null; damaged?:string; recoveryKey?:string; unavailable?:boolean};
export function readArticleDraft(key:string): DraftLoad {
  let value:string|null;
  try { value=localStorage.getItem(key); }
  catch { return {draft:null,unavailable:true}; }
  if(value===null) return {draft:null};
  try {
    const draft=decodeArticleDraft(value);
    if(draft) return {draft};
  } catch { /* Recover text separately from a broken preview. */ }
  const recoveryKey=DAMAGED+crypto.randomUUID();
  try {
    const data=JSON.parse(value);
    const title=typeof data?.title==="string" ? data.title : "";
    const content=typeof data?.content==="string" ? data.content : "";
    // Never attach salvaged text to a saved article with an unknown revision.
    if(title || content) return {draft:{title,content,tokens:null,previewStale:true},damaged:value,recoveryKey};
  } catch { /* Keep unparseable storage verbatim as well. */ }
  return {draft:null,damaged:value,recoveryKey};
}

export function saveArticleDraft(key:string, draft: ArticleDraftState, original?:DraftLoad): string {
  if(original?.unavailable) return "暂时无法读取原草稿，已停止自动保存。请复制正文或保存为新文章。";
  try {
    if(original?.damaged!==undefined) {
      // Preserve the original before replacing or deleting the active slot.
      // Quota failures must leave the only copy untouched.
      if(localStorage.getItem(key)!==original.damaged) return "原草稿已变化，自动保存已暂停。请复制正文或另存文章。";
      localStorage.setItem(original.recoveryKey!,original.damaged);
    }
    if (!draft.title.trim() && !draft.content.trim() && !draft.tokens?.length && !draft.editingId) localStorage.removeItem(key);
    else localStorage.setItem(key, encodeArticleDraft(draft));
    return "";
  } catch {
    return "草稿自动保存失败，当前内容仍保留在页面中。请先保存文章或复制内容，再离开此页。";
  }
}

function tokenLocations(tokens: ArticleToken[]) {
  const sentences:string[]=[];
  let cursor=0;
  let previousSentence: string | undefined;
  let previousEnd: number | undefined;
  const locations=tokens.map((token) => {
    const rawSentence = token.sentence;
    if (rawSentence === undefined) { previousSentence = undefined; previousEnd = undefined; return undefined; }
    const leadingWhitespace = rawSentence.length - rawSentence.trimStart().length;
    const sentence = rawSentence.trim();
    const normalizedStart = Number.isInteger(token.start) ? token.start! - leadingWhitespace : undefined;
    const startsNewSentence = sentence !== previousSentence ||
      (normalizedStart !== undefined && normalizedStart >= 0 && previousEnd !== undefined && normalizedStart < previousEnd);
    if (startsNewSentence) {
      sentences.push(sentence);
      cursor=0;
      previousSentence = sentence;
    }
    const sentenceKey=sentences.length-1;
    let start = token.start;
    let end = token.end;
    if (Number.isInteger(start) && Number.isInteger(end) && start! >= leadingWhitespace && end! > start!) {
      start = start! - leadingWhitespace;
      end = end! - leadingWhitespace;
    } else {
      start = sentence.indexOf(token.text, cursor);
      if (start < 0) return undefined;
      end = start + token.text.length;
    }
    cursor=Math.max(cursor,end!);
    previousEnd = end;
    return {sentenceKey,start,key:JSON.stringify([start,end,token.text])};
  });
  return {sentences,locations};
}

// Only reuse duplicate sentences when their position is unambiguous.
// Unique sentences also serve as anchors when paragraphs are inserted.
function alignSentences(before:string[], after:string[]) {
  function positions(list:string[]) {
    const map=new Map<string,number[]>();
    list.forEach((sentence,i)=>{
      const indices=map.get(sentence)??[];
      indices.push(i);
      map.set(sentence,indices);
    });
    return map;
  }
  const old=positions(before), next=positions(after);
  const matched=new Map<number,number>();
  const anchors=[[-1,-1]];
  before.forEach((sentence,i)=>{
    const found=next.get(sentence);
    if(old.get(sentence)!.length===1 && found?.length===1) {
      matched.set(i,found[0]);
      anchors.push([i,found[0]]);
    }
  });
  anchors.push([before.length,after.length]);
  // Reordered anchors cannot establish a reliable relative position.
  if(anchors.some(([,j],i)=>i>0 && anchors[i-1][1]>=j)) return matched;
  for(let a=1;a<anchors.length;a++) {
    const [left,start]=anchors[a-1], [right,end]=anchors[a];
    if(right-left===end-start) {
      for(let i=left+1;i<right;i++) {
        const j=start+i-left;
        if(before[i]===after[j]) matched.set(i,j);
      }
    } else {
      // A duplicate elsewhere in the article can be unique in this gap.
      const source=positions(before.slice(left+1,right)), target=positions(after.slice(start+1,end));
      for(const [sentence,indices] of source) {
        const found=target.get(sentence);
        if(indices.length===1 && found?.length===1) matched.set(left+1+indices[0],start+1+found[0]);
      }
    }
  }
  return matched;
}

export function preserveCorrections(generated: ArticleToken[], previous: EditorToken[], onAmbiguous?:()=>void, onUnitChange?:(unit:string)=>void): EditorToken[] {
  const oldText=tokenLocations(previous), newText=tokenLocations(generated);
  const matching=alignSentences(oldText.sentences,newText.sentences);
  const generatedLocations=newText.locations;
  const currentSentences=new Set(newText.sentences);
  const currentKeys=new Map(generatedLocations.map((loc,i)=>[loc && loc.sentenceKey+":"+loc.key,generated[i]]));
  const corrections = new Map<string,EditorToken>();
  // A new dictionary may merge or split words. Keep each manually edited
  // syllable at its original character offset in an unchanged sentence.
  type SavedSound={unit:string; sound:string};
  const syllables=new Map<number,Map<number,SavedSound>>();
  previous.forEach((token,index)=>{
    const loc=oldText.locations[index];
    if(!loc || !token.corrected) return;
    const sentenceKey=matching.get(loc.sentenceKey);
    if(sentenceKey===undefined) {
      if(currentSentences.has(oldText.sentences[loc.sentenceKey])) onAmbiguous?.();
      return;
    }
    const key=sentenceKey+":"+loc.key;
    const same=currentKeys.get(key);
    // Identical text may now represent a different number of sounds.
    if(token.corrected===true && same && (!token.text.includes("儿") ||
      token.pinyin.trim().split(/\s+/).length===same.pinyin.split(" ").length)) {
      corrections.set(key,token);
      return;
    }
    const sounds=token.pinyin.trim().split(/\s+/);
    const chars=readingUnits(token.text,sounds);
    if(!chars) {
      throw Error("分词已变化，请先补全「"+token.text+"」的校对读音，或清除校对后重新生成。");
    }
    const row=syllables.get(sentenceKey)??new Map<number,SavedSound>();
    let offset=loc.start;
    chars.forEach((char,i)=>{
      if(protectedAt(token,i)) row.set(offset,{unit:char,sound:sounds[i]});
      offset+=char.length;
    });
    syllables.set(sentenceKey,row);
  });
  return generated.map((token,index)=>{
    const loc=generatedLocations[index];
    if(!loc) return token;
    const old=corrections.get(loc.sentenceKey+":"+loc.key);
    if(old) return {...token,pinyin:old.pinyin,corrected:true};
    const row=syllables.get(loc.sentenceKey);
    if(!row) return token;
    const sounds=token.pinyin.split(" ");
    let offset=loc.start;
    const changed:number[]=[];
    const units=readingUnits(token.text,sounds) ?? [...token.text];
    units.forEach((char,i)=>{
      const saved=row.get(offset);
      if(saved?.unit===char) {sounds[i]=saved.sound;changed.push(i);}
      else if(saved || (char.endsWith("儿") && char.length>1 && row.has(offset+char.length-1))) {
        // Never move a split 会 or 儿 onto 会儿, or a merged huir4 onto 会.
        onUnitChange?.(saved && saved.unit.length>char.length ? saved.unit : char);
      }
      offset+=char.length;
    });
    return changed.length ? {...token,pinyin:sounds.join(" "),corrected:changed.length===sounds.length || changed} : token;
  });
}
