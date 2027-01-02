import {settingsKey} from "./preferences";
import {invoke,isTauri} from "@tauri-apps/api/core";
import {useContext,useEffect,useState,type RefObject} from "react";
import {Collection} from "./Favorites";
import {draftKeys,isDraftBackupKey} from "./articleDraft";
import {flushGames,gameQueueKeys,damagedGameKeys,isDamagedGameKey} from "./arcadeStorage";
import {flushFlow,flowQueueKeys,FLOW_CONFLICTS} from "./flowStorage";

type Summary={name:string;created:string;bytes:number;attempts:number;words:number;articles:number;favorites:number;recordings:number;hash:string};
type Settings=Record<string,string>;
type Listing={folder:string;files:[string,number][]};
const keys=["plain","dailyTarget","planAudio","paint","ear","earLimit","earAuto","earOnly",
  "arcade.difficulty","arcade.sound","arcade.boss.chapter","arcade.rain.chapter","arcade.sprint.chapter"].map(k=>"pintype."+k);
keys.push(FLOW_CONFLICTS,settingsKey);
const queues=()=>[...flowQueueKeys(),...gameQueueKeys()];
function preferences(recovery=false){
  const all:Settings={};
  for(const key of [...keys,...draftKeys(true),...damagedGameKeys(),...(recovery?queues():[])]){const value=localStorage.getItem(key);if(value!==null)all[key]=value;}
  return all;
}
function restorePreferences(next:Settings){
  for(const key of [...keys,...draftKeys(true),...damagedGameKeys()])localStorage.removeItem(key);
  for(const key of Object.keys(next)) {
    if((keys.includes(key)||isDraftBackupKey(key)||isDamagedGameKey(key)) && typeof next[key]==="string") localStorage.setItem(key,next[key]);
  }
}
function size(n:number){return n>=1048576?(n/1048576).toFixed(1)+" MB":Math.ceil(n/1024)+" KB";}
function label(name:string){
  return name.includes("before-restore")?"恢复前自动备份":name.includes("-import")?"外部导入":"手动备份";
}
export function BackupPage({lock,emergency=false}:{lock:RefObject<boolean>;emergency?:boolean}){
  const [recovery,setRecovery]=useState(emergency);
  const snapshot=useContext(Collection)?.snapshot;
  const [list,setList]=useState<Listing>({folder:"",files:[]});
  const [preview,setPreview]=useState<Summary>();
  const [confirm,setConfirm]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState(()=>sessionStorage.getItem("pintype.restored")??"");
  const reload=async()=>setList(await invoke<Listing>("list_backups"));
  useEffect(()=>{
    sessionStorage.removeItem("pintype.restored");
    if(isTauri())void reload().catch(e=>setError(String(e)));
  },[]);
  async function work(task:()=>Promise<void>){
    if(lock.current)return;
    setError("");setMessage("");lock.current=true;setBusy(true);
    try{await task();}catch(e){setError(String(e));}
    finally{lock.current=false;setBusy(false);}
  }
  async function create(){
    await flushGames();await flushFlow();
    const result=await invoke<Summary>("create_backup",{settings:preferences()});
    setMessage("已在本机创建 "+result.name+"。可选择「另存为」复制到其他位置。");
    await reload();
  }
  async function inspect(name?:string){
    setConfirm(false);
    const result=name?await invoke<Summary>("preview_backup",{name}):await invoke<Summary|null>("import_backup");
    if(result){setPreview(result);window.scrollTo(0,0);await reload();}
  }
  async function restore(){
    if(!preview||!confirm)return;
    if(!recovery) {await flushGames();await flushFlow();}
    const originals=preferences(recovery);
    const result=await invoke<{settings:Settings;safety:string}>("restore_backup",
      {name:preview.name,hash:preview.hash,settings:originals,recovery});
    if(recovery) {
      // Only remove the exact queues archived by this restore.
      for(const key of queues()) if(localStorage.getItem(key)===originals[key]) localStorage.removeItem(key);
    }
    let message="恢复完成。原有数据已另存为 "+result.safety;
    try{restorePreferences(result.settings);}
    catch{message="学习记录已恢复，但设置或草稿写入失败。恢复前备份为 "+result.safety;}
    try{sessionStorage.setItem("pintype.restored",message);}catch{window.alert(message);}
    window.location.reload();
  }
  const disabled=busy||!isTauri();
  return <div className="content-page vault">
    <div className="page-intro"><div><span className="section-kicker">我的内容</span><h1>备份与恢复</h1>
      <p>备份保存在本机。建议将副本另存到其他磁盘，换电脑时可直接导入。</p></div></div>
    {!isTauri()&&<p className="inline-error">请在 桌面版中管理备份。</p>}
    {message&&<p role="status" className="vault-success">{message}</p>}
    {error&&<p role="alert" className="inline-error">{error}</p>}
    {preview?<section className="panel backup-preview">
      <h3>确认恢复范围</h3><p>{preview.name} · {new Date(preview.created).toLocaleString("zh-CN")} · {size(preview.bytes)}</p>
      <div className="backup-grid">{[["答题记录",preview.attempts],["生词",preview.words],["文章",preview.articles],
        ["收藏",preview.favorites],["示范录音",preview.recordings]].map(([title,n])=><div key={title}>{title}<strong>{n}</strong></div>)}</div>
      <p>恢复会替换当前学习记录、游戏存档、词库、个人录音、设置和文章草稿。请先关闭其他拼练窗口。保全当前数据失败时会停止恢复。</p>
      {!emergency && <label><input type="checkbox" checked={recovery} disabled={busy}
        onChange={e=>{setRecovery(e.target.checked);setConfirm(false);}}/> 应急恢复（当前数据无法备份或待保存记录反复失败时使用）</label>}
      {recovery ? <p role="alert" className="inline-error">将原始数据库、录音、设置和待写记录保存在备份目录下的 recovery 文件夹中，供手动找回。恢复后不自动重放旧记录。</p> :
        <p>操作前会自动生成一份可恢复的本机备份。</p>}
      <label><input type="checkbox" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/> 我已核对文件，确认替换本机数据</label>
      <div className="button-row"><button className="primary-button" disabled={disabled||!confirm} onClick={()=>void work(restore)}>确认恢复并重载</button>
        <button className="secondary-button" disabled={busy} onClick={()=>{setPreview(undefined);setConfirm(false);}}>取消恢复</button></div>
    </section>:<section className="panel backup-intro">
      {emergency || !snapshot ? <p role="alert">当前学习记录无法读取。请选择本机备份或导入有效的备份文件，预览确认后再恢复。</p> : <>
      <div className="vault-bar"><h3>本机数据</h3><span>完全离线</span></div>
      <div className="backup-grid">{[["累计首答",snapshot.total_count],["生词",snapshot.words.length],["我的文章",snapshot.articles.length],
        ["收藏",snapshot.favorites.length+snapshot.favorite_articles.length]].map(([title,n])=><div key={title}>{title}<strong>{n}</strong></div>)}</div>
      <p>包含练习与错音、成长记录、游戏和文章进度、街机异常记录、连打冲突记录、词库、收藏、设置、文章草稿及个人示范录音。临时跟读录音不保留。</p></> }
      <div className="button-row">{!emergency && <button className="primary-button" disabled={disabled} onClick={()=>void work(create)}>创建本机备份</button>}
        <button className="secondary-button" disabled={disabled} onClick={()=>void work(()=>inspect())}>导入备份文件</button></div>
    </section>}
    {busy&&<p role="status">正在处理，请勿关闭窗口…</p>}
    <section className="panel vault-list">
      <div className="vault-bar"><h3>本机备份 · {list.files.length}</h3><button className="text-link" disabled={disabled} onClick={()=>void work(reload)}>刷新列表</button></div>
      <p className="backup-path">{list.folder}</p>
      {!list.files.length&&<div className="vault-empty"><h3>还没有本机备份</h3><p>创建后可随时预览、另存或恢复。</p></div>}
      {list.files.map(([name,bytes])=><div className="backup-row" key={name}>
        <div><strong>{label(name)}</strong><small>{name}</small></div><span>{size(bytes)}</span>
        <button className="text-link" disabled={disabled||!!preview} onClick={()=>void work(async()=>{
          const path=await invoke<string|null>("export_file",{name,csv:null,conflicts:null});
          if(path)setMessage("已另存到 "+path);
        })}>另存为</button>
        <button className="secondary-button" disabled={disabled||!!preview} onClick={()=>void work(()=>inspect(name))}>预览恢复</button>
      </div>)}
    </section>
    <p>备份文件为 .pintype 格式，压缩但未加密，请妥善保管。导入只会添加本地副本，确认恢复后才替换数据。</p>
  </div>;
}
