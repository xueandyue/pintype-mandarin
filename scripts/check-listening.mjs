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
  const {playPronunciation,stopPronunciation,stopAutomaticPronunciation} = await server.ssrLoadModule("/src/audio.ts");
  const sample = {id:"test",text:"好",pinyin:"hao3"};
  let spoken=0, outcome;
  globalThis.isTauri=true;
  globalThis.window={
    setTimeout, clearTimeout, __TAURI_INTERNALS__:{invoke:async()=>"/test.ogg",convertFileSrc:path=>path},
    speechSynthesis:{getVoices:()=>[voice("zh-CN")],cancel(){},speak(u){spoken++;u.onend();}}
  };
  globalThis.SpeechSynthesisUtterance=class { constructor(text){this.text=text;} };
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
    const {parsePreferences,preferences,settingsKey,setMode}=await server.ssrLoadModule("/src/preferences.ts");
    const fallback=parsePreferences("{");
    assert.equal(fallback.modes.daily,true);
    assert.equal(fallback.modes.flow,false);
    assert.deepEqual(parsePreferences('{"speed":-1,"volume":101,"count":null,"modes":{"rain":1}}'),fallback);
    const storage = new Map([[settingsKey, JSON.stringify({source:"system",speed:1.5,volume:35,repeats:2})],
      ["pintype.earAuto","no"],["pintype.plain","yes"]]);
    globalThis.localStorage={getItem:k=>storage.get(k)??null};
    assert.equal(preferences().modes.listening,false);
    assert.equal(preferences().plain,true);
    const cues=[];
    window.speechSynthesis.speak=u=>{cues.push([u.rate,u.volume]);u.onend()};
    await playPronunciation(sample);
    assert.deepEqual(cues,[[1.29,0.35],[1.29,0.35]]);
    window.speechSynthesis.speak=u=>{u.onend();setTimeout(stopPronunciation,5)};
    await assert.rejects(playPronunciation(sample),/取消/);
    // A storage event can arrive in the silent interval between repeats.
    let plays=0;
    window.speechSynthesis.speak=u=>{
      plays++;
      u.onend();
      if(plays<=2) setTimeout(stopAutomaticPronunciation,5);
    };
    await assert.rejects(playPronunciation(sample,1,{automatic:true}),/取消/);
    assert.equal(plays,1);
    await playPronunciation(sample);
    assert.equal(plays,3);
    // Mute in another window between repetitions, before its storage event arrives.
    window.speechSynthesis.speak=u=>{
      plays++;
      u.onend();
      storage.set(settingsKey,'{"volume":0}');
    };
    await assert.rejects(playPronunciation(sample,1,{automatic:true}),/音量为零/);
    assert.equal(plays,4);
    storage.set(settingsKey,'{"auto":false,"modes":{"words":false}}');
    globalThis.localStorage.setItem=(k,v)=>storage.set(k,v);
    window.dispatchEvent=()=>true;
    assert.equal(setMode("words",true),true);
    assert.equal(preferences().modes.words,true);
    assert.equal(preferences().auto,false);
    storage.set(settingsKey,'{"volume":0}');
    await assert.rejects(playPronunciation(sample),/音量/);

    // Advance a virtual recording to whichever comes first, playback end or timeout.
    storage.set(settingsKey,'{"speed":0.5}');
    const timers=new Set();
    window.setTimeout=(fire,ms)=>{
      if(ms===80 || ms===350) return queueMicrotask(fire);
      const timer={fire,ms};
      timers.add(timer);
      return timer;
    };
    window.clearTimeout=timer=>timers.delete(timer);
    for(const [duration,speed] of [[55,1],[40,0.75],[60,0.75],[Infinity,0.75],[0,1]]){
      globalThis.Audio=class {
        pause(){}
        async play(){
          this.duration=duration;
          if(duration) this.onloadedmetadata?.();
          const [deadline]=[...timers].sort((a,b)=>a.ms-b.ms);
          const endMs=(Number.isFinite(duration)?duration:60)*1000/this.playbackRate;
          if(!duration || deadline.ms<=endMs) deadline.fire();
          else this.onended();
        }
      };
      const result=playPronunciation({...sample,onlyRecorded:true},speed);
      if(duration) assert.equal(await result,"本地录音");
      else await assert.rejects(result,/录音播放超时/);
      assert.equal(timers.size,0);
    }
    // Model a slow voice without waiting minutes for an actual utterance.
    const sentence="今天我去学校".repeat(30)+"。";
    storage.set(settingsKey,'{"speed":0.5,"source":"system","repeats":2}');
    const parts=[];
    window.speechSynthesis.speak=u=>{
      const [deadline]=timers;
      parts.push(u.text);
      const durationMs=Array.from(u.text).length*1000/(5*u.rate);
      if(deadline.ms<=durationMs) deadline.fire();
      else u.onend();
    };
    for(const speed of [1,0.75]){
      parts.length=0;
      await playPronunciation({...sample,sentence},speed);
      assert.equal(parts.join(""),sentence.repeat(2));
      assert.ok(parts.length>2);
      assert.equal(timers.size,0);
    }
    parts.length=0;
    window.speechSynthesis.speak=u=>{parts.push(u.text);u.onend();stopPronunciation();};
    await assert.rejects(playPronunciation({...sample,sentence}),/取消/);
    assert.equal(parts.length,1);
    window.speechSynthesis.speak=()=>[...timers][0].fire();
    await assert.rejects(playPronunciation({...sample,sentence}),/语音播放超时/);
    assert.equal(timers.size,0);
    console.log("长句慢速合成、整句重复、跨段取消和超时保护检查通过。");
  } finally {
    for(const key of ["localStorage","isTauri","window","SpeechSynthesisUtterance","Audio"]) delete globalThis[key];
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
