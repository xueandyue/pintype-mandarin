import readings from "./bank/readings.json";
import neutral from "./bank/neutral.json";
import graded from "./bank/graded.json";
import type { TrainingItem } from "./types";

// One answer per standalone word. A sense with a different reading needs a context.
export const neutralReadings = new Map(Object.entries(neutral.readings));
const examples = new Map(Object.entries(neutral.contexts));
const corrections = new Map(Object.entries({
  逮捕:"dai4 bu3", 喧嚣:"xuan1 xiao1", 辗转:"zhan3 zhuan3", 还书:"huan2 shu1",
  还钱:"huan2 qian2", 还债:"huan2 zhai4", 还款:"huan2 kuan3", 行长:"hang2 zhang3",
  行走:"xing2 zou3", 长江:"chang2 jiang1", 长大:"zhang3 da4", 着火:"zhao2 huo3",
  睡着:"shui4 zhao2", 弹琴:"tan2 qin2", 子弹:"zi3 dan4", 种树:"zhong4 shu4",
  啰唆:"luo1 suo5", 任务:"ren4 wu4", 妻子:"qi1 zi5",
  理发:"li3 fa4", 洗发水:"xi3 fa4 shui3", 发丝:"fa4 si1", 理发店:"li3 fa4 dian4",
  剪发:"jian3 fa4", 发型:"fa4 xing2", 短发:"duan3 fa4", 发梢:"fa4 shao1",
  坚持不懈:"jian1 chi2 bu4 xie4",
}));
function standardize(item:TrainingItem):TrainingItem {
  const {text}=item;
  const neutralSound=neutralReadings.get(text);
  const pinyin=neutralSound ?? corrections.get(text) ?? item.pinyin;
  const context=examples.get(text);
  const note=neutralSound && !item.note?.includes("轻声") ? item.note+" · 轻声" : item.note;
  return {...item,pinyin,note,...(context ? {context} : {})};
}

export const corePhrases: TrainingItem[] = [
  { id: "深圳", audioId: "shen-zhen", text: "深圳", pinyin: "shen1 zhen4", note: "翘舌音练习" },
  { id: "中国", audioId: "zhong-guo", text: "中国", pinyin: "zhong1 guo2", note: "zh / z 对比" },
  { id: "拼音", text: "拼音", pinyin: "pin1 yin1", note: "前后鼻音" },
  { id: "普通话", text: "普通话", pinyin: "pu3 tong1 hua4", note: "后鼻音" },
  { id: "银行", text: "银行", pinyin: "yin2 hang2", note: "多音字：行" },
  { id: "行走", text: "行走", pinyin: "xing2 zou3", note: "多音字：行" },
  { id: "重庆", text: "重庆", pinyin: "chong2 qing4", note: "多音字：重" },
  { id: "成长", text: "成长", pinyin: "cheng2 zhang3", note: "翘舌音组合" },
  { id: "长大", text: "长大", pinyin: "zhang3 da4", note: "多音字：长" },
  { id: "知道", text: "知道", pinyin: "zhi1 dao4", note: "zh / z 对比" },
  { id: "知识", text: "知识", pinyin: "zhi1 shi5", note: "翘舌音" },
  { id: "支持", text: "支持", pinyin: "zhi1 chi2", note: "zh / ch 对比" },
  { id: "正常", text: "正常", pinyin: "zheng4 chang2", note: "zh / ch 与后鼻音" },
  { id: "认真", text: "认真", pinyin: "ren4 zhen1", note: "翘舌音" },
  { id: "人民", text: "人民", pinyin: "ren2 min2", note: "n / l 与前后鼻音" },
  { id: "南方", text: "南方", pinyin: "nan2 fang1", note: "an / ang 对比" },
  { id: "南京", text: "南京", pinyin: "nan2 jing1", note: "an / ing 对比" },
  { id: "上海", text: "上海", pinyin: "shang4 hai3", note: "sh 与后鼻音" },
  { id: "北京", text: "北京", pinyin: "bei3 jing1", note: "en / ing 对比" },
  { id: "学习", text: "学习", pinyin: "xue2 xi2", note: "x / sh 对比" },
  { id: "练习", text: "练习", pinyin: "lian4 xi2", note: "n / l 对比" },
  { id: "朋友", text: "朋友", pinyin: "peng2 you5", note: "二声与轻声" },
  { id: "时间", text: "时间", pinyin: "shi2 jian1", note: "翘舌音" },
  { id: "今天", text: "今天", pinyin: "jin1 tian1", note: "前鼻音" },
  { id: "明天", text: "明天", pinyin: "ming2 tian1", note: "ing / in 对比" },
  { id: "老师", text: "老师", pinyin: "lao3 shi1", note: "n / l 对比" },
  { id: "学生", text: "学生", pinyin: "xue2 sheng5", note: "前后鼻音" },
  { id: "学校", text: "学校", pinyin: "xue2 xiao4", note: "x / sh 对比" },
  { id: "音乐", text: "音乐", pinyin: "yin1 yue4", note: "多音字：乐" },
  { id: "快乐", text: "快乐", pinyin: "kuai4 le4", note: "多音字：乐" },
  { id: "花朵", text: "花朵", pinyin: "hua1 duo3", note: "一声与三声" },
  { id: "环境", text: "环境", pinyin: "huan2 jing4", note: "an / ang 与前后鼻音" },
  { id: "清楚", text: "清楚", pinyin: "qing1 chu5", note: "q / ch 对比" },
  { id: "中国人", text: "中国人", pinyin: "zhong1 guo2 ren2", note: "综合练习" },
  { id: "谢谢", text: "谢谢", pinyin: "xie4 xie5", note: "轻声" },
  { id: "妈妈", text: "妈妈", pinyin: "ma1 ma5", note: "轻声" },
  { id: "怎么", text: "怎么", pinyin: "zen3 me5", note: "轻声" },
  { id: "二声", text: "二声", pinyin: "er4 sheng1", note: "声调练习" },
  { id: "三声", text: "三声", pinyin: "san1 sheng1", note: "声调练习" },
  { id: "特别", text: "特别", pinyin: "te4 bie2", note: "声调练习" },
  { id: "北京欢迎你", text: "北京欢迎你", pinyin: "bei3 jing1 huan1 ying2 ni3", note: "句子练习" },
].map(standardize);

const originalChars: TrainingItem[] = [
  ["中", "zhong1"], ["国", "guo2"], ["深", "shen1"], ["圳", "zhen4"], ["拼", "pin1"], ["音", "yin1"], ["知", "zhi1"], ["道", "dao4"],
  ["人", "ren2"], ["民", "min2"], ["南", "nan2"], ["京", "jing1"], ["上", "shang4"], ["海", "hai3"], ["长", "chang2"], ["行", "hang2"],
  ["练", "lian4"], ["习", "xi2"], ["说", "shuo1"], ["话", "hua4"], ["生", "sheng1"], ["活", "huo2"], ["快", "kuai4"], ["乐", "le4"],
  ["今", "jin1"], ["天", "tian1"], ["明", "ming2"], ["朋", "peng2"], ["友", "you3"], ["老", "lao3"], ["师", "shi1"], ["学", "xue2"],
].map(([text, pinyin]) => ({ id: `char-${text}`, text: text!, pinyin: pinyin!, note: "单字声韵调训练", context: ({ "长": "长度", "行": "银行", "乐": "快乐", "说": "说话", "中": "中国", "上": "上海" } as Record<string, string>)[text!] }));

export const articleSamples = [
  { type:"生活", title: "晨间练习", content: "清晨，阳光照进窗子。我打开电脑，练习拼音和普通话。每天坚持一点点，发音就会越来越清楚。" },
  { type:"出行", title: "深圳的一天", content: "深圳是一座年轻而温暖的城市。早上，我坐地铁去上班，路上听见人们用普通话聊天。" },
  ...readings,
];

const level = (i: number, base: number) => i < base ? '基础' : i < base * 3 ? '进阶' : '拓展';
const charExamples = new Map(Object.entries({系:"系统",弟:"表弟",伯:"伯父",姥:"姥爷"}));
const originals = new Map(originalChars.map(item => [item.text, item]));
export const characterBank: TrainingItem[] = graded.chars.map(([text, pinyin, context], i) => {
  const old = originals.get(text);
  return { id: 'char-' + text, text, pinyin: old?.pinyin ?? pinyin,
    context: charExamples.get(text) ?? (old?.context || (old && old.pinyin !== pinyin ? undefined : context || undefined)),
    note: level(i, 700) + ' · 单字' };
});
const core = new Map(corePhrases.map(item => [item.text, item]));
const baseWords: TrainingItem[] = [
  ...corePhrases.map(item => ({ ...item, note: '基础 · ' + item.note })),
  ...graded.words.flatMap(([text, pinyin, poly], i) => core.has(text) ? [] : [{
    id: 'term-' + text, text, pinyin, note: level(i, 1000) + (poly ? ' · 多音字 ' + poly : ' · 常用词')
  }]).map(standardize)
];

const included = new Set(baseWords.map(item=>item.text));
export const phraseBank: TrainingItem[] = [
  ...baseWords,
  ...Array.from(neutralReadings, ([text,pinyin])=>({id:"term-"+text,text,pinyin,note:"拓展 · 必读轻声"}))
    .filter(item=>!included.has(item.text)).map(standardize),
];
// Active saves embed the old answer. Only refresh identifiable built-in
// questions, never personal or contextual readings with the same spelling.
const gameWords=new Map(phraseBank.map(item=>[item.id,item]));
export function refreshGameWord(item:TrainingItem):TrainingItem {
  const current=gameWords.get(item.id);
  if(item.focus || !current || current.text!==item.text) return item;
  return {...item,pinyin:current.pinyin,context:current.context};
}

const words = new Map(phraseBank.map(item=>[item.text,item.pinyin]));
export function wordReading(text:string, fallback:string) {
  return words.get(text) ?? corrections.get(text) ?? fallback;
}
export const extraReadings = Array.from(corrections, ([text,pinyin])=>({text,pinyin}))
  .filter(item=>!words.has(item.text));
export const neutralPractice:TrainingItem[] = [
  ...phraseBank.filter(item=>neutralReadings.has(item.text)),
  ...neutral.variants.map(entry=>({...entry,id:"sense-"+entry.text,note:"拓展 · 必读轻声"})),
];
