// Run with Node 22.14+ --experimental-strip-types. See resources/notices.
import { readFile, writeFile } from 'node:fs/promises';
import { pinyin } from 'pinyin-pro';
import { canonicalPinyin, validateReading } from '../src/pinyinCore.ts';
const [dictPath, charPath, flag] = process.argv.slice(2);
if (!dictPath || !charPath || (flag && flag !== '--check') || process.argv.length > 5) {
  throw Error('用法 npm run bank:build -- <modern.json> <tongyong-guifan-2013.txt> [--check]');
}
const entries = Object.entries(JSON.parse(await readFile(dictPath,'utf8')))
  .sort((a,b) => b[1][1] - a[1][1]);
const common = (await readFile(charPath,'utf8')).split(/\r?\n/).filter(line => /^.\t\d+$/u.test(line)).slice(0,3500).map(line=>line.split('\t')[0]);
const single = new Map(common.map(c => [c,pinyin(c,{type:'array',toneType:'num',multiple:true}).map(canonicalPinyin)]));
const words = [], examples = new Map(), sounds = new Map();
const dict = new Map(entries);
for (const [text,[marks]] of entries) {
  if (!/^[\u4e00-\u9fff]{2,4}$/.test(text) || /[一不儿]/.test(text)) continue;
  const py = canonicalPinyin(marks);
  if (validateReading(text,py) || py !== canonicalPinyin(pinyin(text,{toneType:'num'}))) continue;
  const parts = py.split(' ');
  for (const [i,c] of [...text].entries()) {
    if (!single.has(c) || !single.get(c).includes(parts[i]) || parts[i].endsWith('5')) continue;
    if (!examples.has(c)) examples.set(c,[parts[i],text]);
    if (!sounds.has(c)) sounds.set(c,new Set());
    sounds.get(c).add(parts[i]);
  }
  if ([...text].every(c => single.has(c))) words.push([text,py]);
}
const contexts = {
  们:'men5 我们',啊:'a5 好啊',么:'me5 什么',嘛:'ma5 好嘛',粘:'nian2 粘土',沈:'shen3 沈阳',
  隋:'sui2 隋朝',彭:'peng2 姓彭',逮:'dai4 逮捕',蚌:'bang4 河蚌',抡:'lun1 抡起',嚣:'xiao1 喧嚣',
  裳:'shang5 衣裳',辗:'zhan3 辗转',瘩:'da5 疙瘩',不:'bu4 不安',地:'di4 土地',得:'de2 得到',哪:'na3 哪里'
};
const chars = common.map(c=>{
  if (contexts[c]) return [c,...contexts[c].split(' '),dict.get(c)?.[1] ?? 0];
  const primary = single.get(c)[0];
  const [py,example] = examples.get(c) ?? [primary,''];
  return [c, single.get(c).length > 1 && example ? py : primary, single.get(c).length > 1 ? example : '', dict.get(c)?.[1] ?? 0];
}).sort((a,b)=>b[3]-a[3]).map(([c,py,example])=>[c,py,example]);
const selected=words.slice(0,5200).map(([text,py]) => [text,py,[...text].filter(c=>sounds.get(c)?.size>1).join('')]);
const missing=chars.filter(([c,py])=>validateReading(c,py));
if(missing.length || chars.length !== 3500 || selected.length < 5000) throw Error(JSON.stringify([missing,chars.length,selected.length]));
const output={chars,words:selected};
const destination = new URL('../src/bank/graded.json', import.meta.url);
if (flag === '--check') {
  const saved = JSON.parse(await readFile(destination, 'utf8'));
  if (JSON.stringify(saved) !== JSON.stringify(output)) throw Error('生成结果与 graded.json 不一致，未写入任何文件。');
  console.log('分级词库一致。');
} else {
  await writeFile(destination, JSON.stringify(output)+'\n');
}
console.log(chars.length,selected.length,selected.filter(a=>a[2]).length, chars.filter(([c,_,e])=>single.get(c).length>1&&!e).map(a=>a[0]).join(''));
