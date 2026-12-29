import { pinyin } from "pinyin-pro";
import { articleSamples, corePhrases, extraReadings, phraseBank } from "./data";
import { canonicalPinyin, readingUnits } from "./pinyin";
import type { Article, ArticleProgress, ArticleToken, CustomWord } from "./types";

function indexTerms(entries: {text:string; pinyin:string}[]) {
  const byFirst=new Map<string,typeof entries>();
  for(const entry of entries) {
    const key=entry.text[0]!;
    const bucket=byFirst.get(key)??[];
    bucket.push(entry);
    byFirst.set(key,bucket);
  }
  for(const bucket of byFirst.values()) bucket.sort((a,b)=>b.text.length-a.text.length);
  return byFirst;
}

const dictionary=indexTerms([...phraseBank,...extraReadings]);
// Bundled exercises use stable token indices for progress and contextual overrides.
const bundled=indexTerms(corePhrases);

export type Reading = Article & { type: string };
export const scenes = [...new Set(articleSamples.map(article=>article.type))];

// Preserve existing article progress. Pronunciation and the grouping of
// exercises are independent: a word can span several single-character tasks.
function sceneTokens(content:string): ArticleToken[] {
  const result:ArticleToken[]=[];
  for (const sentence of splitSentences(content)) {
    const tokens=makeArticleTokens(sentence);
    const sounds=new Map<number,string>();
    const suffixes=new Set<number>();
    for(const token of tokens) {
      const py=token.pinyin.split(" ");
      const units=readingUnits(token.text,py) ?? [...token.text];
      let offset=token.start!;
      units.forEach((unit,i)=>{
        sounds.set(offset,py[i]);
        if([...unit].length===2) suffixes.add(offset);
        offset+=unit.length;
      });
    }
    const chars=[...sentence.matchAll(/\p{Script=Han}/gu)];
    for(let i=0;i<chars.length;) {
      const start=chars[i].index!;
      const text=suffixes.has(start) ? chars[i][0]+"儿" : bundled.get(sentence[start])?.find(t=>sentence.startsWith(t.text,start))?.text ?? chars[i][0];
      const size=[...text].length;
      result.push({text,pinyin:chars.slice(i,i+size).map(c=>sounds.get(c.index!)).filter(Boolean).join(" "),sentence,start,end:start+text.length});
      i+=size;
    }
  }
  return result;
}

// 1.0.1 had separate 会 and 儿 tasks. An unfinished suffix repeats the
// combined sound, while subsequent tasks retain their original position.
export function articlePosition(article:Article, saved?:ArticleProgress) {
  let index=saved?.next_index ?? 0;
  if(article.id<0 && saved?.total===article.tokens.length+1) {
    const combined=article.tokens.findIndex(t=>t.text==="会儿" && t.pinyin==="huir4");
    if(combined>=0 && index>combined) index--;
  }
  return Math.min(index,article.tokens.length);
}

let cached: Reading[] | undefined;
export function readingBank(): Reading[] {
  return cached ??= articleSamples.map((article, i) => ({
    id: -(i+1), ...article, tokens:sceneTokens(article.content),created_at:""
  }));
}

export const splitSentences=(content:string)=>content.match(/[^。！？!?\n]+[。！？!?]?/g) ?? [];

// Decide whether 上 belongs to a time expression or begins the next word.
// The same boundary is used by tokenization, pronunciation and old reviews.
function isTimeShang(right:string) {
  if(/^上海(?:南站|外滩|南浦|南汇|海关)/.test(right)) return false;
  // Prefer a whole dictionary word after 早上/晚上 (学生、学院、课题…)
  // over borrowing its first character for 上学/上课.
  const following=right.slice(1);
  if(/^上海/.test(right)) return /^上海(?:边|面|水|风|上|浪|南|口|洋|滩|岛|鲜|岸|外|拔|滨)/.test(right);
  if(!/^上(?:班|学|课|车|床|山|场|楼|网|路|岗|船|报|台|门|交|市|线|飞机)/.test(right)) return true;
  if(/^上学会(?:不会|不|很|太|比较)/.test(right)) return false;
  if(dictionary.get(following[0])?.some(t=>t.text.length>1 && following.startsWith(t.text))) return true;
  return /^上(?:班(?:级|主任|长|车|里|上|会(?!堵|迟|更|被|很|有|不)|组)|课(?:程|代表|间|表|本)|车(?:站|间|库|票|辆|流)|学(?:校|习|会了|拼音|汉语|英语|数学|音乐|中文|语文|单词|做饭|打字|普通话)|床单|山顶|楼下|网上|路上|市场|门口)/.test(right);
}

// 水温 + 和 + noun phrase, unless 和 ends a predicate describing warm water.
// Share the boundary between grouping and tone selection (including custom 水温).
function joinsWaterTemperature(right:string) {
  if(!right.startsWith('和')) return false;
  const following=right.slice(1).trimStart();
  // The next noun can start with an abbreviation, number or unit (pH、CO₂、20℃).
  if(!/^[\p{L}\p{N}℃°%]/u.test(following)) return false;
  return !/^(?:了|着|得|的|些|点|一点|一些|多了|极了|得很|起来|吗|呢|吧|啊|不[冷热烫凉]|又|而且)/.test(following);
}

// 温和 is wēnhé for manner, character and climate. Keep the neutral-tone
// teaching entry for the isolated word and the colloquial sense of warmth.
function wenHeSound(left:string,right:string) {
  if(left==="温" && /^和[。！？!?]?$/.test(right)) return "huo5";
  const warm=/(?:屋里|屋子里|屋内|房间里|房间内|室内|家里|房里|炕上|被窝里|水|汤|粥|茶|牛奶|饭菜)(?:现在|已经|还是|倒是|还|一直|也|就|都|挺|很|真|太|比较|非常|特别|十分|更|最|很是|有点|有些|不太)*温$/.test(left);
  if(left.endsWith("水温") && joinsWaterTemperature(right)) return "he2";
  return warm ? "huo5" : "he2";
}

// The same boundary must determine both 得 and 了, including across tokens.
function deLiao(left:string,right:string) {
  if(!right.startsWith("得了")) return;
  if(/^得了结(?:石|核|膜炎|肠炎)/.test(right)) return ["de2","le5"];
  if(/^得了(?:解|结|断|却|不起)/.test(right)) return;
  if(/(?:记|觉|懂|认|晓|显|舍|懒|怪不|恨不|舍不|不由)$/.test(left)) return;
  // 同学 is the subject, not a verb taking the potential complement 学得了.
  if(/(?:同学|后来|原来|近来|向来|从来|本来|将来|最近|刚才)$/.test(left)) return ["de2","le5"];
  if(/(?:做|吃|喝|受|忍|跑|走|去|来|动|装|容|坐|看|用|拿|买|办|写|忘|改|管|过|救|住|学|[我你他她谁都能]答|解决|完成)$/.test(left))
    return ["de5","liao3"];
  return ["de2","le5"];
}
const pastAwardOrIllness=/^得过(?:[一二三四五六七八九十两几多]次)?(?:奖|病|感冒|重感冒|流感|冠军|金牌|银牌|铜牌|第[一二三]|[一二三]等奖)/;
const mustDivide=/^得分(?:开|清|辨|配|组|批|头|别|[一二三四五六七八九十两几多](?:次|组|批|份|步))/;

// Match the head of a counted noun phrase, not just any later 的.
// In 这只会打乱我的安排, 的 modifies 安排, which is not counted with 只.
const zhiHead=/^(?:小|大|老|白|黑|花|黄|灰|红|蓝|可爱|漂亮|美丽|聪明)*(?:猫|狗|犬|鸟|兔|鸡|鸭|鹅|羊|猪|鼠|猴|熊|虎|狼|鹿|鸽|鹰|麻雀|金丝雀|鹦鹉|乌鸦|百灵鸟|蝴蝶|动物|宠物|手表|手套|鞋|袜|耳朵|眼睛|箱子|杯子|苹果)/;
function zhiSound(left:string,right:string,fallback:string) {
  const after=right.slice(1);
  const modified=/^([\p{Script=Han}]{1,9})的(\p{Script=Han}+)/u.exec(after);
  const counted=!!modified && zhiHead.test(modified[2]!);
  // 上周 / 一只猫 vs 上周一 / 只开半天门.
  if(/(?:上|下|这|本|每)周[一二两三四五六七]$/.test(left) &&
    (zhiHead.test(after) || counted)) return "zhi1";
  if(/(?:(?:星期|礼拜|周)[一二三四五六日天1-7]|初[一二三四五六七八九十]|(?:农历|正月|[一二三四五六七八九十冬腊]月)[一二三四五六七八九十廿]{1,3})$/.test(left)) return "zhi3";
  if(/[0-9一二两三四五六七八九十百千万几每半]$/.test(left)) return "zhi1";
  if(/[这那]$/.test(left)) {
    if(/^只(?:是|不过|代表|说明|需要|意味着|表明|证明|属于|涉及|取决于|关系到)/.test(right)) return "zhi3";
    // In 只有一只可爱的猫 the second 只 already counts the noun.
    if(/^只有[0-9一二两三四五六七八九十百千万几]+/.test(right) &&
       !(counted && /^有.+(?:眼睛|耳朵|翅膀|腿|脚|尾巴)$/.test(modified![1]!))) return "zhi3";
    if(counted) return "zhi1";
    if(/^只(?:有|能|要|好|会|需|算|剩|差|花(?:了|费|去|[0-9一两三四五六七八九十几])|用|值|限|对|在|让|给|为)/.test(right)) return "zhi3";
    return "zhi1";
  }
  if(/(?:有|了|着|过)$/.test(left)) {
    // After 有/养了 the article 一 can be omitted, even for uncommon animal names.
    const nounPhrase=modified && !/^(?:人|学生|老师|同学|孩子|朋友|男生|女生)/.test(modified[2]!);
    if(nounPhrase || right.startsWith("只看门狗")) return "zhi1";
    if(!/^只(?:剩|带|想|能|好|要|是|有|看)/.test(right)) return fallback;
  }
  if(/(?:船|舰|单|形单影|只)$/.test(left) || /^只(?:身|言片语|字|手遮天|只)/.test(right)) return fallback;
  return /^只\p{Script=Han}/u.test(right) ? "zhi3" : fallback;
}

// Resolve the meaning in the original sentence, even across token boundaries.
// Keep matches local: never replace the tone of a character everywhere.
export function contextSound(sentence:string, pos:number, fallback:string) {
  const left=sentence.slice(Math.max(0,pos-12),pos);
  const right=sentence.slice(pos,pos+14);
  const ch=sentence[pos];
  if(ch==="倒" && /^倒(?:入|水|茶|酒|油|进|了?[一两三几]?[杯碗瓶])/.test(right)) return "dao4";
  if(ch==="夹" && (left.endsWith("文件") || /^夹着/.test(right))) return "jia1";
  if(ch==="答" && left.endsWith("滴")) return "da1";
  if(ch==="只") return zhiSound(left,right,fallback);
  if(ch==="传" && /^传来/.test(right)) return "chuan2";
  if(ch==="空" && left.endsWith("有") && /^空(?:位|闲|儿|时|吗|了|的|就|再|来|去|[，。？！]|$)/.test(right)) return "kong4";
  if(ch==="行" && left.endsWith("这") && /^行(?:加|是|有|的|写|读|怎么)/.test(right)) return "hang2";
  if(ch==="背" && /^背(?:书包|行李|背包)/.test(right)) return "bei1";
  if(ch==="长" && /^长长了/.test(right)) return "zhang3";
  if(ch==="长" && /^长(?:年|期|久)/.test(right) && !/(?:校|行|市|县|局|院|部长|队|董事)$/.test(left)) return "chang2";
  if(ch==="一") return "yi1";
  if(ch==="不" && fallback!=="bu5") return "bu4";
  if(ch==="上" && /[早晚]$/.test(left)) return isTimeShang(right) ? "shang5" : "shang4";
  if(ch==="西" && left.endsWith("东") && (/^西(?:南北|方向|走向|两|部|向|长|宽|方(?!便)|对称|半球|距离)/.test(right) || /(?:分|辨|横贯|横跨|贯通|横穿)东$/.test(left))) return "xi1";
  if(ch==="意" && left.endsWith("大") && (/(?:文章|段落|段|课文|句子|主要|全文|中心|说出|概括|大概|小说|故事|诗句)(?:的)?大$/.test(left) || /^意(?:是|为|如下)/.test(right))) return "yi4";
  if(ch==="道" && left.endsWith("地") && (/(?:地下|挖|修|过街|条|防空|穿过|进入|走进|人行|隧)地$/.test(left) || /^道(?:战|里|口|内)/.test(right))) return "dao4";
  if(ch==="神" && left.endsWith("精")) {
    if(/^神(?:很好|不好|文明|状态|生活|世界|力量|面貌|支柱|病|科|上|压力|文化|食粮)/.test(right) || /(?:学习|继承|发扬|弘扬|团队|民族|奉献|雷锋|工匠|奋斗|科学|会议|创新|职业|革命|合作|体育)精$/.test(left)) return "shen2";
  }
  if(ch==="通" && left.endsWith("开") && (/^通(?:了|服务|业务|线路|账户|账号|地铁|高铁|网络|功能|会员|电话|航线|权限|支付|公交|通道)/.test(right) || /(?:正式|已经|即将|刚|已|新|申请|地铁|铁路|高铁)开$/.test(left))) return "tong1";
  if(ch==="和" && left.endsWith("温")) return wenHeSound(left,right);
  if(ch==="方" && left.endsWith("地") && /^方(?:政府|财政|经济|特色|文化|官员|政策|性|志|方言|部门|人民|行政|法规|税)/.test(right)) return "fang1";
  if(ch==="水" && left.endsWith("滴") && (/(?:一|两|几|每|这|那|在|正|还|不停|开始)滴$/.test(left) || /^水(?:不漏|之恩|穿石|了|声)/.test(right))) return "shui3";
  if(ch==="缝" && /(?:正在|学会|手工)裁$/.test(left)) return "feng2";
  if(ch==="卖" && left.endsWith("买") && /^卖(?:房|股票|商品|土地|合同|双方|交易)/.test(right)) return "mai4";
  if(ch==="物" && left.endsWith("废") && (/^物(?:利用|回收|处理|排放)/.test(right) || /(?:工业|有害|固体|危险|医疗)废$/.test(left))) return "wu4";
  if(ch==="琢" && /^琢磨(?:玉|石|钻|宝)/.test(right)) return "zhuo2";
  if(ch==="磨" && left.endsWith("琢") && /^磨(?:玉|石|钻|宝)/.test(right)) return "mo2";
  if(ch==="子" && /(?:老|孙|庄)$/.test(left) && (/《(?:老|孙|庄)$/.test(left) || /^子(?:兵法|曰|说|是|思想|的思想|著|故里|和孔子)/.test(right))) return "zi3";
  if(ch==="把" && /^把子/.test(right) && /[刀斧锤枪扫]$/.test(left)) return "ba4";
  if(ch==="肚" && /^肚子/.test(right) && /[猪牛羊]$/.test(left)) return "du3";
  if(ch==="杆" && /^杆子/.test(right) && /[枪笔秤]$/.test(left)) return "gan3";
  if(ch==="行" && /[这那几一二两三四五六七八九十每多上下本首末]$/.test(left) && /^行(?:字|诗|文|代码|数据|表格|清单|数字|的内容)/.test(right)) return "hang2";
  if(ch==="还" && /^还(?:了|完|清)?(?:书|钱|债|款|贷款|图书|房贷|车贷)/.test(right)) return /^还(?:书写|钱多)/.test(right) ? "hai2" : "huan2";
  if(ch==="片" && /^片子/.test(right) && /(?:铁|铜|竹|木|纸|瓷|肉|薄|布)$/.test(left)) return "pian4";
  // In 吃得了苦 the complement is liǎo. In 得了奖, 了 marks completion.
  if(ch==="了" && left.endsWith("得")) return deLiao(left.slice(0,-1),"得"+right)?.[1] ?? fallback;
  if(ch==="过" && left.endsWith("得") && pastAwardOrIllness.test("得"+right)) return "guo5";
  if(ch==="得") {
    const pair=deLiao(left,right);
    if(pair) return pair[0];
    if(pastAwardOrIllness.test(right) || right.startsWith("得过且过")) return "de2";
    if(mustDivide.test(right) && /(?:我|你|他|她|们|还|就|也|都|必须|大家|先|总|可|今天|明天|现在)$/.test(left)) return "dei3";
    if(/(?:弹|拍|下|跑|走|做|讲|干|说|唱|写|画|学|读|笑|哭|跳|考|穿|睡|忙|累|急|吓|热|冷|疼|饿|渴|红|快|慢|演|玩儿|踢|打|飞|骑|来|去|过)$/.test(left)
      && /^得(?:很|真|太|多|好|不|更|非常|特别|比|像|快|慢|让|有|没|满|直|清楚|漂亮|不错|怎么样)/.test(right)) return "de5";
    if(/(?:看|听|吃|买|找|做|来|走|拿|办|见|猜)$/.test(left) && /^得(?:到|见|出|清|懂|起|下|来)/.test(right)) return "de5";
    if(/^(?:得到|得分|得知|得意|得罪|得奖|得以|得失|得力|得益|得当|得胜|得病|得志|得出|得手|得名|得空|得救|得主|得体|得票|得势|得逞|得道)/.test(right) && !/(?:记|觉|懂|认|晓|显|看|听|说|吃|买|找|做|来|走|拿|办|见|猜)$/.test(left)) return "de2";
    if(/(?:赢|获|取|值|难)$/.test(left)) return "de2";
    if(/(?:记|觉|懂|认|晓|显|跑|走|写|说|吃|做|唱|跳|玩|笑|听|读|睡|长|打|来|看|过|忙|靠|吹|找|猜|学|开|练|考|花|背|累|急|飞|站|坐|穿|叫|画|讲|吓|觉得|舍|懒|怪不|恨不|舍不|不由|检查|结束)$/.test(left)) return "de5";
    if(/(?:我|你|他|她|们|还|就|也|总|必|可|只|都|非|真|今天|明天|现在|这事|大家|必须|一定|先|[，：])$/.test(left) || /^得(?:去|来|要|赶|好好|先|把|用|想|快|等|抓紧|走|做|吃|学|看|回|加)/.test(right)) return "dei3";
  }
  if(ch==="地" && /(?:认真|安静|好好|高兴|快速|慢慢|轻轻|小心|着急|飞快|开心|仔细|努力|悄悄|快快|不停|用力|大声|温和|激动|默默|快乐|迅速|热情|紧张|耐心|顺利|清楚|不断|渐渐|急忙|匆忙|兴奋|愉快)$/.test(left)) {
    const action=/^地(?:上了?(?:学|课|楼|车|班|台|路|山|场|前|床|去|来|网)|下了?(?:楼|课|班|车|山|去|来|床))/.test(right);
    if(action || !/^地(?:铁|方|图|址|区|点|下|面|理|球|板|震|上|带|道)/.test(right)) return "de5";
  }
  if(ch==="教" && /^教(?:学生|孩子|音乐|语文|数学|英语|汉语|书|他|她|我|你|大家|小朋友|唱歌|读书)/.test(right)) return "jiao1";
  if(ch==="种" && /^种(?:了|在|上|下|花|草|菜|地|树|田|植|小麦|水稻|庄稼)/.test(right) && !/[这那几各每一两三多品物]$/.test(left)) return "zhong4";
  if(ch==="长" && /^长(?:大了|高(?!比|宽|度)|出来|得|出|身体)/.test(right) && !/[队校部长行市县家组局院]$/.test(left)) return "zhang3";
  if(ch==="着" && progressive(left,right)) return "zhe5";
  if(ch==="过" && /(?:去|来|见|看|听|说|读|学|用|做|吃|喝|买|住|到|试|想|写|玩|坐|开|拍|唱|弹|骑|参观|体验|参加|遇到|讨论|介绍|提到|练习|接触|经历|尝试|到达)$/.test(left)
    && !/(?:离开|走开|打开|分开|走来|走去|走到|说到|来回|进来|跑来|带来|拿来|看起来)$/.test(left)
    && (!/^过(?:去|来|头|程|节|年|关|渡|于|敏|度|分|期|道|境|世|夜|冬|路|桥|河|马路|生日)/.test(right)
      || /(?:去|来|到|住|参观|到达)$/.test(left) && /^过河(?:北|南|内|边|畔|口|源|西|东|岸)/.test(right))
    && !/(?:起来|出来|下来|上来|回来|离去|过去|回去|走去|看去|听来|迟到|直到|知道|来到|收到)$/.test(left)) return "guo5";
  // An ordinary short, tentative action. Exclude overlapping nouns, e.g. 看看法.
  if(left.endsWith(ch) && "看试摸闻走聊尝想说听读问找坐等玩歇洗练猜瞧笑".includes(ch)
    && !left.endsWith(ch+ch) && !/^(?:看看|看法|试卷|试题|试验|想法|说法|走廊|听力|等于|玩家|读者|练习|笑话|笑容)/.test(right)) {
    return fallback.replace(/[1-4]$/,"5");
  }
  if(ch==="着" && /^着(?:急|火|凉)/.test(right) && !/(?:有|随|跟|看|听|拿|带|举|握|抱|对)$/.test(left)) return "zhao2";
  if(ch==="生" && /(?:大|中|小|留|研究)学$/.test(left)) return "sheng1";
  return fallback;
}

// Restrict ambiguous verbs to contexts that indicate returning or carrying.
// Other occurrences (e.g. 还给孩子买了书、背着他偷偷…) retain the segmenter's reading.
function contextualSounds(sentence:string, start:number, text:string, reading:string) {
  const syllables=reading.split(" ");
  let pos=start;
  for(const [i,ch] of [...text].entries()) {
    if(ch==="还" && sentence.startsWith("还给",pos)) {
      const prefix=sentence.slice(0,pos);
      const suffix=sentence.slice(pos+2);
      // A preceding 把/将 alone is not evidence of a return. Look for
      // an object to return, or a recipient at the end of the clause.
      const object=/(?:把|将)[\p{Script=Han}]{0,12}(?:书|钱|物|款|卡|包|伞|笔|本|证|票|球|车|钥匙|东西|手机|电脑|相机|平板|铅笔盒|文具盒|衣服|帽子|玩具|资料|文件|设备|工具|它|这些|那些)$/u.test(prefix);
      // 看完 / 用完 can also introduce an additional action (看完还给作者点了赞).
      // In that case only a recipient ending the clause signals a return.
      const returning=/(?:归|如数|按时|原样|尽快)$/.test(prefix);
      const recipient=/^了?(?:你们?|您|我们?|他们?|她们?|大家|老师|朋友|失主|同桌|图书馆)(?:了|吧|啊|呀|吗|呢|的)?(?:[。！？!?，,；;\s]|$)/.test(suffix);
      const namedRecipient=/(?:用完|看完|借来|已经)$/.test(prefix) &&
        /^了?(?:[小老][\p{Script=Han}]|[\p{Script=Han}]{1,2}(?:老师|同学)|邻居|同事)(?:了|吧|啊|呀|吗|呢)?(?:[。！？!?，,；;\s]|$)/u.test(suffix);
      const additional=/^[\p{Script=Han}]{1,5}(?:买|写|打|讲|发|送|做|带|准备|留|汇|倒|浇|道歉|道了歉|充|点|评|投|推荐|留言)(?:了|过|一|点|钱|信|书|花|茶|水|电话)/u.test(suffix);
      if(!additional && (object || returning || recipient || namedRecipient)) syllables[i]="huan2";
    }
    if(ch==="背" && /^背(?:着|上|起|了)(?:一个|一只|那只|这只|自己的|沉重的|[红黄蓝黑白绿]色的|大|小)?(?:书包|背包|行囊|行李|包袱|(?:孩子|小孩|弟弟|妹妹)(?!的|偷偷|悄悄|瞒|私下|买|准备|给))/.test(sentence.slice(pos)))
      syllables[i]="bei1";
    syllables[i]=contextSound(sentence,pos,syllables[i]);
    pos+=ch.length;
  }
  return syllables.join(" ");
}

function progressive(left:string,right:string) {
  return /(?:看|听|等|拿|提|带|举|握|抱|对|望|跟|随|盯|推|拉|捧|守|靠|穿|戴|摸|骑|坐|摆|放|扛|拖|夹|拎|指|背|趴|躺|站|陪|笑|沿|朝|捏|扶|牵|想)$/.test(left)
    && /^着(?:手(?:机|表|套|电|册|提|中|里|上|指|臂|掌|杖|帕|术)|火(?:车|焰|光|苗|把|炉|锅|花|箭|堆|柴)|急(?:救|诊|匆匆)|凉(?:水|风|茶|鞋)|重(?:物|担|量|点))/.test(right);
}

// Only merge known suffixes. 儿 in 女儿、儿子、儿童 remains independent.
function suffixSound(left:string,right:string) {
  // 时间 starts a new word after 点儿 / 会儿; it is not the noun 儿时.
  if(!/^.[儿]/u.test(right) || /^.儿(?:子|童|女|科|歌|时(?!间|光|候|刻)|戏|孙|媳|园)/u.test(right)) return;
  if(right.startsWith("会儿") && /(?:一|这|那|等|过|待|坐|歇|玩|有|聊|两|多|没多大)$/.test(left)) return "huir4";
  if(right.startsWith("点儿") && /(?:一|有|来|多|少|差|快|慢|小|大|好|半|这|那|零|喝|吃|买|送|给|带|拿|加|做|说|留|找|要)$/.test(left)) return "dianr3";
  if(right.startsWith("块儿") && left.endsWith("一")) return "kuair4";
  if(right.startsWith("孩儿") && left.endsWith("小")) return "hair2";
  return new Map([["哪儿","nar3"],["那儿","nar4"],["这儿","zher4"],["玩儿","wanr2"],["花儿","huar1"]]).get(right.slice(0,2));
}

export function makeArticleTokens(content: string, words: CustomWord[] = [], builtIn=false): ArticleToken[] {
  if(builtIn) return sceneTokens(content);
  const custom=indexTerms(words.map(w=>({text:w.word,pinyin:w.pinyin})));
  const tokens: ArticleToken[] = [];
  // Every token stores a copy of its sentence for contextual practice.
  let contextSize = 0;
  for (const sentence of splitSentences(content)) {
    const characters = [...sentence.matchAll(/\p{Script=Han}/gu)];
    contextSize += sentence.length * characters.length;
    if (contextSize > 6000000) throw new Error("连续长句过多，请补充句号或换行后分篇导入。");
    // Match the UTF-16 offsets used by matchAll/slice, including unknown Han and emoji.
    const readings=new Map<number,string>();
    let offset=0;
    for(const part of pinyin(sentence,{toneType:"num",type:"all"})) {
      if(!sentence.startsWith(part.origin,offset)) throw Error("无法对齐原文，请分句校对。");
      if(part.isZh) readings.set(offset,part.pinyin);
      offset+=part.origin.length;
    }
    const personal=characters.map(c=>custom.get(sentence[c.index!]!)?.find(t=>sentence.startsWith(t.text,c.index)));
    const suffix=characters.map((c,i)=>{
      if(personal[i] || personal[i+1] || sentence[c.index!+1]!=="儿") return;
      return suffixSound(sentence.slice(Math.max(0,c.index!-6),c.index),sentence.slice(c.index,c.index!+6));
    });
    for (let i = 0; i < characters.length;) {
      const char = characters[i]!;
      const start = char.index!;
      // A dictionary match may not consume the start of a later custom word.
      const left=sentence.slice(Math.max(0,start-6),start);
      const right=sentence.slice(start,start+12);
      // Avoid merging across the conjunction, but never consume a custom term.
      const boundary = right.startsWith('水温和') && !personal[i+1] && joinsWaterTemperature(right.slice(2))
        ? {text:'水温',pinyin:'shui3 wen1'}
        : left.endsWith('水温') && joinsWaterTemperature(right) ? {text:'和',pinyin:'he2'} : undefined;
      const term=personal[i] ?? (suffix[i] ? {text:right.slice(0,2),pinyin:suffix[i]!} : undefined)
        ?? boundary
        ?? dictionary.get(sentence[start]!)?.find(t=>
        !(t.text.startsWith("只") && t.text.length>1 && t.pinyin.startsWith("zhi3 ") &&
          zhiSound(sentence.slice(Math.max(0,start-12),start),sentence.slice(start,start+14),"zhi3")==="zhi1") &&
        !((t.text==="晚上" || t.text==="早上") && !isTimeShang(right.slice(1))) &&
        !(t.text.startsWith("着") && progressive(left,right)) &&
        !(t.text==="家长" && /^家长(?:年|期|久)/.test(sentence.slice(start))) &&
        // Do not turn the first syllable of a following noun into a suffix.
        !(t.text==="把子" && /^把子(?:弹|女|孙|弟|宫|公司|目录|程序)/.test(sentence.slice(start))) &&
        !(t.text==="种子" && /[这那几各每一两三多]/.test(sentence[start-1]??"") && /^种子(?:弹|女|孙|类|音)/.test(sentence.slice(start))) &&
        !(t.text==="点心" && /^点心(?:事|情|意|理|思|痛|动|急|疼|血)/.test(sentence.slice(start))) &&
        !(t.text==="得分" && mustDivide.test(right)) &&
        !(t.text==="教学" && sentence.startsWith("教学生",start)) &&
        !(t.text==="有意" && sentence.startsWith("有意思",start)) &&
        !(t.text==="有着" && /^有着(?:急(?!需|切|迫|事)|手(?:处理|准备|开始|研究|实施|解决|调查|办理|安排|建设|制定|进行)|火|陆|凉)/.test(sentence.slice(start))) &&
        sentence.startsWith(t.text,start) && !personal.slice(i+1,i+[...t.text].length).some((p,k)=>p || suffix[i+k+1]));
      const text=term?.text ?? char[0];
      const reading=personal[i]?.pinyin
        ?? term?.pinyin ?? readings.get(start) ?? "";
      const py=personal[i] || suffix[i] ? reading : contextualSounds(sentence,start,text,reading);
      tokens.push({ text, pinyin: canonicalPinyin(py), sentence, start, end: start + text.length });
      i += [...text].length;
    }
  }
  return tokens;
}

export function contextWindow(context:string,text:string,limit:number) {
  const all=Array.from(context);
  if(all.length<=limit) return context;
  const marker="【"+text+"】";
  const target=context.includes(marker) ? marker : text;
  const at=Array.from(context.slice(0,Math.max(0,context.indexOf(target)))).length;
  const start=Math.min(all.length-limit,Math.max(0,at-Math.floor((limit-Array.from(target).length)/2)));
  return all.slice(start,start+limit).join("");
}

// A saved mistake has no offset. Keep the target identifiable if the same
// character occurs with two readings in the original sentence.
export function reviewContext(sentence:string, start:number, text:string) {
  if(sentence.indexOf(text)===sentence.lastIndexOf(text)) return contextWindow(sentence,text,96);
  const end=start+text.length;
  if(text==="上") {
    if(/[早晚路]$/.test(sentence.slice(0,start)) && contextSound(sentence,start,"shang5")==="shang5") return sentence.slice(start-1,end);
    if(/^上(?:班|学|课)/.test(sentence.slice(start))) return sentence.slice(start,end+1);
  }
  const before=Array.from(sentence.slice(0,start)).slice(-6).join("");
  const after=Array.from(sentence.slice(end)).slice(0,6).join("");
  return before+"【"+text+"】"+after;
}

// Keep saved corrections when adding sentence context to articles from version 0.1.0.
export function contextualTokens(article: Article): ArticleToken[] {
  let cursor = 0;
  return article.tokens.map((token) => {
    if (token.sentence !== undefined) return token;
    const index = article.content.indexOf(token.text, cursor);
    if (index < 0) return token;
    let left = index; let right = index + token.text.length;
    while (left > 0 && !/[。！？!?\n]/.test(article.content[left - 1]!)) left--;
    while (right < article.content.length && !/[。！？!?\n]/.test(article.content[right]!)) right++;
    if (right < article.content.length) right++;
    cursor = index + token.text.length;
    return { ...token, sentence: article.content.slice(left, right), start: index - left, end: index - left + token.text.length };
  });
}
