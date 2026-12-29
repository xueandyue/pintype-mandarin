import { wordReading } from "./data";
import type { TrainingItem } from "./types";
const entries = [
  ["星光", "xing1 guang1"], ["森林", "sen1 lin2"], ["萤火", "ying2 huo3"], ["梦想", "meng4 xiang3"],
  ["清风", "qing1 feng1"], ["山谷", "shan1 gu3"], ["晨光", "chen2 guang1"], ["深蓝", "shen1 lan2"],
  ["竹林", "zhu2 lin2"], ["树叶", "shu4 ye4"], ["松林", "song1 lin2"], ["春风", "chun1 feng1"],
  ["种子", "zhong3 zi5"], ["彩虹", "cai3 hong2"], ["草地", "cao3 di4"], ["灿烂", "can4 lan4"],
  ["闪电", "shan3 dian4"], ["山川", "shan1 chuan1"], ["沙滩", "sha1 tan1"], ["潮汐", "chao2 xi1"],
  ["海浪", "hai3 lang4"], ["海风", "hai3 feng1"], ["帆船", "fan1 chuan2"], ["远航", "yuan3 hang2"],
  ["港湾", "gang3 wan1"], ["深海", "shen1 hai3"], ["珊瑚", "shan1 hu2"], ["珍珠", "zhen1 zhu1"],
  ["城市", "cheng2 shi4"], ["霓虹", "ni2 hong2"], ["灯光", "deng1 guang1"], ["夜空", "ye4 kong1"],
  ["流星", "liu2 xing1"], ["星辰", "xing1 chen2"], ["宇宙", "yu3 zhou4"], ["银河", "yin2 he2"],
  ["勇气", "yong3 qi4"], ["坚持", "jian1 chi2"], ["挑战", "tiao3 zhan4"], ["胜利", "sheng4 li4"],
  ["专注", "zhuan1 zhu4"], ["探索", "tan4 suo3"], ["征程", "zheng1 cheng2"], ["出发", "chu1 fa1"],
  ["超越", "chao1 yue4"], ["自信", "zi4 xin4"], ["思考", "si1 kao3"], ["速度", "su4 du4"],
  ["信心", "xin4 xin1"], ["心情", "xin1 qing2"], ["风景", "feng1 jing3"], ["声音", "sheng1 yin1"],
  ["认真", "ren4 zhen1"], ["振奋", "zhen4 fen4"], ["身份", "shen1 fen4"], ["分明", "fen1 ming2"],
  ["温暖", "wen1 nuan3"], ["奔跑", "ben1 pao3"], ["光芒", "guang1 mang2"], ["方向", "fang1 xiang4"],
  ["安全", "an1 quan2"], ["安静", "an1 jing4"], ["蓝天", "lan2 tian1"], ["浪花", "lang4 hua1"],
  ["指南针", "zhi3 nan2 zhen1"], ["北极星", "bei3 ji2 xing1"], ["小行星", "xiao3 xing2 xing1"],
  ["流星雨", "liu2 xing1 yu3"], ["萤火虫", "ying2 huo3 chong2"], ["蒲公英", "pu2 gong1 ying1"],
  ["乘风破浪", "cheng2 feng1 po4 lang4"], ["星辰大海", "xing1 chen2 da4 hai3"], ["勇往直前", "yong3 wang3 zhi2 qian2"],
  ["全力以赴", "quan2 li4 yi3 fu4"], ["坚持不懈", "jian1 chi2 bu4 xie4"], ["春暖花开", "chun1 nuan3 hua1 kai1"],
];
export const arcadeWords: TrainingItem[] = entries.map(([text, pinyin], index) => ({ id: `arcade-${index}`, text: text!, pinyin: wordReading(text!,pinyin!) }));
