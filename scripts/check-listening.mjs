import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  configFile:false,
  server:{middlewareMode:true,hmr:false,watch:null},
  optimizeDeps:{noDiscovery:true}
});
try {
  const {localMandarinVoice} = await server.ssrLoadModule("/src/audio.ts");
  const voice = (lang, localService=true) => ({lang,localService,voiceURI:lang});
  assert.equal(localMandarinVoice([voice("zh-CN",false),voice("zh-HK")]),undefined);
  assert.equal(localMandarinVoice([voice("zh-TW"),voice("zh_Hans_CN")]).lang,"zh_Hans_CN");
  assert.equal(localMandarinVoice([voice("zh-TW")]), undefined);
  assert.equal(localMandarinVoice([voice("zh-TW")],"zh-TW").lang,"zh-TW");
  assert.equal(localMandarinVoice([voice("zh-TW",false)],"zh-TW"),undefined);
  assert.equal(localMandarinVoice([voice("zh-TW"),voice("cmn")],"zh-TW").lang,"cmn");
  assert.equal(localMandarinVoice([voice("zh-HK")],"zh-HK"),undefined);
  const {playPronunciation,stopPronunciation} = await server.ssrLoadModule("/src/audio.ts");
  const sample = {id:"test",text:"好",pinyin:"hao3"};
  let spoken=0, outcome;
  globalThis.isTauri=true;
  globalThis.window={
    setTimeout, __TAURI_INTERNALS__:{invoke:async()=>"/test.ogg",convertFileSrc:path=>path},
    speechSynthesis:{getVoices:()=>[voice("zh-CN")],cancel(){},speak(u){spoken++;u.onend();}}
  };
  globalThis.SpeechSynthesisUtterance=class {};
  globalThis.Audio=class {
    pause(){}
    async play(){
      if(outcome==="cancel") return stopPronunciation();
      if(outcome==="ok") return this.onended();
      if(typeof outcome==="number"){this.error={code:outcome};return this.onerror();}
      throw new DOMException("test",outcome);
    }
  };
  try {
    for(outcome of [3,4,"NotSupportedError"]){
      assert.match(await playPronunciation(sample),/合成语音/);
      await assert.rejects(playPronunciation({...sample,onlyRecorded:true}),/无法解码/);
    }
    outcome="ok";
    assert.equal(await playPronunciation(sample),"本地录音");
    outcome="cancel";
    await assert.rejects(playPronunciation(sample),/取消/);
    for(outcome of [2,"NotAllowedError"]) await assert.rejects(playPronunciation(sample),/无法播放/);
    assert.equal(spoken,3);
  } finally {
    for(const key of ["isTauri","window","SpeechSynthesisUtterance","Audio"]) delete globalThis[key];
  }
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
