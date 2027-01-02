import {usePracticeLimit,usePreferences} from "./preferences";
import {useContext,useMemo,useState} from "react";
import {invoke,isTauri} from "@tauri-apps/api/core";
import {Collection,Star} from "./Favorites";
import {csvWords,favorite,matches,parseWords,readText,suggest,wordKey,wordError,MAX_WORD_PINYIN} from "./library";
import {canonicalPinyin,needsToneReview} from "./pinyin";
import type {TrainingItem} from "./types";
import type {WordInput} from "./storage";

type View="生词"|"收藏"|"添加"|"导入";
const blank={word:"",pinyin:"",note:""};
export function LibraryPage({onStart}:{onStart:(items:TrainingItem[],limit:number,starred:boolean)=>void}){
  const {snapshot:{words,favorites},update,busy,notify}=useContext(Collection);
  const [view,setView]=useState<View>("生词");
  const [form,setForm]=useState<WordInput>(blank);
  const [editing,setEditing]=useState(false);
  const [query,setQuery]=useState("");
  const [page,setPage]=useState(0);
  const [reviewNeutral,setReviewNeutral]=useState(false);
  const neutralCount=useMemo(()=>words.filter(w=>needsToneReview(w.word,w.pinyin)).length,[words]);
  const [order,setOrder]=useState("最新加入");
  const [chosen,setChosen]=useState<string[]>([]);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState("");
  const [text,setText]=useState("");
  const [replace,setReplace]=useState(false);
  const [preview,setPreview]=useState("");
  const [onlyErrors,setOnlyErrors]=useState(false);
  const [limit,setLimit]=usePracticeLimit(usePreferences().count);
  const [reading,setReading]=useState(false);
  const starred=view==="收藏";
  const items=useMemo(()=>{
    const list:TrainingItem[]=starred?
      favorites.map((w,i)=>({...w,context:w.context||undefined,id:"fav-"+i})):
      words.map(w=>({text:w.word,pinyin:w.pinyin,note:w.note,id:"custom-"+w.id}));
    const filtered=list.filter(w=>(!reviewNeutral||needsToneReview(w.text,w.pinyin))&&matches(w.text,w.pinyin,w.note||w.context||"",query));
    if(order==="按拼音")filtered.sort((a,b)=>a.pinyin.localeCompare(b.pinyin));
    if(order==="按字数")filtered.sort((a,b)=>a.text.length-b.text.length);
    return filtered;
  },[words,favorites,starred,query,order,reviewNeutral]);
  const last=Math.max(0,Math.ceil(items.length/12)-1);
  const current=Math.min(last,page);
  const visible=items.slice(current*12,current*12+12);
  const selected=items.filter(w=>chosen.includes(wordKey(w)));
  const target=selected.length?selected:items;
  const lines=useMemo(()=>parseWords(preview,words),[preview,words]);
  const good=lines.filter(l=>!l.error&&(replace||!l.existing));
  const errors=lines.filter(l=>l.error);
  const clashes=lines.filter(l=>!l.error&&l.existing);
  const invalid=wordError(form.word.trim(),form.pinyin.trim(),form.note.trim());
  const existing=words.find(w=>w.word===form.word.trim());
  const locked=busy||reading;
  function reset(){
    setPage(0);setQuery("");setChosen([]);setPending(false);setError("");setOnlyErrors(false);
  }
  function open(v:View){
    reset();setReviewNeutral(false);setView(v);setEditing(false);setForm(blank);
    if(v!=="导入"){setReplace(false);setPreview("");}
  }
  async function save(){
    if(invalid){setError(invalid);return;}
    try{
      await update({action:"Words",items:[{word:form.word.trim(),note:form.note.trim(),pinyin:canonicalPinyin(form.pinyin)}],replace:true});
      open("生词");notify("已保存「"+form.word.trim()+"」");
    }catch(e){setError(String(e));}
  }
  async function commit(){
    try{
      const count=await update({action:"Words",items:good.map(l=>l.item),replace});
      setText("");open("生词");notify("已导入 "+count+" 个词条，跳过 "+(lines.length-count)+" 行");
    }catch(e){setError(String(e));}
  }
  async function remove(){
    try{
      if(starred)await update({action:"Star",items:selected.map(favorite),value:false});
      else await update({action:"Delete",ids:selected.map(w=>Number(w.id.slice(7)))});
      notify(starred?"已移出收藏":"已删除选中的生词，原有收藏和学习记录保留");
      setChosen([]);setPending(false);
    }catch(e){setError(String(e));}
  }
  async function exportList(){
    const csv=csvWords(target.map(w=>({word:w.text,pinyin:w.pinyin,note:w.note??w.context??""})));
    try{
      if(isTauri()){
        const path=await invoke<string|null>("export_file",{name:null,csv,conflicts:null});
        if(path)notify("已导出到 "+path);
      }else{
        const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));
        a.download="PinType.csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
      }
    }catch(e){setError(String(e));}
  }
  return <div className="content-page vault">
    <div className="page-intro"><div><span className="section-kicker">我的内容</span><h1>我的词库</h1>
      <p>管理自定义生词和收藏读音。选择一组词，随时开始练习。</p></div></div>
    <div className="vault-tabs">{(["生词","收藏","添加","导入"] as View[]).map((v,i)=>
      <button key={v} disabled={locked} aria-pressed={view===v} onClick={()=>{if(v!==view)open(v);}}>
        {["自定义生词 · "+words.length,"我的收藏 · "+favorites.length,"添加生词","批量导入"][i]}</button>)}</div>
    {error&&<p role="alert" className="inline-error">{error}</p>}
    {view==="添加"?<section className="panel vault-form">
      <h3>{editing?"编辑生词":"添加生词"}</h3>
      <label>汉字或词语<input disabled={editing||busy} value={form.word} maxLength={80} placeholder="例如：人工智能（最多 40 个汉字）"
        onChange={e=>{setError("");setForm({...form,word:e.target.value});}}/></label>
      <div className="vault-bar"><label htmlFor="word-reading">标准拼音</label>
        <button className="text-link" disabled={busy||!form.word.trim()} onClick={()=>setForm({...form,pinyin:suggest(form.word.trim(),[])})}>自动生成拼音</button></div>
      <input id="word-reading" value={form.pinyin} maxLength={MAX_WORD_PINYIN} disabled={busy} onChange={e=>{setForm({...form,pinyin:e.target.value});setError("");}} placeholder="ren2 gong1 zhi4 neng2"/>
      <p>音节间加空格，数字拼音的轻声写 0 或 5。自动生成后，请核对多音字和声调。</p>
      <label>备注（可选）<input disabled={busy} value={form.note} maxLength={200} onChange={e=>setForm({...form,note:e.target.value})} placeholder="记忆提示或分组标签"/></label>
      {existing&&<p>当前读音为 {existing.pinyin}，保存会更新同名词条。已收藏的读音保持不变。</p>}
      <div className="button-row"><button className="primary-button" disabled={busy||!form.word.trim()||!form.pinyin.trim()} onClick={()=>void save()}>{existing?"更新词条":"保存词条"}</button>
        <button className="secondary-button" onClick={()=>open("生词")} disabled={busy}>取消</button></div>
    </section>:view==="导入"?<section className="panel vault-form">
      <div className="vault-bar"><h3>批量导入生词</h3><label className="file-picker">选择文件<input type="file" accept=".csv,.tsv,.txt" disabled={locked}
        onChange={async e=>{const file=e.target.files?.[0];e.target.value="";if(!file)return;
          setReading(true);setError("");setPreview("");try{setText(await readText(file));}catch(e){setError(String(e));}finally{setReading(false);}}}/></label></div>
      <p>每行一个词。可用逗号或制表符分隔词语、拼音和备注，只有汉字时自动生成拼音。填写拼音时请标明声调，轻声用 0 或 5。支持 UTF-8 CSV、TSV、TXT，单文件最多 1 MB，每批最多 2000 行（含表头，不计空行）。每条最多 40 个汉字，拼音最多 {MAX_WORD_PINYIN} 个字符，备注最多 100 个字符。</p>
      <textarea aria-label="批量生词内容" rows={5} disabled={locked} value={text} placeholder={"深圳,shen1 zhen4,地名\n银行,yín háng\n普通话"}
        onChange={e=>{setText(e.target.value);setPreview("");setError("");}}/>
      <div className="vault-bar"><label><input type="checkbox" disabled={locked} checked={replace} onChange={e=>setReplace(e.target.checked)}/> 更新已有生词的拼音和备注</label>
        <button className="secondary-button" disabled={locked||!text.trim()} onClick={()=>{if(text.split(/\r\n?|\n/).filter(row=>row.trim()).length>2000){setError("每次最多导入 2000 行（含表头），请分批导入。");return;}setPreview(text);setOnlyErrors(false);setError("");}}>预览导入</button></div>
      {preview&&<>
        <div className="vault-bar"><h3>可导入 {good.length} 条 · 已有 {clashes.length} 条 · 异常 {errors.length} 行</h3>
          <label><input type="checkbox" checked={onlyErrors} onChange={e=>setOnlyErrors(e.target.checked)}/> 只看异常</label></div>
        <div className="import-list">{(onlyErrors?errors:lines).map(l=><div key={l.number}>
          <span>{l.number}</span><strong>{l.item.word||"—"}</strong><span>{l.item.pinyin} {l.item.note}</span>
          <small className={l.error?"bad-line":""}>{l.error||(l.existing?replace?"将更新":"跳过已有":l.generated?"自动生成":"新增")}</small></div>)}</div>
        <p>异常行不会写入。同批重名保留第一条有效记录。请先核对自动生成的拼音。</p>
        <button className="primary-button" disabled={locked||!good.length} onClick={()=>void commit()}>确认导入 {good.length} 条</button>
      </>}
    </section>:<section className="panel vault-list">
      {!starred && (neutralCount>0||reviewNeutral) && <div className="vault-bar">
        <span>有 {neutralCount} 个词含待核对的轻声，请检查是否漏标声调。</span>
        <button className="text-link" disabled={locked||pending} onClick={()=>{reset();setReviewNeutral(!reviewNeutral);}}>
          {reviewNeutral?"显示全部生词":"复核轻声词"}</button></div>}
      <div className="vault-bar"><input className="search-input" aria-label="搜索词库" placeholder="汉字、拼音或备注" disabled={locked||pending} value={query}
        onChange={e=>{reset();setQuery(e.target.value);}}/>
        <select aria-label="词库排序" value={order} onChange={e=>{setOrder(e.target.value);setPage(0);}}>
          {["最新加入","按拼音","按字数"].map(v=><option key={v}>{v}</option>)}</select>
        <select aria-label="练习题数" value={limit} onChange={e=>setLimit(Number(e.target.value))}>{[5,10,20,30].map(v=><option key={v} value={v}>{v} 题</option>)}</select>
        <button className="primary-button" disabled={locked||!target.length||pending} onClick={()=>onStart(target,limit,starred)}>
          {selected.length?"练习所选":"开始练习"} · {Math.min(limit,target.length)} 题 →</button></div>
      <div className="vault-actions">
        <label><input type="checkbox" disabled={!items.length||pending} checked={!!items.length&&selected.length===items.length}
          onChange={e=>setChosen(e.target.checked?items.map(wordKey):[])}/> 全选筛选结果</label>
        <span>{items.length} 条 · 已选 {selected.length}</span>
        <button className="text-link" disabled={!target.length||busy} onClick={()=>void exportList()}>导出 CSV</button>
        {!starred&&<button className="text-link" disabled={!selected.length||locked||pending} onClick={()=>void update({action:"Star",items:selected.map(favorite),value:true})
          .then(n=>{notify("新增收藏 "+n+" 条");setChosen([]);}).catch(e=>setError(String(e)))}>收藏所选</button>}
        <button className="text-link danger-link" disabled={!selected.length||locked||pending} onClick={()=>setPending(true)}>{starred?"取消收藏":"删除所选"}</button>
      </div>
      {pending&&<div role="alert" className="vault-confirm">确定{starred?"移出收藏":"删除生词"} {selected.length} 条？学习记录会保留。
        <button disabled={busy} className="secondary-button" onClick={()=>void remove()}>确认{starred?"移出":"删除"}</button>
        <button disabled={busy} className="text-link" onClick={()=>setPending(false)}>取消</button></div>}
      {visible.map(w=><div className="vault-entry" key={wordKey(w)}>
        <input type="checkbox" aria-label={"选择"+w.text} disabled={pending||busy} checked={chosen.includes(wordKey(w))}
          onChange={e=>setChosen(e.target.checked?[...chosen,wordKey(w)]:chosen.filter(k=>k!==wordKey(w)))}/>
        <strong>{w.text}</strong><span>{w.pinyin}</span><small>{w.note||w.context||"—"}</small>
        {!starred?<button disabled={locked||pending} className="text-link" onClick={()=>{open("添加");setEditing(true);setForm({word:w.text,pinyin:w.pinyin,note:w.note??""});}}>编辑</button>:<span/>}
        {!pending&&<Star item={w}/>}</div>)}
      {!items.length&&<div className="vault-empty"><h3>{query?"没有匹配的词条":starred?"还没有收藏读音":"还没有自定义生词"}</h3>
        <p>{query?"换一个关键词试试。":starred?"在词语训练、错音库或答题后点击 ☆，就能在这里集中练习。":"可逐条添加，也可以从表格或文本批量导入。"}</p>
        {!query&&!starred&&<button className="secondary-button" onClick={()=>open("导入")}>导入第一组词</button>}</div>}
      {last>0&&<div className="pagination"><button className="secondary-button" disabled={!current} onClick={()=>setPage(current-1)}>上一页</button>
        <span>{current+1} / {last+1}</span><button className="secondary-button" disabled={current===last} onClick={()=>setPage(current+1)}>下一页</button></div>}
    </section>}
  </div>;
}
