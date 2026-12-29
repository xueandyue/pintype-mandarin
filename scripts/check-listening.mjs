import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  configFile:false,
  server:{middlewareMode:true,hmr:false,watch:null},
  optimizeDeps:{noDiscovery:true}
});
try {
  const load=name=>server.ssrLoadModule("/src/"+name+".ts");
  const {stages,earDeck,weeklyListening}=await load("listening");
  const {analyzePinyin,validateReading}=await load("pinyin");
  const {audioKey}=await load("audio");
  const keys=new Set();
  for(const [index,stage] of stages.entries()){
    const deck=earDeck(stage.items,true);
    assert.ok(deck.length>=20);
    for(const item of deck){
      const key=audioKey(item);
      assert.ok(!keys.has(key),key);
      keys.add(key);
      assert.match(key,/^[a-z0-9-]{1,220}$/);
      assert.ok(item.onlyRecorded);
      assert.equal(validateReading(item.text,item.pinyin),null,item.text+" "+item.pinyin);
      assert.equal(Math.min(2,item.text.length-1),index);
      assert.ok(analyzePinyin(item.pinyin,item.pinyin.replaceAll(" ","")).correct,item.text);
      if(!index) {
        assert.equal(item.choices.length,2);
        assert.equal(item.choices.filter(c=>analyzePinyin(item.pinyin,c).correct).length,1,item.text);
      } else assert.equal(item.choices,undefined);
    }
    console.log(stage.title,stage.items.length);
  }
  const row={created_at:"2026-01-01T08:30:00+08:00",mode:"listening",correct:true,expected:"zao3"};
  const stats=weeklyListening([row,{...row,expected:"zao3 chen2",correct:false},
    {...row,expected:"jin1 tian1 zhen1 re4"},{...row,mode:"retry:listening"},
    {...row,mode:"assessment_audio"},{...row,created_at:"2025-12-31T12:00:00+08:00"}],"2026-01-07");
  assert.deepEqual(stats,[{count:1,right:1},{count:1,right:0},{count:1,right:1}]);
  console.log("听力材料、资源标识、选项与七天首答统计检查通过。");
} finally {
  await server.close();
}
