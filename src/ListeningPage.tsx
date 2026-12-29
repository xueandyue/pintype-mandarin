import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { PageIntro } from "./Pages";
import { audioKey, playPronunciation, stopPronunciation } from "./audio";
import { earDeck, stages, weeklyListening } from "./listening";
import { plainLetters, spelling } from "./pinyin";
import type { Attempt, TrainingItem } from "./types";
import "./voice.css";

type Inventory = Record<string,{personal:boolean;extension:string}>;
type Props = {
  attempts:Attempt[];
  onStart:(items:TrainingItem[],limit:number,title:string)=>void;
  onTrain:(index:number)=>void;
};
function resource(inventory:Inventory,item:TrainingItem) {
  const key=audioKey(item);
  const id=inventory[key]?key:item.audioId;
  return id && inventory[id]?{id,...inventory[id]}:undefined;
}
async function scan():Promise<Inventory> {
  return isTauri()?invoke<Inventory>("list_pronunciations"):{};
}
async function readRecording(file:File) {
  const extension=file.name.split(".").pop()?.toLowerCase();
  if(!extension || !["wav","mp3","ogg"].includes(extension) || !file.size || file.size>5*1024*1024)
    throw Error("请选择不超过 5 MB 的 WAV、MP3 或 OGG 录音。");
  const data=await file.arrayBuffer();
  const ctx=new AudioContext();
  try {
    const decoded=await ctx.decodeAudioData(data.slice(0));
    if(!decoded.duration || decoded.duration>60) throw Error();
  }catch{
    throw Error("音频无法解码或超过 60 秒，原录音保留。");
  }finally{await ctx.close();}
  const bytes=new Uint8Array(data);
  let binary="";
  for(let i=0;i<bytes.length;i+=32768) binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
  return {extension,bytesBase64:btoa(binary)};
}

export function ListeningPage({attempts,onStart,onTrain}:Props) {
  const [level,setLevel]=useState(()=>{
    const last=localStorage.getItem("pintype.ear");
    const index=stages.findIndex(s=>s.title===last);
    return index<0?1:index;
  });
  const [inventory,setInventory]=useState<Inventory>({});
  const [limit,setLimit]=useState(()=>{
    const value=Number(localStorage.getItem("pintype.earLimit"));
    return [5,10,20].includes(value)?value:10;
  });
  const [only,setOnly]=useState(()=>localStorage.getItem("pintype.earOnly")==="yes");
  const [auto,setAuto]=useState(()=>localStorage.getItem("pintype.earAuto")==="yes");
  const [manage,setManage]=useState(false);
  const [busy,setBusy]=useState(true);
  const [message,setMessage]=useState("");
  const [playing,setPlaying]=useState("");
  const previewSeq=useRef(0);
  const [filter,setFilter]=useState("全部");
  const [query,setQuery]=useState("");
  const [page,setPage]=useState(0);
  const [pending,setPending]=useState<{item:TrainingItem;file?:File}>();
  const stage=stages[level];
  const stats=weeklyListening(attempts);
  const recorded=stage.items.filter(item=>resource(inventory,item));
  const pool=only?recorded:stage.items;
  const locked=busy || !!pending;
  useEffect(()=>{
    let alive=true;
    scan().then(list=>{if(alive)setInventory(list);}).catch(()=>{if(alive)setMessage("无法读取录音，请打开录音管理重新扫描。");})
      .finally(()=>{if(alive)setBusy(false);});
    return ()=>{alive=false;stopPronunciation();};
  },[]);

  function reset(){
    previewSeq.current++;stopPronunciation();setPlaying("");setMessage("");setPage(0);setQuery("");setFilter("全部");
  }
  async function preview(item:TrainingItem){
    if(playing){previewSeq.current++;stopPronunciation();setPlaying("");setMessage("");return;}
    const seq=++previewSeq.current;
    setPlaying(item.id);setMessage("正在试听「"+item.text+"」");
    try{const source=await playPronunciation({...item,onlyRecorded:!!resource(inventory,item)});if(seq===previewSeq.current)setMessage(item.text+" · "+source);}
    catch(e){if(seq===previewSeq.current&&!String(e).includes("取消")) setMessage(e instanceof Error?e.message:String(e));}
    finally{if(seq===previewSeq.current)setPlaying("");}
  }
  async function update(change?:{item:TrainingItem;file?:File}){
    setBusy(true);setMessage("");
    try{
      if(change){
        const {item,file}=change;
        if(!isTauri()) throw Error("请在桌面版管理本地录音。");
        if(file){
          const audio=await readRecording(file);
          await invoke("save_pronunciation",{termId:audioKey(item),...audio});
        }else{
          const entry=resource(inventory,item);
          if(!entry?.personal) throw Error("此词条没有可移除的个人录音。");
          await invoke("remove_pronunciation",{termId:entry.id});
        }
      }
      setInventory(await scan());
      setMessage(change?(change.file?"已保存「"+change.item.text+"」，请试听核对。":"已移除「"+change.item.text+"」的个人录音。"):"已重新扫描本机录音。");
    }catch(e){setMessage(e instanceof Error?e.message:String(e));}
    finally{setBusy(false);setPending(undefined);}
  }
  const search=plainLetters(query.trim()).replace(/[\s'’]/g,"");
  const shown=stage.items.filter(item=>{
    const entry=resource(inventory,item);
    if(filter==="已有录音" && !entry || filter==="待添加" && entry) return false;
    return !search || item.text.includes(query.trim()) || item.pinyin.replaceAll(" ","").includes(search) ||
      spelling(item.pinyin).replaceAll(" ","").includes(search);
  });
  const last=Math.max(0,Math.ceil(shown.length/8)-1);
  const current=Math.min(page,last);
  const inactive=locked || !!playing;
  function confirmChange(item:TrainingItem,file?:File) {
    setMessage("");setPending({item,file});
    requestAnimationFrame(()=>document.querySelector(".ear-confirm")?.scrollIntoView({block:"center"}));
  }
  return <div className="content-page ear-page">
    <PageIntro eyebrow="普通话训练" title="听音与跟读"
      description="先听再答，提交后跟读。按自己的节奏，从近音辨别练到整句听写。"
      action={<button className="secondary-button" disabled={inactive} onClick={()=>{reset();setManage(!manage);}}>{manage?"返回听力训练":"录音管理"}</button>}/>
    <div className="ear-levels" role="group" aria-label="听力级别">
      {stages.map((s,i)=>{
        const row=stats[i];
        return <button key={s.title} disabled={inactive} aria-pressed={level===i} onClick={()=>{
          reset();setLevel(i);localStorage.setItem("pintype.ear",s.title);
        }}>
          <span className="ear-level-title"><b>0{i+1}</b><strong>{s.title}</strong><i>{s.items.length} 题</i></span>
          <span className="ear-hint">{s.hint}</span>
          <span className="ear-stat">{row.count?"近 7 天首答　"+row.right+" / "+row.count+"　"+Math.round(row.right*100/row.count)+"%":"近 7 天还没有首答记录"}</span>
        </button>;
      })}
    </div>
    {!manage?<><section className="panel ear-box">
      <div className="section-head"><h3>{stage.title}</h3><span className="soft-label">录音覆盖 {recorded.length} / {stage.items.length}</span></div>
      <div className="ear-setup">
        <div className="segmented" role="group" aria-label="每组题数">{[5,10,20].map(n=><button key={n} className={limit===n?"selected":""} aria-pressed={limit===n} onClick={()=>{setLimit(n);localStorage.setItem('pintype.earLimit',String(n));}}>{n} 题</button>)}</div>
        <label><input type="checkbox" checked={only} onChange={e=>{setOnly(e.target.checked);localStorage.setItem("pintype.earOnly",e.target.checked?"yes":"no");}}/> 只用本地录音</label>
        <label><input type="checkbox" checked={auto} onChange={e=>{setAuto(e.target.checked);localStorage.setItem("pintype.earAuto",e.target.checked?"yes":"no");}}/> 自动播放</label>
        <button className="primary-button" disabled={inactive||!pool.length} onClick={()=>onStart(earDeck(pool,only),limit,stage.title)}>开始听音 · {Math.min(limit,pool.length)} 题 →</button>
      </div>
      <p>{busy?"正在扫描本机录音…":!pool.length?"这一级还没有录音，可到录音管理添加，或取消勾选使用本机中文语音。":only?"仅使用已有录音，实际题数以可用资源为准。":"优先播放本地示范录音，缺少时使用本机中文语音。听不到声音时不会计错。"}</p>
      {message && <p role="status">{message}</p>}
    </section>
    <section className="panel ear-box ear-course"><div><h3>发音教学 · 从易混音开始</h3>
      <p>看舌位和声调示意，慢读一组，再对照自己的录音。</p></div>
      <button className="secondary-button" onClick={()=>onTrain(0)}>进入教学 →</button>
    </section></>:<section className="panel ear-box">
      <div className="section-head"><h3>{stage.title} · 本地录音 {recorded.length} / {stage.items.length}</h3>
        <button className="text-link" disabled={inactive} onClick={()=>void update()}>重新扫描</button></div>
      <p>支持 WAV、MP3、OGG，每条最多 5 MB、60 秒。请试听确认读音，个人录音优先于同名内置录音。</p>
      <div className="ear-tools">
        <input className="search-input" aria-label="搜索录音" placeholder="搜索汉字或拼音" disabled={inactive} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/>
        <div className="segmented">{["全部","已有录音","待添加"].map(f=><button disabled={inactive} key={f} className={filter===f?"selected":""} onClick={()=>{setFilter(f);setPage(0);}}>{f}</button>)}</div>
      </div>
      {message && <p role="status" className="ear-notice">{message}</p>}
      {pending && <div className="ear-confirm" role="alert">
        <span>{pending.file?"将用「"+pending.file.name+"」替换「"+pending.item.text+"」的示范录音。":"将移除「"+pending.item.text+"」的个人示范录音，无法撤销。"}</span>
        <button className="text-link" disabled={busy} onClick={()=>setPending(undefined)}>取消</button>
        <button className="secondary-button" disabled={busy} onClick={()=>void update(pending)}>{pending.file?"确认替换":"确认移除"}</button>
      </div>}
      {shown.slice(current*8,current*8+8).map(item=>{
        const source=resource(inventory,item);
        return <div className="ear-row" key={item.id}>
          <div title={audioKey(item)}><strong>{item.text}</strong><small>{item.pinyin}</small></div>
          <span>{source?(source.personal?"个人":"内置")+" · "+source.extension.toUpperCase():"待添加"}</span>
          <button className="text-link" disabled={locked||!!playing&&playing!==item.id} onClick={()=>void preview(item)}>{playing===item.id?"停止":source?"试听":"听合成"}</button>
          <label className="ear-file">{source?"替换":"导入"}<input type="file" accept=".mp3,.wav,.ogg" disabled={inactive}
            aria-label={"导入或替换"+item.text} onChange={e=>{
              const file=e.target.files?.[0];e.target.value="";
              if(!file) return;
              if(source) confirmChange(item,file);
              else void update({item,file});
            }}/></label>
          {source?.personal && <button className="text-link ear-remove" disabled={inactive} onClick={()=>confirmChange(item)}>移除</button>}
        </div>;
      })}
      {!shown.length && <p>没有符合条件的录音条目，请切换级别或筛选条件。</p>}
      {last>0 && <div className="pagination"><button className="secondary-button" disabled={inactive||!current} onClick={()=>setPage(current-1)}>上一页</button>
        <span>第 {current+1} / {last+1} 页</span><button className="secondary-button" disabled={inactive||current===last} onClick={()=>setPage(current+1)}>下一页</button></div>}
    </section>}
  </div>;
}
