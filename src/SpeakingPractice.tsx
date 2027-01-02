import { useEffect, useRef, useState } from "react";
import { playPronunciation, stopPronunciation } from "./audio";
import { usePreferences } from "./preferences";
import { usePlaybackMessage } from "./usePromptVoice";
import type { TrainingItem } from "./types";

type Phase = "idle"|"asking"|"recording"|"stopping"|"example"|"mine";
export function SpeakingPractice({items,disabled,onRecordingChange,onRecordStart}:{
  items:TrainingItem[];disabled:boolean;onRecordingChange:(value:boolean)=>void;onRecordStart?:()=>void
}) {
  const [phase,setPhase]=useState<Phase>("idle");
  const [duration,setDuration]=useState(0);
  const [url,setUrl]=useState("");
  const [message,setMessage]=usePlaybackMessage(usePreferences().volume);
  const [slow,setSlow]=useState(false);
  const recorder=useRef<MediaRecorder|null>(null);
  const stream=useRef<MediaStream|null>(null);
  const tick=useRef<number|undefined>(undefined);
  const deadline=useRef<number|undefined>(undefined);
  const alive=useRef(true);
  const clip=useRef("");
  const player=useRef<HTMLAudioElement>(null);
  const lastPlayer=useRef<HTMLAudioElement|null>(null);
  const token=useRef(0);
  const busy=phase!=="idle";
  const playing=phase==="example" || phase==="mine";

  function change(next:Phase) {
    if(!alive.current) return;
    setPhase(next);
    onRecordingChange(next!=="idle");
  }
  function release(){
    clearInterval(tick.current);
    clearTimeout(deadline.current);
    stream.current?.getTracks().forEach(track=>track.stop());
    stream.current=null;
  }
  function discard(){
    lastPlayer.current?.pause();
    lastPlayer.current=null;
    if(clip.current) URL.revokeObjectURL(clip.current);
    clip.current="";
  }
  useEffect(()=>{
    alive.current=true;
    return ()=>{
      alive.current=false;
      token.current++;
      if(recorder.current?.state==="recording") recorder.current.stop();
      release();
      discard();
      stopPronunciation();
      onRecordingChange(false);
    };
  },[]);
  function stop(){
    if(recorder.current?.state==="recording"){
      change("stopping");
      recorder.current.stop();
    }
    release();
  }
  async function record(){
    change("asking");
    setMessage("");
    stopPronunciation();
    try {
      if(!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder==="undefined") throw Error("此设备不支持录音");
      const media=await navigator.mediaDevices.getUserMedia({audio:true});
      if(!alive.current){media.getTracks().forEach(t=>t.stop());return;}
      stream.current=media;
      const rec=new MediaRecorder(media);
      recorder.current=rec;
      const chunks:Blob[]=[];
      let failed=false;
      rec.ondataavailable=e=>{if(e.data.size) chunks.push(e.data);};
      rec.onerror=()=>{failed=true;stop();};
      rec.onstop=()=>{
        release();
        if(!alive.current) return;
        change("idle");
        const blob=new Blob(chunks,{type:rec.mimeType});
        if(failed || !blob.size){
          setMessage("未取得有效录音，请检查麦克风后再试。");
          return;
        }
        discard();
        clip.current=URL.createObjectURL(blob);
        setUrl(clip.current);
        setMessage("已录好。对照时先听示范，再听自己。");
      };
      rec.start();
      onRecordStart?.();
      setDuration(0);
      change("recording");
      const start=Date.now();
      tick.current=window.setInterval(()=>setDuration(Math.min(30,Math.floor((Date.now()-start)/1000))),250);
      deadline.current=window.setTimeout(stop,30000);
    }catch{
      release();
      if(alive.current){
        change("idle");
        setMessage("无法开始录音。请检查麦克风连接并在 系统隐私设置中允许访问。");
      }
    }
  }
  function cancel(){
    token.current++;
    stopPronunciation();
    player.current?.pause();
    change("idle");
    setMessage("");
  }
  async function hear(example:boolean,mine:boolean){
    const request=++token.current;
    const current=()=>alive.current && token.current===request;
    try{
      if(example){
        change("example");
        let source="";
        for(const item of items){
          setMessage("正在播放示范 · "+item.text);
          source=await playPronunciation(item,slow?0.75:1,{single:items.length>1});
          if(!current()) return;
        }
        if(!mine){change("idle");setMessage(source);return;}
      }
      const audio=player.current;
      if(!audio) throw Error("请重新录音。");
      change("mine");
      setMessage("正在回听我的录音");
      audio.currentTime=0;
      audio.playbackRate=slow?0.75:1;
      await audio.play();
    }catch(e){
      if(current()){change("idle");setMessage(e instanceof Error?e.message:"无法播放，请重试。");}
    }
  }
  return <section className="speaking-panel voice-panel">
    <div className="voice-head"><strong>跟读对照</strong>
      <label><input type="checkbox" disabled={busy || disabled} checked={slow} onChange={e=>setSlow(e.target.checked)}/> 慢速回放 0.75×</label>
    </div>
    <p>{items.length>1?"依次读「"+items.map(i=>i.text).join("、")+"」。":items[0].context || items[0].sentence?"跟着示范读出语境中的读音。":"听示范后，录下自己的读音。"}录音最多 30 秒，仅在本题保留，不上传、不评分。</p>
    <div className="button-row">
      {playing?<button className="secondary-button" onClick={cancel}>停止回放</button>:<>
        <button className="secondary-button" disabled={busy||disabled} onClick={()=>void hear(true,false)}>听示范</button>
        <button className={phase==="recording"?"primary-button":"secondary-button"}
          disabled={disabled || (busy && phase!=="recording")} onClick={()=>phase==="recording"?stop():void record()}>
          {phase==="asking"?"等待麦克风授权…":phase==="recording"?"停止录音 · "+duration+" / 30 秒":phase==="stopping"?"正在处理…":url?"重新录音":"开始跟读录音"}</button>
        {url && <>
          <button className="primary-button" disabled={busy||disabled} onClick={()=>void hear(true,true)}>示范 → 我的录音</button>
          <button className="text-link" disabled={busy||disabled} onClick={()=>void hear(false,true)}>只听自己</button>
          <button className="text-link" disabled={busy||disabled} onClick={()=>{discard();setUrl("");setMessage("");}}>清除录音</button>
        </>}
      </>}
    </div>
    {url && <audio ref={el=>{player.current=el;if(el)lastPlayer.current=el;}} src={url} onEnded={()=>{change("idle");setMessage("回放结束，可再次对照或重新录音。");}}
      onError={()=>{if(phase==="mine"){change("idle");setMessage("录音无法回放，请重新录制。");}}}/>}
    {message && <p role="status">{message}</p>}
  </section>;
}
