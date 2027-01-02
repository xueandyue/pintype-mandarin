// Run from the project root with Node.js 22.13+ after npm ci.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }
});
try {
  const load = name => server.ssrLoadModule("/src/" + name + ".ts");
  const { analyzePinyin, inputStatus, spelling } = await load("pinyin");
  for (const typed of ["zhong1guo2 ren2", "zhong1guo2ren2", "zhong1guo2 rén"]) {
    assert.ok(analyzePinyin("zhong1 guo2 ren2", typed).correct, typed);
  }
  const { characterBank, phraseBank } = await load("data");
  const { readingBank, sentenceBank } = await load("readingBank");
  const { profile } = await load("coach");
  const { newRun, glyphs, flowAnswer, marked } = await load("flow");
  const sentences = sentenceBank("");
  for (const item of [...characterBank, ...phraseBank, ...sentences]) {
    const letters = spelling(item.pinyin).replace(/\s/g, "");
    assert.ok(analyzePinyin(item.pinyin, letters, true).correct, item.text);
    const live = inputStatus(item.pinyin, letters, true);
    assert.ok(!live.wrong && live.done === live.total, item.text);
  }
  for (const item of [...phraseBank, ...sentences]) {
    const joined = item.pinyin.split(' ').map(marked).join('');
    assert.ok(analyzePinyin(item.pinyin, joined).correct, item.text+' '+joined);
  }
  console.log('声调符号连写',phraseBank.length+sentences.length,'项通过');
  console.log("无空格全拼", characterBank.length, "字", phraseBank.length, "词", sentences.length, "短句");
  const shenzhen = "shen1 zhen4";
  for(const [target,typed] of [['zhong1 guo2','zhōngguó'],['lv3 xing2','lǚxíng'],['xi1 an1',"xī'ān"],['peng2 you5','péngyou'],[shenzhen,'shēnzhèn']]) {
    assert.ok(analyzePinyin(target,typed).correct,typed);
    assert.equal(inputStatus(target,typed,false).done,2);
  }
  for(const typed of ['zhōngguò','zhōng1guó','zhōngguó2','zhōngg uó','zhōngguo'])
    assert.ok(!analyzePinyin('zhong1 guo2',typed).correct,typed);
  for (const text of ["shenzhen", "shen zhen", "shen'zhen"]) {
    assert.ok(analyzePinyin(shenzhen, text, true).correct);
  }
  assert.ok(analyzePinyin("xi1 an1", "xian", true).correct);
  assert.ok(analyzePinyin("lv3 xing2", "lüxing", true).correct);
  assert.ok(!analyzePinyin(shenzhen, "she nzhen", true).correct);
  assert.ok(!analyzePinyin(shenzhen, "shenzhen").correct);
  assert.ok(analyzePinyin(shenzhen, "shen1zhen4").correct);
  assert.ok(inputStatus(shenzhen, "shen", false).needsTone);
  assert.deepEqual(inputStatus(shenzhen,'shēnzh',false),{done:1,total:2,wrong:false,needsTone:false});
  assert.ok(inputStatus(shenzhen, "shenzen", true).wrong);
  assert.equal(inputStatus(shenzhen, "shenzh", true).done, 1);
  assert.deepEqual(analyzePinyin(shenzhen, "senzen", true).tags, ["声母 s / sh", "声母 z / zh"]);
  const rows = profile({recent:[{ mode:"plain:words", item_text:"深圳", expected:shenzhen,
    typed:"shenzhen", created_at:new Date().toISOString(), tags:[] }]});
  assert.equal(rows.find(r => r.skill === "声调").count, 0);
  assert.ok(rows.some(r => r.right > 0));
  const article = readingBank()[1];
  const cells = glyphs(article);
  const repeated=glyphs({content:"你好。你好。",tokens:Array.from({length:2},()=>[
    {text:"你",pinyin:"ni3"},{text:"好",pinyin:"hao3"}
  ]).flat()});
  assert.deepEqual(repeated.map(c=>c.sentenceId),[1,1,2,2]);
  const initial = newRun(article, cells.length, true);
  const wrong = flowAnswer(initial, cells[0], "sen", 1000);
  assert.equal(wrong.mode, "plain:flow");
  assert.equal(wrong.flow.missed, 1);
  assert.equal(wrong.flow.cursor, 0);
  assert.equal(wrong.expected, "shen1");
  const retry = flowAnswer(wrong.flow, cells[0], "shen", 2000);
  assert.equal(retry.mode, "retry:plain:flow");
  assert.equal(retry.flow.missed, 1);
  assert.equal(retry.flow.cursor, 1);
} finally {
  await server.close();
}

// Simulate an upgrade without opening the user's database.
const db = new DatabaseSync(":memory:");
const migration = name => fs.readFileSync("src-tauri/migrations/" + name, "utf8");
for (const name of fs.readdirSync("src-tauri/migrations").filter(f => /^00[1-7]_.*\.sql$/.test(f)).sort()) {
  db.exec(migration(name));
}
db.exec("INSERT INTO typing_runs VALUES('saved',-2,0,'{}','2026-12-01');INSERT INTO article_progress VALUES('-2',7,34);");

db.exec("INSERT INTO typing_runs VALUES('old',-2,1,'{}','2026-12-02')");
db.prepare("UPDATE typing_runs SET payload=? WHERE id='old'").run(JSON.stringify({total:28,elapsed:50000,missed:1}));
db.exec(migration("008_typing_modes.sql"));
const put=db.prepare("INSERT INTO typing_runs VALUES(?,-2,?,?,'2026-12-02',1)");
put.run('new',0,'{}');
for (const [id,total,elapsed] of [['a',34,30000],['b',94,90000],['skip',4,950]])put.run(id,1,JSON.stringify({total,elapsed,missed:2}));
const agg=fs.readFileSync('src-tauri/src/db.rs','utf8').split('"WITH finished_runs AS (')[1].split('"')[0];
const list=db.prepare(('WITH finished_runs AS ('+agg).replace('?1','?')).all('2026-12-01');
const active=db.prepare("select plain,id from typing_runs where finished=0 order by plain").all();
assert.deepEqual(list.map(x=>Object.values(x).slice(1)),[[0,1,28,50000,1],[1,2,128,120000,4]]);
assert.deepEqual(active.map(x=>Object.values(x)),[[0,'saved'],[1,'new']]);
assert.equal(db.prepare("select next_index from article_progress where article_key='-2'").get().next_index,7);
assert.throws(()=>put.run('new2',0,'{}'));
db.close();
console.log("判分、实时提示、连打纠正、旧版升级与字速汇总检查通过。");
