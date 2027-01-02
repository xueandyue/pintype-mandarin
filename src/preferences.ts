import { useEffect, useState } from "react";

export const settingsKey = "pintype.preferences.v1";
export const modeNames = {
  daily:"今日计划与专项加练", pinyin:"单字与拼音训练", words:"词语与词库", contrast:"易混音对比",
  review:"错音复习", listening:"听音与跟读", article:"文章逐题", sentence:"场景短句",
  flow:"连续打字 · 朗读语境", rain:"拼音雨", sprint:"极速冲刺", boss:"弱点 Boss", survival:"生存挑战", endless:"无尽挑战"
};
export type VoiceMode = keyof typeof modeNames;
const modes: Record<VoiceMode,boolean> = {
  daily:true,pinyin:true,words:true,contrast:true,review:true,listening:true,article:true,sentence:true,
  flow:false,rain:false,sprint:false,boss:false,survival:false,endless:false
};
export const defaults = {
  auto:true, modes, wrong:true, correct:false, speed:1, volume:80, repeats:1,
  source:"recording", shortcut:"F2", count:20, next:false, delay:1, live:true, tones:true,
  plain:false, sound:false, theme:"light", size:100, han:100, motion:true
};
export type Preferences = typeof defaults;

function choice<T>(value:unknown, values:T[], fallback:T) {
  return values.includes(value as T) ? value as T : fallback;
}
export function parsePreferences(raw:string|null):Preferences {
  let data;
  try { data=JSON.parse(raw || "{}"); } catch { data={}; }
  const p={...defaults,modes:{...modes}};
  for (const k of ["auto","wrong","correct","next","live","tones","motion"] as const)
    if(typeof data?.[k]==="boolean") p[k]=data[k];
  for(const k of Object.keys(modes) as VoiceMode[])
    if(typeof data?.modes?.[k]==="boolean") p.modes[k]=data.modes[k];
  p.theme=choice(data?.theme,["light","dark","system"],p.theme);
  p.source=choice(data?.source,["recording","system"],p.source);
  p.shortcut=choice(data?.shortcut,["F2","F3","F4","off"],p.shortcut);
  p.speed=choice(data?.speed,[0.5,0.75,1,1.25,1.5],p.speed);
  p.volume=Number.isInteger(data?.volume) && data.volume>=0 && data.volume<=100 ? data.volume : p.volume;
  p.repeats=choice(data?.repeats,[1,2,3],p.repeats);
  p.count=choice(data?.count,[5,10,20,30],p.count);
  p.delay=choice(data?.delay,[0.5,1,2,3],p.delay);
  p.size=choice(data?.size,[95,100,110],p.size);
  p.han=choice(data?.han,[80,100,125,150],p.han);
  return p;
}

export function preferences() {
  if(typeof localStorage==="undefined") return parsePreferences(null);
  const p=parsePreferences(localStorage.getItem(settingsKey));
  // Existing controls and 1.1 backups use these keys.
  p.plain=localStorage.getItem("pintype.plain")==="yes";
  p.sound=localStorage.getItem("pintype.arcade.sound")==="true";
  const ear=localStorage.getItem("pintype.earAuto");
  if(ear!==null) p.modes.listening=ear==="yes";
  return p;
}

const eventName="pintype-preferences";
export function updatePreferences(patch:Partial<Preferences>) {
  const current=preferences();
  const next={...current,...patch};
  const {plain,sound,...rest}=next;
  const writes:Record<string,string|null>={[settingsKey]:JSON.stringify(rest)};
  if(patch.plain!==undefined) writes["pintype.plain"]=plain?"yes":"no";
  if(patch.sound!==undefined) writes["pintype.arcade.sound"]=String(sound);
  if(patch.modes) writes["pintype.earAuto"]=next.modes.listening?"yes":"no";
  if(patch.count!==undefined) writes["pintype.earLimit"]=null;
  const previous=Object.entries(writes).map(([key])=>[key,localStorage.getItem(key)] as const);
  try {
    for(const [key,value] of Object.entries(writes))
      value===null ? localStorage.removeItem(key) : localStorage.setItem(key,value);
  } catch {
    for(const [key,value] of previous.reverse()) {
      try { value===null ? localStorage.removeItem(key) : localStorage.setItem(key,value); } catch { /* storage unavailable */ }
    }
    window.dispatchEvent(new Event("pintype-settings-error"));
    return false;
  }
  window.dispatchEvent(new Event(eventName));
  return true;
}
export function setMode(mode:VoiceMode, enabled:boolean) {
  return updatePreferences({modes:{...preferences().modes,[mode]:enabled}});
}
export function usePreferences() {
  const [value,setValue]=useState(preferences);
  useEffect(()=>{
    const refresh=()=>setValue(preferences());
    const sync=(event:StorageEvent)=>{
      if(!event.key || [settingsKey,"pintype.plain","pintype.earAuto","pintype.earLimit","pintype.arcade.sound"].includes(event.key)) refresh();
    };
    window.addEventListener(eventName,refresh);
    window.addEventListener("storage",sync);
    return ()=>{window.removeEventListener(eventName,refresh);window.removeEventListener("storage",sync);};
  },[]);
  return value;
}

// Follow changes to the default until the learner chooses a count on this page.
export function usePracticeLimit(defaultCount:number) {
  const [selection,setSelection]=useState<number>();
  return [selection ?? defaultCount,setSelection] as const;
}
