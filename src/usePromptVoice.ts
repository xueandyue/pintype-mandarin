import { useEffect, useMemo, useState } from "react";
import { mutedMessage, playPronunciation, stopAutomaticPronunciation, stopPronunciation } from "./audio";
import { usePreferences, type VoiceMode } from "./preferences";
import type { TrainingItem } from "./types";

// These panels also show recording, playback and storage failures. Only mute expires.
export function usePlaybackMessage(volume:number, muteNotice=mutedMessage) {
  const [message,setMessage]=useState("");
  useEffect(()=>{
    if(volume>0 && message===muteNotice) setMessage("");
  },[volume,message,muteNotice]);
  return [message,setMessage] as const;
}

// Timed modes publish frequent updates. Only a change of target should start a new cue.
export function usePromptVoice(mode:VoiceMode, item?:Pick<TrainingItem,"text"|"pinyin"|"context"|"audioId">, token?:number|string, onReplay?:()=>void) {
  const p=usePreferences();
  const [notice,setNotice]=usePlaybackMessage(p.volume);
  const enabled=p.auto && p.modes[mode];
  const text=item?.text, pinyin=item?.pinyin, context=item?.context?.trim() || undefined, audioId=item?.audioId;
  // Recording lookup needs the original word and reading. Synthesis uses its context.
  const cue=useMemo(()=>text ? {id:String(token??mode),text,pinyin:pinyin??"",context,audioId} : undefined,
    [mode,token,text,pinyin,context,audioId]);
  useEffect(()=>{
    setNotice("");
    if(!cue) return;
    return stopPronunciation;
  },[cue]);

  useEffect(()=>{
    if(!cue) return;
    if(!enabled) {
      stopAutomaticPronunciation();
      return;
    }
    const timer=window.setTimeout(()=>void playPronunciation(cue,1,{automatic:true}).catch(()=>{}),0);
    return ()=>window.clearTimeout(timer);
  },[cue,enabled]);

  useEffect(()=>{
    if(!cue || p.shortcut==="off") return;
    const replay=(event:KeyboardEvent)=>{
      if(event.key!==p.shortcut || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.isComposing)return;
      event.preventDefault();
      if(event.repeat) return;
      if(onReplay) onReplay();
      else if(!p.volume) setNotice(mutedMessage);
      else void playPronunciation(cue).catch(()=>{});
    };
    window.addEventListener("keydown",replay);
    return ()=>window.removeEventListener("keydown",replay);
  },[cue,p.shortcut,p.volume,onReplay]);
  return notice;
}
