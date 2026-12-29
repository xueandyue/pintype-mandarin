import { attemptDay } from "./outcomes";
import { listeningBank, pairs } from "./coach";
import { shuffle } from "./learning";
import { afterDays, localDay } from "./reviewSchedule";
import type { Attempt, TrainingItem } from "./types";

// Short sentences with a fixed reading, avoiding tone sandhi and ambiguous readings.
const lines = [
  "清晨空气清新 qing1 chen2 kong1 qi4 qing1 xin1",
  "春天百花开 chun1 tian1 bai3 hua1 kai1",
  "窗外在下雨 chuang1 wai4 zai4 xia4 yu3",
  "山上有松树 shan1 shang4 you3 song1 shu4",
  "河边风真大 he2 bian1 feng1 zhen1 da4",
  "天空真蓝 tian1 kong1 zhen1 lan2",
  "白云飘过山顶 bai2 yun2 piao1 guo4 shan1 ding3",
  "东边日出 dong1 bian1 ri4 chu1",
  "林中传来鸟声 lin2 zhong1 chuan2 lai2 niao3 sheng1",
  "夜空星光灿烂 ye4 kong1 xing1 guang1 can4 lan4",
  "今天真热 jin1 tian1 zhen1 re4",
  "湖面很平静 hu2 mian4 hen3 ping2 jing4",
  "窗外阳光明媚 chuang1 wai4 yang2 guang1 ming2 mei4",
  "请坐前排 qing3 zuo4 qian2 pai2",
  "请认真听讲 qing3 ren4 zhen1 ting1 jiang3",
  "请看黑板 qing3 kan4 hei1 ban3",
  "请先排队 qing3 xian1 pai2 dui4",
  "保持安静 bao3 chi2 an1 jing4",
  "请开门 qing3 kai1 men2",
  "请慢行 qing3 man4 xing2",
  "请注意安全 qing3 zhu4 yi4 an1 quan2",
  "请关灯 qing3 guan1 deng1",
  "出门带好钥匙 chu1 men2 dai4 hao3 yao4 shi5",
  "请按时到达 qing3 an4 shi2 dao4 da2",
  "明天去深圳 ming2 tian1 qu4 shen1 zhen4",
  "中午吃面条 zhong1 wu3 chi1 mian4 tiao2",
  "清晨去跑步 qing1 chen2 qu4 pao3 bu4",
  "火车进站 huo3 che1 jin4 zhan4",
  "地铁就在前方 di4 tie3 jiu4 zai4 qian2 fang1",
  "飞机准时起飞 fei1 ji1 zhun3 shi2 qi3 fei1",
  "路灯亮了 lu4 deng1 liang4 le5",
  "他在读书 ta1 zai4 du2 shu1",
  "她爱弹琴 ta1 ai4 tan2 qin2",
  "每天练习拼音 mei3 tian1 lian4 xi2 pin1 yin1",
  "学习普通话 xue2 xi2 pu3 tong1 hua4",
  "发音越来越准 fa1 yin1 yue4 lai2 yue4 zhun3",
];

const shortLines:TrainingItem[]=lines.map(line=>{
  const [text,...sounds]=line.split(" ");
  return {id:"ear-line-"+text,text,pinyin:sounds.join(" "),note:"短句听写"};
});

const seen=new Set<string>();
const singles:TrainingItem[]=[];
for (const pair of pairs.flat()) {
  for (const item of pair) {
    if(seen.has(item.pinyin)) continue;
    seen.add(item.pinyin);
    singles.push({...item,id:"ear-"+item.text,choices:pair.map(c=>c.pinyin)});
  }
}

export const stages=[
  {title:"单字辨音",hint:"听一个字，从两个近音里选出正确拼音。",items:singles},
  {title:"词语听写",hint:"听双音节词，用数字声调写出完整拼音。",items:listeningBank},
  {title:"短句听写",hint:"听完整句话，按本调连写，轻声用 5 或 0。",items:shortLines},
];

export function earDeck(items:TrainingItem[], onlyRecorded:boolean) {
  return items.map(item=>({...item,onlyRecorded,choices:item.choices?shuffle(item.choices):undefined}));
}

export function weeklyListening(attempts:Attempt[],today=localDay()) {
  const start=afterDays(today,-6);
  const rows=stages.map(()=>({count:0,right:0}));
  for (const a of attempts) {
    if (a.mode!=="listening") continue;
    const day=attemptDay(a);
    if(day<start || day>today) continue;
    const row=rows[Math.min(2,a.expected.trim().split(/\s+/).length-1)];
    row.count++;
    row.right+=Number(a.correct);
  }
  return rows;
}
