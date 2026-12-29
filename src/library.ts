import { canonicalPinyin, plainLetters, spelling, validateEntry } from "./pinyin";
import { makeArticleTokens } from "./articles";
import type { CustomWord,Favorite,TrainingItem } from "./types";
import type { WordInput } from "./storage";

export function favorite(item:Pick<TrainingItem,"text"|"pinyin"|"context">):Favorite {
  return {text:item.text,pinyin:canonicalPinyin(item.pinyin),context:item.context??""};
}
export function wordKey(item:{text:string;pinyin:string}){return item.text+" "+item.pinyin;}
export function suggest(word:string,words:CustomWord[]){
  return makeArticleTokens(word,words).map(t=>t.pinyin).join(" ");
}
export function matches(word:string,py:string,note:string,query:string){
  const q=query.trim().toLowerCase();
  const letters=plainLetters(q).replace(/[\s'’]/g,"");
  return !q || (word+" "+py+" "+note).toLowerCase().includes(q) ||
    !!letters && (spelling(py).replaceAll(" ","").includes(letters) || py.replaceAll(" ","").includes(letters));
}

function columns(line:string){
  // Ignore separators inside quoted fields (including doubled quote escapes).
  const outside=line.replace(/"(?:[^"]|"")*"/g, '');
  const sep=outside.includes("\t")?"\t":outside.includes(",")?",":outside.includes("，")?"，":"";
  if(!sep) return [line.split(/\s+/,1)[0],line.slice(line.search(/\s|$/)).trim()];
  const cells:string[]=[];
  let field="",quoted=false;
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(c==='"'){
      if(quoted&&line[i+1]==='"'){field+='"';i++;}
      else quoted=!quoted;
    }else if(c===sep&&!quoted){cells.push(field.trim());field="";}
    else field+=c;
  }
  if(quoted)throw Error("引号未闭合");
  return [...cells,field.trim()];
}
// 40 characters × (up to 6 letters, optional r, tone digit and delimiter).
// Rust receives the canonical ASCII representation, not the accented input.
export const MAX_WORD_PINYIN = 40 * 9;
export function wordError(word:string, raw:string, note:string) {
  if(!word || !/^\p{Script=Han}+$/u.test(word) || [...word].length>40) return '仅限 1 至 40 个汉字';
  if([...note].length>100) return '备注最多 100 个字符';
  if(raw.length>MAX_WORD_PINYIN || canonicalPinyin(raw).length>MAX_WORD_PINYIN) return `拼音最多 ${MAX_WORD_PINYIN} 个字符`;
  return validateEntry(word,raw);
}
export type Line={number:number;item:WordInput;existing:boolean;generated:boolean;error:string};
export function parseWords(text:string,words:CustomWord[]):Line[]{
  const seen=new Set<string>();
  const known=new Map(words.map(w=>[w.word,w]));
  const lines:Line[]=[];
  let escapedNotes=false;
  for(const [i,row] of text.replace(/^\uFEFF/,"").split(/\r\n?|\n/).entries()){
    if(!row.trim())continue;
    const line:Line={number:i+1,item:{word:"",pinyin:"",note:""},existing:false,generated:false,error:""};
    try{
      const fields=columns(row.trimEnd().replace(/^ +/,""));
      const [word,py="",rawNote=""]=fields;
      if(!lines.length && /^(词语|汉字|生词|word)$/i.test(word) && /^(拼音|标准拼音|pinyin)$/i.test(py)) {
        escapedNotes=rawNote===noteHeader;
        continue;
      }
      // Only undo our own export escaping, never strip a literal apostrophe
      // from an unmarked CSV, TSV or pasted note.
      const note=escapedNotes ? rawNote.replace(/^'(?=['=+@\-\t])/,"") : rawNote;
      line.item={word,pinyin:py,note};
      line.existing=known.has(word);
      if(fields.length>3)throw Error("列数超过 3，请用英文双引号包住含逗号的备注");
      if(!word||!/^\p{Script=Han}+$/u.test(word)||[...word].length>40)throw Error("仅限 1 至 40 个汉字");
      if(seen.has(word))throw Error("本批次重复，保留首个有效条目");
      line.generated=!py;
      const raw=py||known.get(word)?.pinyin||suggest(word,[]);
      const problem=wordError(word,raw,note);
      if(problem)throw Error(problem);
      line.item.pinyin=canonicalPinyin(raw);
      seen.add(word);
    }catch(e){line.error=e instanceof Error?e.message:String(e);}
    lines.push(line);
  }
  return lines;
}
const noteHeader='备注（PinType 转义 v1）';
export function csvWords(items:WordInput[]){
  const cell=(s:string)=>'"'+s.replace(/[\r\n]+/g," ").replace(/"/g,'""')+'"';
  return `\uFEFF词语,拼音,${noteHeader}\r\n`+items.map(i=>[i.word,i.pinyin,/^['=+@\-\t]/.test(i.note)?"'"+i.note:i.note].map(cell).join(",")).join("\r\n");
}
export async function readText(file:File){
  if(file.size>1024*1024)throw Error("单个文件不能超过 1 MB");
  try{return new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());}
  catch{throw Error("无法读取，请另存为 UTF-8 编码");}
}
