import {useEffect, useRef, useState, type ReactNode} from "react";
import {defaults, modeNames, updatePreferences, usePreferences, type VoiceMode} from "./preferences";
import {playPronunciation,stopPronunciation} from "./audio";
import {usePlaybackMessage} from "./usePromptVoice";

function Row({title,note,children}:{title:string;note?:string;children:ReactNode}) {
  return <div className="pref-row"><div><strong>{title}</strong>{note && <small>{note}</small>}</div>{children}</div>;
}
function Switch({title,on,change}:{title:string;on:boolean;change:(value:boolean)=>void}) {
  return <button type="button" className="pref-switch" role="switch" aria-label={title} aria-checked={on} onClick={()=>change(!on)}><span/></button>;
}
export function Settings({compact=false}:{compact?:boolean}) {
  const p=usePreferences();
  const [tab,setTab]=useState(0);
  const [confirm,setConfirm]=useState(false);
  const [message,setMessage]=usePlaybackMessage(p.volume);
  const [testing,setTesting]=useState(false);
  const ticket=useRef(0);
  function cancelPreview(){
    // Invalidate the pending result before cancellation can settle its promise.
    ticket.current++;
    setTesting(false);
    stopPronunciation();
  }
  useEffect(()=>{
    const fail=()=>{cancelPreview();setMessage("保存失败，请检查本机存储空间。");};
    window.addEventListener("pintype-settings-error",fail);
    return ()=>{window.removeEventListener("pintype-settings-error",fail);ticket.current++;stopPronunciation();};
  },[]);
  async function preview(){
    if(testing){cancelPreview();return;}
    const id=++ticket.current;
    setTesting(true);setMessage("");
    try {
      const result=await playPronunciation({id:"preview",text:"罕见",pinyin:"han3 jian4"});
      if(ticket.current===id)setMessage(result);
    } catch(e){if(ticket.current===id)setMessage(e instanceof Error?e.message:String(e));}
    finally{if(ticket.current===id)setTesting(false);}
  }
  function toggle(key:"auto"|"wrong"|"correct"|"next"|"live"|"tones"|"plain"|"motion"|"sound",title:string,note?:string){
    return <Row title={title} note={note}><Switch title={title} on={p[key]} change={value=>updatePreferences({[key]:value})}/></Row>;
  }
  function options(key:"speed"|"repeats"|"source"|"shortcut"|"count"|"delay"|"theme"|"size"|"han",title:string,values:(number|string)[],labels:string[],note?:string){
    return <Row title={title} note={note}><select aria-label={title} value={p[key]} onChange={e=>updatePreferences({[key]:typeof p[key]==="number"?Number(e.target.value):e.target.value})}>
      {values.map((v,i)=><option value={v} key={v}>{labels[i]}</option>)}
    </select></Row>;
  }
  return <div className="preferences">
    <div className="pref-intro"><div><h2>{compact?"练习设置":"个性化设置"}</h2>
      <p>更改自动保存在本机，随学习备份一起恢复。</p></div>
      <button className="text-link" onClick={()=>setConfirm(true)}>恢复默认设置</button>
    </div>
    {confirm && <div role="alert" className="pref-reset">恢复下方所有选项的默认值？学习记录和录音会保留。
      <button className="text-link" onClick={()=>setConfirm(false)}>取消</button>
      <button className="secondary-button" onClick={()=>{cancelPreview();if(updatePreferences(defaults)){setConfirm(false);setMessage("已恢复默认设置");}}}>确认恢复</button></div>}
    <div className="pref-tabs" role="group" aria-label="设置分类">
      {["发音","自动播放","练习","外观与音效"].map((label,i)=><button key={i} aria-pressed={i===tab} onClick={()=>{cancelPreview();setTab(i);setMessage("");}}>{label}</button>)}
    </div>
    {message && <p role="status" className="pref-message">{message}</p>}
    <section className="panel pref-panel">
      {tab===0 && <>
        <div className="pref-sample"><div><small>发音试听</small><strong>罕见 <span>hǎn jiàn</span></strong></div>
          <button className="primary-button" onClick={()=>void preview()}>{testing?"停止试听":"试听发音"}</button></div>
        {options("source","发音来源",["recording","system"],["优先本地录音","仅本机合成语音"],"「只用本地录音」和录音试听始终播放原文件。")}
        <Row title="发音音量" note="仅调节示范发音，不改变系统音量。"><label className="pref-volume"><input type="range" min="0" max="100" aria-label="发音音量" value={p.volume} onChange={e=>updatePreferences({volume:Number(e.target.value)})}/><output>{p.volume}%</output></label></Row>
        {options("speed","发音语速",[0.5,0.75,1,1.25,1.5],["0.5×","0.75×","1.0×","1.25×","1.5×"])}
        {options("repeats","每次朗读遍数",[1,2,3],["1 遍","2 遍","3 遍"])}
        {options("shortcut","重播快捷键",["F2","F3","F4","off"],["F2","F3","F4","关闭"],"在练习中按键从头朗读，部分键盘需同时按 Fn。")}
      </>}
      {tab===1 && <>
        {toggle("auto","自动发音","关闭后仍可点击听发音。测评听力题按试卷要求播放，文字题不提示。")}
        <div className="pref-modes">{(Object.keys(modeNames) as VoiceMode[]).map(mode=><Row key={mode} title={modeNames[mode]}><Switch title={modeNames[mode]} on={p.modes[mode]} change={v=>updatePreferences({modes:{...p.modes,[mode]:v}})}/></Row>)}</div>
        {toggle("wrong","答错后自动纠音","非测评练习显示答案时朗读标准示范。")}
        {toggle("correct","答对后再次朗读")}
      </>}
      {tab===2 && <>
        {options("count","默认练习题数",[5,10,20,30],["5 题","10 题","20 题","30 题"],"适用于新开的拼音、词语、词库和听音练习，不改变每日目标。")}
        {toggle("next","答对后自动切题","等待示范播放结束。开始跟读录音后，本题需手动切换。测评时不自动切题。")}
        {p.next && options("delay","切题等待时间",[0.5,1,2,3],["0.5 秒","1 秒","2 秒","3 秒"])}
        {toggle("live","实时输入提示","显示拼写进度和可能的错误位置。")}
        {toggle("tones","声调提示","显示补写声调数字的提醒。")}
        {toggle("plain","无声调全拼","下次开始支持此模式的练习时生效，不影响声调专项和测评。")}
      </>}
      {tab===3 && <>
        {options("theme","外观模式",["light","dark","system"],["浅色","深色","跟随系统"])}
        {options("size","界面字号",[95,100,110],["小","标准","大"])}
        {options("han","练习汉字大小",[80,100,125,150],["小","标准","大","特大"])}
        <div className="pref-glyph">拼音练习</div>
        {toggle("motion","界面动画","关闭装饰动画，游戏计时和目标移动保持正常。")}
        {toggle("sound","游戏音效","与游戏内的音效开关同步。")}
      </>}
    </section>
  </div>;
}

export function PracticeSettings({close}:{close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const dialog=ref.current!;dialog.showModal();return ()=>dialog.close();},[]);
  return <dialog className="pref-dialog" aria-label="练习设置" ref={ref} onCancel={close}>
    <button className="pref-close" aria-label="关闭练习设置" onClick={close}>×</button>
    <Settings compact/>
  </dialog>;
}
