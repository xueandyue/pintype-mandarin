import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  configFile:false, server:{middlewareMode:true,hmr:false,watch:null}, optimizeDeps:{noDiscovery:true}
});
try {
  const load = name => server.ssrLoadModule("/src/" + name + ".ts");
  const { parseWords, csvWords, favorite, matches, readText } = await load("library");
  const { makeArticleTokens } = await load("articles");
  const { loadSnapshot, manageLibrary, deleteArticle } = await load("storage");
  const store = new Map();
  globalThis.localStorage = {getItem:k=>store.get(k)??null, setItem:(k,v)=>store.set(k,v)};
  const source = '\uFEFF词语,拼音,备注\r\n深圳,shen1 zhen4,"地名, ""广东"""\n银行\tyín háng\n普通话\n银行,yin2 xing2\n错题,cuo4\n甲,"jia3\n中国 zhong1 guo2';
  const tsv = parseWords('"深圳"\t"shen1 zhen4"\t"地名, ""广东"""',[])[0];
  assert.equal(tsv.error,'');
  assert.deepEqual(tsv.item,{word:'深圳',pinyin:'shen1 zhen4',note:'地名, "广东"'});
  assert.equal(parseWords('"深圳","shen1 zhen4","地\t名"',[])[0].item.note,'地\t名');
  const parsed = parseWords(await readText(new Blob([source])), []);
  assert.deepEqual(parsed.filter(r=>r.error).map(r=>r.number), [5,6,7]);
  const items = parsed.filter(r=>!r.error).map(r=>r.item);
  assert.equal(items[0].note, '地名, "广东"');
  assert.equal(items[1].pinyin,"yin2 hang2");
  assert.equal(items[2].pinyin,"pu3 tong1 hua4");
  assert.deepEqual(parseWords(csvWords(items),[]).map(r=>r.item),items);
  for(const note of ["'=原文","'@同学","'-提示","''+示例","'''@多人","'普通","=原文","+示例","@同学","-提示","正常备注",'="备注,带引号"','='+ '字'.repeat(99)]) {
    const item={word:'深圳',pinyin:'shen1 zhen4',note};
    const csv=csvWords([item]);
    if(/^[=+@-]/.test(note)) assert.ok(csv.includes(`"'${note[0]}`));
    const [row]=parseWords(csv,[]);
    assert.equal(row.error,'');
    assert.deepEqual(row.item,item);
  }
  assert.equal(parseWords("词语,拼音,备注\n深圳,shen1 zhen4,'@同学",[])[0].item.note,"'@同学");
  const longRows=parseWords(['深圳','装'.repeat(31),'窗'.repeat(40),'双'.repeat(40),'装'.repeat(41),'花,'+'a'.repeat(361)].join('\n'),[]);
  assert.deepEqual(longRows.filter(r=>!!r.error).map(r=>r.number),[5,6]);
  assert.deepEqual(longRows.slice(1,4).map(r=>r.item.pinyin.length),[247,319,319]);
  const longItems=longRows.slice(0,4).map(r=>r.item);
  assert.deepEqual(parseWords(csvWords(longItems),[]).map(r=>r.item),longItems);
  assert(matches("深圳","shen1 zhen4","","shenzhen"));
  await assert.rejects(readText(new Blob([Uint8Array.of(255)])),/UTF-8/);
  assert.throws(()=>makeArticleTokens("中".repeat(3000)),/长句/);

  assert.equal(await manageLibrary({action:"Words",items,replace:false}),4);
  assert.equal(await manageLibrary({action:"Words",items,replace:false}),0);
  const words = (await loadSnapshot()).words;
  assert(parseWords("银行",words)[0].existing);
  const readings = ["háng","xíng","hang2"].map(pinyin=>favorite({text:"行",pinyin}));
  assert.equal(await manageLibrary({action:"Star",items:readings,value:true}),2);
  await manageLibrary({action:"Delete",ids:words.map(w=>w.id)});
  const after = await loadSnapshot();
  assert.equal(after.words.length,0);
  assert.equal(after.favorites.length,2);
  const article = {title:"样文",content:"去银行。",tokens:makeArticleTokens("去银行。",words)};
  assert(article.tokens.some(t=>t.text==="银行"&&t.pinyin==="yin2 hang2"));
  assert.equal(await manageLibrary({action:"Articles",items:[article,article]}),1);
  const id = (await loadSnapshot()).articles[0].id;
  await manageLibrary({action:"Mark",id,value:true});
  assert.deepEqual((await loadSnapshot()).favorite_articles,[id]);
  await deleteArticle(id,0);
  assert.deepEqual((await loadSnapshot()).favorite_articles,[]);
  console.log("词库导入、导出、收藏、多音字与文章去重检查通过");
} finally {
  await server.close();
}
