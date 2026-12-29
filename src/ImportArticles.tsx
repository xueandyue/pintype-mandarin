import {useContext,useState} from "react";
import {Collection} from "./Favorites";
import {readText} from "./library";
import {makeArticleTokens} from "./articles";
import {validateReading} from "./pinyin";
import type {ArticleInput} from "./storage";

type Row={name:string;error?:string;article?:ArticleInput};
export function ImportArticles({onDone}:{onDone:()=>void}){
  const {update,snapshot,busy,notify}=useContext(Collection);
  const [rows,setRows]=useState<Row[]>([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [skip,setSkip]=useState<number[]>([]);
  const items=rows.flatMap((r,i)=>r.article&&!skip.includes(i)?[r.article]:[]);
  async function select(files:File[]){
    setError("");setRows([]);setSkip([]);
    if(!files.length)return;
    if(files.length>20){setError("每次最多选择 20 篇文章。");return;}
    setLoading(true);
    try{
      const seen=new Set(snapshot.articles.map(a=>a.content.trim()));
      const output:Row[]=[];
      for(const file of files){
        try{
          const content=(await readText(file)).trim();
          if(!content||content.length>20000)throw Error("内容为空或超过 20000 字符");
          if(seen.has(content))throw Error("内容重复，已跳过");
          const tokens=makeArticleTokens(content,snapshot.words);
          if(!tokens.length||tokens.some(t=>validateReading(t.text,t.pinyin)))throw Error("未找到汉字或读音待校对，请单篇导入");
          seen.add(content);
          output.push({name:file.name,article:{title:file.name.replace(/\.txt$/i,"").slice(0,100)||"未命名文章",content,tokens}});
        }catch(e){output.push({name:file.name,error:e instanceof Error?e.message:String(e)});}
      }
      setRows(output);
    }finally{setLoading(false);}
  }
  return <details className="panel batch-articles"><summary>批量导入文章</summary>
    <p>选择多个 UTF-8 TXT 文件，每次最多 20 篇，每篇最多 20000 字符。按文件名生成标题，使用当前词库生成拼音。导入后可逐篇校对。</p>
    <label className="file-picker">{loading?"生成拼音中…":"选择多篇文章"}<input type="file" aria-label="选择多篇文章" accept=".txt" multiple disabled={loading||busy}
      onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value="";void select(files);}}/></label>
    {error&&<p className="inline-error" role="alert">{error}</p>}
    {!!rows.length&&<><div className="article-batch-list">{rows.map(({name,article,error},i)=>
      <label key={i}><input type="checkbox" disabled={!article||busy} checked={!!article&&!skip.includes(i)}
        onChange={e=>setSkip(e.target.checked?skip.filter(k=>k!==i):[...skip,i])}/><strong>{name}</strong>
        <span>{article?article.tokens.length+" 项 · "+article.content.slice(0,26):error}</span></label>)}</div>
      <button className="primary-button" disabled={busy||!items.length} onClick={()=>void update({action:"Articles",items}).then(n=>{
        setRows([]);notify("已导入 "+n+" 篇文章");onDone();
      }).catch(e=>setError(String(e)))}>确认导入 {items.length} 篇</button></>}
  </details>;
}
