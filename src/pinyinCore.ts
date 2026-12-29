export type PinyinPart = { raw: string; initial: string; final: string; tone: number };
export type PinyinDiff = { index: number; expected: string; actual: string; tags: string[]; initial?: string; final?: string; tone?: string };
export type Analysis = { correct: boolean; valid: boolean; diffs: PinyinDiff[]; tags: string[]; expected: string[]; actual: string[] };

const initials = ["zh", "ch", "sh", "b", "p", "m", "f", "d", "t", "n", "l", "g", "k", "h", "j", "q", "x", "r", "z", "c", "s", "y", "w"];
// Standard Mandarin syllables in orthographic form. ü is normalized to v
// before lookup; j/q/x continue to use the conventional "u" spelling.
const legalSyllables = new Set(`
a ai an ang ao o ou e ei en eng er
ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu
pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu
ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu
fa fan fang fei fen feng fo fou fu
da dai dan dang dao de dei deng di dia dian diao die ding diu dong dou du duan dui dun duo
ta tai tan tang tao te teng ti tian tiao tie ting tong tou tu tuan tui tun tuo
na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nuo nv nve
la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lun luo lv lve
ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo
ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan kuang kui kun kuo
ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo
ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun
qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun
xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun
zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo
cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo
sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo
ran rang rao re ren reng ri rong rou ru ruan rui run ruo
za zai zan zang zao ze zei zen zeng zi zong zou zu zuan zui zun zuo
ca cai can cang cao ce cen ceng ci cong cou cu cuan cui cun cuo
sa sai san sang sao se sen seng si song sou su suan sui sun suo
ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun
wa wai wan wang wei wen weng wo wu
m n ng hm hng
`.trim().split(/\s+/));
const confusionSets = [["z", "zh"], ["c", "ch"], ["s", "sh"], ["n", "l"]];
const finalSets = [["an", "ang"], ["en", "eng"], ["in", "ing"]];
const toneMarks: Record<string, string> = { ā: "a1", á: "a2", ǎ: "a3", à: "a4", ē: "e1", é: "e2", ě: "e3", è: "e4", ī: "i1", í: "i2", ǐ: "i3", ì: "i4", ō: "o1", ó: "o2", ǒ: "o3", ò: "o4", ū: "u1", ú: "u2", ǔ: "u3", ù: "u4", ǖ: "v1", ǘ: "v2", ǚ: "v3", ǜ: "v4" };

// A, then E, then O in OU, otherwise the last vowel (including iu/ui).
function accentIndex(letters:string) {
  for(const main of ["a","e","ou"]) if(letters.includes(main)) return letters.indexOf(main);
  return Math.max(...["o","i","u","v"].map(v=>letters.lastIndexOf(v)));
}
function misplacedMark(token:string) {
  const chars=Array.from(token.normalize("NFC").toLowerCase());
  const index=chars.findIndex(ch=>toneMarks[ch]);
  return index>=0 && index!==accentIndex(plainLetters(token));
}
export function normalizeMarked(input: string): string {
  return input.normalize("NFC").toLowerCase().replace(/u:/g, "v").replace(/ü/g, "v").replace(/[a-zvāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+[0-5]?/g, (token) => {
    let tone = "";
    let marked = 0;
    const letters = [...token].map((ch) => {
      const mapped = toneMarks[ch];
      if (!mapped) return ch;
      tone = mapped.slice(-1); marked += 1;
      return mapped.slice(0, -1);
    }).join("");
    if (marked > 1 || (marked && (/[0-5]$/.test(letters) || misplacedMark(token)))) return token;
    return letters + tone;
  });
}

export function parsePinyin(rawInput: string): PinyinPart | null {
  const raw = normalizeMarked(rawInput.trim());
  const m = raw.match(/^([a-zv]+)([0-5]?)$/);
  if (!m) return null;
  const syllable = m[1]!;
  if (!legalSyllables.has(syllable) && !isRhotic(syllable)) return null;
  const tone = Number(m[2] || 5) || 5;
  if (["m", "n", "ng", "hm", "hng"].includes(syllable)) return { raw: rawInput.trim(), initial: "", final: syllable, tone };
  const initial = initials.find((candidate) => syllable.startsWith(candidate)) ?? "";
  let final = syllable.slice(initial.length);
  if (!final || !/^[a-zv]+$/.test(final)) return null;
  if (initial === "y" || initial === "w") final = syllable.slice(1);
  return { raw: rawInput.trim(), initial, final, tone };
}

function isRhotic(s:string) {
  return s.endsWith("r") && s!=="er" && !s.endsWith("rr") &&
    legalSyllables.has(s.slice(0,-1)) && /[aeiouv]/.test(s);
}

// Each unit takes one answer. 儿 can either be a suffix or a separate ér.
export function readingUnits(text:string, sounds:string[]):string[] | null {
  const chars=Array.from(text);
  const units:string[]=[];
  let i=0;
  for(const sound of sounds) {
    if(i>=chars.length) return null;
    let unit=chars[i++];
    if(isRhotic(spelling(sound))) {
      if(chars[i++]!=="儿" || unit==="儿") return null;
      unit+="儿";
    }
    units.push(unit);
  }
  return i===chars.length ? units : null;
}

function matchingSet(a: string, b: string, sets: string[][]): boolean { return sets.some((set) => set.includes(a) && set.includes(b)); }

export function spelling(input:string) {
  return normalizeMarked(input).replace(/[0-5]\b/g,"");
}

export function plainLetters(input:string) {
  return input.normalize("NFC").toLowerCase().replace(/u:/g,"v").replace(/ü/g,"v")
    .replace(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/g,ch=>toneMarks[ch][0]);
}

// Use the prompt's pronunciation to resolve ambiguous joins such as xi + an / xian.
// Explicit separators are hard boundaries. A mistyped syllable should not shift
// every following syllable in the feedback.
function plainParts(expected:string[], input:string):string[] {
  const words=plainLetters(input).trim().split(/[\s'’]+/).filter(Boolean);
  const text=words.join("");
  if(!text || expected.length<=1) return words;
  const targets=expected.map(spelling);
  const cuts=new Set<number>();
  let offset=0;
  for(const w of words){offset+=w.length;cuts.add(offset);}
  const boundary=(at:number,last:number)=>{
    for(let i=at+1;i<last;i++) if(cuts.has(i)) return false;
    return true;
  };
  if(text===targets.join("")) {
    let at=0;
    for(const t of targets){
      if(!boundary(at,at+t.length)) return words;
      at+=t.length;
    }
    return targets;
  }
  if(expected.length>80 || text.length>480 || words.length>expected.length) return words;
  type Step={cost:number; prev:number; token:string};
  const layers=[new Map<number,Step>([[0,{cost:0,prev:0,token:""}]])];
  let best={cost:Infinity,depth:0};
  for(let i=0;i<targets.length;i++) {
    const next=new Map<number,Step>();
    const t=targets[i];
    for(const [start,prior] of layers[i]) {
      for(let end=start+1;end<=Math.min(text.length,start+7);end++) {
        if(end>start+1 && cuts.has(end-1)) break;
        const token=text.slice(start,end);
        const same=t===token;
        let common=0;
        while(common<t.length && t[common]===token[common]) common++;
        const cost=prior.cost+(same ? 0 : (legalSyllables.has(token)?4:8)+Math.abs(t.length-token.length)+1-common/t.length);
        if(cost<(next.get(end)?.cost??Infinity)) next.set(end,{cost,prev:start,token});
      }
    }
    layers.push(next);
    const cost=(next.get(text.length)?.cost??Infinity)+(targets.length-i-1)*7;
    if(cost<best.cost) best={cost,depth:i+1};
  }
  if(!best.depth) return words;
  const parts:string[]=[];
  let at=text.length;
  for(let i=best.depth;i>0;i--){
    const step=layers[i].get(at)!;
    parts.unshift(step.token);at=step.prev;
  }
  return parts;
}

// Split joined tone-marked syllables only where the prompt spelling agrees.
// This also disambiguates xi'an vs xian without accepting a misplaced boundary.
function numberedAnswer(expected:string[], typed:string) {
  const raw = typed.normalize('NFC').toLowerCase().replace(/u:/g,'v');
  if (expected.length < 2 || ![...raw].some(ch=>toneMarks[ch])) return normalizeMarked(raw).replace(/['’]/g, ' ');
  let index=0;
  return raw.replace(/[^\s'’，。！？,.!?;；:：]+/gu, group=>{
    const normalized=normalizeMarked(group);
    if ([...group].some(ch=>toneMarks[ch])) {
      const positions:number[]=[];
      for (let j=0;j<group.length;j++) if (!/[0-5]/.test(group[j]!)) positions.push(j);
      const letters=plainLetters(group).replace(/[0-5]/g,'');
      let pos=0, next=index;
      const syllables:string[]=[];
      while (positions[0]===0 && pos<letters.length && next<expected.length) {
        const target=spelling(expected[next]);
        const tail=letters.slice(pos);
        if (!target || !tail.startsWith(target)) {
          if (target && target.startsWith(tail)) {
            syllables.push(normalizeMarked(group.slice(positions[pos])));
            pos=letters.length;
            next++;
          }
          break;
        }
        const start=positions[pos]!;
        let end=positions[pos+target.length-1]!+1;
        while (end<group.length && /[0-5]/.test(group[end]!)) end++;
        syllables.push(normalizeMarked(group.slice(start,end)));
        pos+=target.length;
        next++;
      }
      if (pos===letters.length) { index=next; return syllables.join(' '); }
      // A misspelled initial must not swallow the following marked syllables.
      // Only use the alternate segmentation for diagnostics, never to accept
      // a different boundary with exactly the expected letters.
      if (!/[0-5]/.test(group) && group.length <= 480) {
        const parts=plainParts(expected.slice(index),group);
        if (parts.length>1 && parts.join("")===letters &&
            parts.some((part,i)=>part!==spelling(expected[index+i]??""))) {
          let offset=0;
          const marked=parts.map(part=>{
            const token=group.slice(offset,offset+part.length);
            offset+=part.length;
            return normalizeMarked(token);
          });
          if (marked.every(parsePinyin)) {
            index+=parts.length;
            return marked.join(" ");
          }
        }
      }
    }
    index+=1+(normalized.match(/[0-5](?=[a-z])/g)?.length ?? 0);
    return normalized;
  }).replace(/['’]/g,' ');
}

function numberedParts(targets:string[],input:string) {
  return numberedAnswer(targets,input).replace(/([0-5])(?=[a-z])/g,"$1 ")
    .split(/[\s，。！？,.!?;；:：'’]+/).filter(Boolean);
}

export function inputStatus(expectedText:string, typed:string, plain:boolean) {
  const targets=expectedText.trim().split(/\s+/);
  const total=targets.length;
  const input=(plain?plainLetters(typed):typed).trimStart();
  const hint=(done:number,wrong=false,needsTone=false)=>({done,total,wrong,needsTone});
  if(!input) return hint(0);
  let i=0;
  if(plain) {
    let pos=0;
    for(const ch of input) {
      if(/[\s'’]/.test(ch)) {
        if(pos!==0) return hint(i,true);
        continue;
      }
      if(i>=total) return hint(total,true);
      const letters=spelling(targets[i]);
      if(letters[pos]!==ch) return hint(i,true);
      if(++pos===letters.length){i++;pos=0;}
    }
    return hint(i);
  }
  const parts=numberedParts(targets,input);
  for(const part of parts) {
    if(i===total) return hint(i,true);
    const t=targets[i],letters=spelling(t);
    if(analyzePinyin(t,part).correct) {i++;continue;}
    if(i===parts.length-1 && letters.startsWith(part)) return hint(i,false,letters===part);
    // Before the accented vowel arrives, e.g. "deh" in "dehuà", the
    // last group may still be a valid prefix. Never mark it as complete.
    if(i===parts.length-1 && /^[a-z]+$/.test(part) && parsePinyin(t)?.tone===5 &&
        targets.slice(i).map(spelling).join("").startsWith(part)) return hint(i);
    // Normalization moves a vowel's tone mark to the end even while the
    // final is incomplete (shē → she1). An explicit digit closes the syllable.
    if(i===parts.length-1 && /\p{L}$/u.test(input.normalize("NFC")) &&
        /[1-4]$/.test(part) && parsePinyin(t)?.tone===Number(part.at(-1)) &&
        letters.startsWith(part.slice(0,-1))) return hint(i);
    return hint(i,true);
  }
  return hint(i);
}

export function analyzePinyin(expectedText: string, typedText: string, plain=false): Analysis {
  const expected = expectedText.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const actual = plain ? plainParts(expected,typedText) : numberedParts(expected,typedText);
  const parsedExpected = expected.map(parsePinyin);
  const parsedActual = actual.map(token=>plain && !/^[a-z]+$/.test(token) ? null : parsePinyin(token));
  const valid = parsedExpected.every(Boolean) && parsedActual.every(Boolean);
  const diffs: PinyinDiff[] = [];
  const tags = new Set<string>();
  const length = Math.max(expected.length, actual.length);
  for (let i = 0; i < length; i += 1) {
    const e = parsedExpected[i]; const a = parsedActual[i];
    if (!e || !a) {
      const missingSyllable = expected[i] === undefined || actual[i] === undefined;
      const tag = missingSyllable ? "音节数量" : misplacedMark(actual[i] ?? "") ? "标调位置" : "拼音格式";
      tags.add(tag);
      diffs.push({ index: i, expected: expected[i] ?? "—", actual: actual[i] ?? "—", tags: [tag] });
      continue;
    }
    if (e.initial === a.initial && e.final === a.final && (plain || e.tone === a.tone)) continue;
    const itemTags: string[] = [];
    let initial: string | undefined; let final: string | undefined; let tone: string | undefined;
    if (e.initial !== a.initial) {
      if (matchingSet(e.initial, a.initial, confusionSets)) initial = `声母 ${confusionSets.find((set) => set.includes(e.initial) && set.includes(a.initial))!.join(" / ")}`;
      else initial = "声母";
      itemTags.push(initial);
    }
    if (e.final !== a.final) {
      const family = finalSets.find(([short, long]) =>
        (e.final.endsWith(short!) && a.final === e.final.slice(0, -short!.length) + long) ||
        (a.final.endsWith(short!) && e.final === a.final.slice(0, -short!.length) + long));
      if (family) final = `韵母 ${family.join(" / ")}`;
      else final = "韵母";
      itemTags.push(final);
    }
    if (!plain && e.tone !== a.tone) { tone = "声调"; itemTags.push(tone); }
    itemTags.forEach((tag) => tags.add(tag));
    diffs.push({ index: i, expected: expected[i]!, actual: actual[i]!, tags: itemTags, initial, final, tone });
  }
  return { correct: valid && diffs.length === 0 && expected.length > 0, valid, diffs, tags: [...tags], expected, actual };
}

export function toNumberedPinyin(tokens: string[]): string { return tokens.map((token) => normalizeMarked(token)).join(" "); }

export function canonicalPinyin(input: string): string {
  return normalizeMarked(input).trim().split(/\s+/).filter(Boolean).map((token) => {
    const parsed = parsePinyin(token);
    return parsed ? `${parsed.initial}${parsed.final}${parsed.tone}` : token;
  }).join(" ");
}

export function validateReading(text: string, input: string): string | null {
  const tokens = canonicalPinyin(input).split(/\s+/).filter(Boolean);
  const count = [...text].filter((char) => /\p{Script=Han}/u.test(char)).length;
  if (!count || !/^[\p{Script=Han}]+$/u.test(text)) return "词条只填写汉字，标点和说明请放在备注里。";
  if (tokens.some(misplacedMark)) return "声调符号位置有误，请检查主元音，如 shuǐ、liú。";
  if (!readingUnits(text,tokens)) return text.includes("儿") || tokens.some(t=>isRhotic(spelling(t)))
    ? "儿化音节用 r 结尾，如一会儿 yi1 huir4；女儿写 nv3 er2。"
    : `共 ${count} 个汉字，需要 ${count} 个拼音音节，以空格分隔。`;
  if (tokens.some((token) => !parsePinyin(token))) return "拼音格式有误，请使用 zhong1 或 zhōng，每个音节之间加空格。";
  return null;
}
