import { neutralReadings, wordReading } from "./data";
import { glyphs } from "./flow";
import { contextSound, readingBank, reviewContext } from "./articles";
import { sentenceBank } from "./readingBank";
import { canonicalPinyin, readingUnits } from "./pinyin";
import type { Article, Mistake, Snapshot } from "./types";

// Scheduling uses (text, expected). Never rewrite a key in memory. Retired
// answers stay in the backup and in past results but leave all practice pools.
const bundled=new Map<string,Set<string>>();
function contextIndex() {
  if(bundled.size) return bundled;
  function add(text:string,context:string,py:string) {
    const key=text+"|"+context;
    const sounds=bundled.get(key) ?? new Set<string>();
    sounds.add(py);
    bundled.set(key,sounds);
  }
  // These 1.0.1 single-character prompts used the isolated tone in a
  // neutral-tone word. Repeated characters (伯伯、姥姥) have no unique target.
  for(const [text,context] of [["系","关系"],["弟","兄弟"]]) {
    const sound=neutralReadings.get(context)?.split(" ")[context.indexOf(text)];
    if(sound) add(text,context,sound);
  }
  for(const article of readingBank()) {
    for(const g of glyphs(article)) {
      add(g.text,g.context,g.pinyin);
      if(g.review) add(g.text,g.review,g.pinyin);
      if(g.text==="会儿") {
        add("会",g.context,"huir4");
        add("儿",g.context,"huir4");
      }
    }
    for(const t of article.tokens) {
      if(!t.sentence || t.start===undefined) continue;
      add(t.text,reviewContext(t.sentence,t.start,t.text),t.pinyin);
    }
  }
  for(const t of sentenceBank("")) add(t.text,"",t.pinyin);
  return bundled;
}

// Reuse the article rules only for old defaults whose target is identifiable.
// A repeated unmarked 上 could equally be the one in 上班.
function changedBoundary(text:string,expected:string,context:string) {
  if(!["早上","晚上","上","过"].includes(text)) return false;
  const marker="【"+text+"】";
  const marked=context.indexOf(marker);
  const start=marked<0 ? context.indexOf(text) : marked;
  if(start<0 || (marked<0 && start!==context.lastIndexOf(text))) return false;
  const sentence=context.replace(marker,text);
  const pos=start+text.length-1;
  if(text==="过") return expected==="guo4" && sentence.startsWith("过河",pos) &&
    contextSound(sentence,pos,expected)==="guo5";
  return expected.endsWith("shang4") && contextSound(sentence,pos,"shang4")==="shang5";
}

// Match the actual saved syllables at the target position. A substring alone
// cannot distinguish a corrected reading from another occurrence of the word.
function savedUnits(article:Article) {
  const units=new Map<number,{text:string;sound:string}>();
  let cursor=0;
  for(const token of article.tokens) {
    const start=article.content.indexOf(token.text,cursor);
    if(start<0) break;
    const sounds=canonicalPinyin(token.pinyin).split(" ");
    let offset=start;
    readingUnits(token.text,sounds)?.forEach((text,i)=>{
      units.set(offset,{text,sound:sounds[i]});
      offset+=text.length;
    });
    cursor=start+token.text.length;
  }
  return units;
}

function hasSavedReading(article:Article,row:Mistake,cache:Map<Article,ReturnType<typeof savedUnits>>) {
  const {item_text:text,context=""}=row;
  const marker="【"+text+"】", marked=context.indexOf(marker);
  const source=context.replace(marker,text);
  if(!text || !source.includes(text)) return false;
  for(let pos=article.content.indexOf(source);pos>=0;pos=article.content.indexOf(source,pos+1)) {
    const units=cache.get(article) ?? savedUnits(article);
    cache.set(article,units);
    for(let i=marked<0 ? source.indexOf(text) : marked;i>=0;i=marked<0 ? source.indexOf(text,i+1) : -1) {
      const sounds:string[]=[];
      let offset=pos+i;
      while(offset<pos+i+text.length) {
        const unit=units.get(offset);
        if(!unit) break;
        sounds.push(unit.sound);
        offset+=unit.text.length;
      }
      if(offset===pos+i+text.length && sounds.join(" ")===canonicalPinyin(row.expected)) return true;
    }
  }
  return false;
}

export function partitionMistakes(data:Pick<Snapshot,"words"|"articles"|"mistakes"|"favorites">) {
  const custom=new Set(data.words.map(w=>w.word+"\t"+canonicalPinyin(w.pinyin)));
  // Favorites retain their own pronunciation after the source word is removed.
  for(const item of data.favorites ?? []) custom.add(item.text+"\t"+canonicalPinyin(item.pinyin));
  const cache=new Map<Article,ReturnType<typeof savedUnits>>();
  const active:Mistake[]=[], retired:Mistake[]=[];
  for(const row of data.mistakes) {
    const {item_text:text,expected}=row;
    const context=row.context??"";
    let outdated=false;
    if(!custom.has(text+"\t"+canonicalPinyin(expected))) {
      const known=contextIndex().get(text+"|"+context);
      if(known) outdated=!known.has(expected);
      else if(!context && (neutralReadings.has(text) || text==="任务")) {
        outdated=wordReading(text,expected)!==expected;
      } else if(context) {
        // Retire only recognisable old defaults. Other meanings (e.g.
        // 枪杆子 vs 长杆子) must not be compared with the isolated word.
        outdated=changedBoundary(text,expected,context) ||
          text==="闺女" && expected==="gui1 nu5" && context.includes(text) ||
          text==="片子" && expected==="pian4 zi5" && /部片子/.test(context) ||
          (text==="儿" || text==="会") && context.includes("一会儿") && context.indexOf(text)===context.lastIndexOf(text);
      }
      if(outdated && context && data.articles.some(a=>hasSavedReading(a,row,cache))) outdated=false;
    }
    (outdated ? retired : active).push(row);
  }
  return {active,retired};
}
