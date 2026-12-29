import { readingBank } from "./articles";
import type { ArticleToken, TrainingItem } from "./types";
export { readingBank, scenes, type Reading } from "./articles";

export function sentenceBank(type:string): TrainingItem[] {
  return readingBank().slice(2).filter(a=>!type || a.type===type).flatMap(article=>{
    const sentences = new Map<string, ArticleToken[]>();
    for (const token of article.tokens) {
      const sentence = token.sentence!;
      const list=sentences.get(sentence) ?? [];
      list.push(token);
      sentences.set(sentence,list);
    }
    return [...sentences].map(([sentence,tokens],i)=>({
      id:"line-"+article.id+"-"+i, text:tokens.map(t=>t.text).join(""),
      pinyin:tokens.map(t=>t.pinyin).join(" "), sentence, start:0, end:sentence.length,
      note:article.type+" · "+article.title
    }));
  });
}
