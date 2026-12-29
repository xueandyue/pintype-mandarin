import { matches, readText } from "./library";
import { Collection, Star } from "./Favorites";
import { ImportArticles } from "./ImportArticles";
import { useContext,useEffect, useMemo, useRef, useState } from "react";
import { characterBank } from "./data";
import { readingBank, scenes, sentenceBank } from "./readingBank";
import { articlePosition, contextualTokens, makeArticleTokens } from "./articles";
import { canonicalPinyin, validateEntry } from "./pinyin";
import { articleDraftKey, coversArticle, draftKeys, editReading, nextArticleDraft, preserveCorrections, readArticleDraft, saveArticleDraft } from "./articleDraft";
import type { EditorToken } from "./articleDraft";
import { reviewItems } from "./learning";
import { PageIntro } from "./Pages";
import type { Article, ArticleProgress, CustomWord, Mistake, TrainingItem } from "./types";

type ArticleDraft = Omit<Article, "id" | "created_at"> & { id?: number };
type ArticlePageProps = {
  plain:boolean;
  onFlow:(article:Article)=>void;
  onLines:(items:TrainingItem[])=>void;
  articles: Article[]; words: CustomWord[]; progress: ArticleProgress[];
  onStart: (article: Article, restart?: boolean) => void; onSave: (article: ArticleDraft) => Promise<void>; onDelete: (id: number, editVersion: number) => Promise<void>;
};
export function ArticlePage(props:ArticlePageProps) {
  const [key,setKey]=useState("");
  const [error,setError]=useState("");
  useEffect(()=>{
    void articleDraftKey().then(setKey,()=>setError("无法打开本机草稿，请重新打开应用。"));
  },[]);
  if(!key) return <p role="status">{error || "正在读取本机草稿…"}</p>;
  return <ArticleEditor key={key} {...props} draftKey={key} switchDraft={setKey}/>;
}

function ArticleEditor({ articles, words, progress, onStart, onLines, onFlow, onSave, onDelete, plain, draftKey, switchDraft }:
  ArticlePageProps & {draftKey:string; switchDraft:(key:string)=>void}) {
  const {snapshot:{favorite_articles}}=useContext(Collection);
  const [loaded] = useState(()=>readArticleDraft(draftKey));
  const restored=loaded.draft;
  const [needsRecovery,setNeedsRecovery]=useState(loaded.damaged!==undefined);
  const beforeEdit=useRef<EditorToken | null>(null);
  const [title, setTitle] = useState(() => restored?.title ?? ""); const [content, setContent] = useState(() => restored?.content ?? "");
  const [tokens, setTokens] = useState<EditorToken[] | null>(() => restored?.tokens ?? null); const [editingId, setEditingId] = useState<number | undefined>(() => restored?.editingId);
  const [editVersion,setEditVersion]=useState<number | undefined>(()=>restored?.editVersion);
  const [conflict,setConflict]=useState(!!restored?.editingId && restored.editVersion===undefined);
  const [previewStale, setPreviewStale] = useState(() => restored?.previewStale ?? false);
  const [dirty,setDirty]=useState(!!restored);
  const [replacement,setReplacement]=useState<{action:()=>void}>();
  const replaceEditor=(action:()=>void)=>{
    if(busy||deleting||replacement) return;
    if(!dirty) {action();return;}
    setReplacement({action});
    editorRef.current?.scrollIntoView({block:"start"});
  };
  const [draftError, setDraftError] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [query, setQuery] = useState(""); const [pendingDelete, setPendingDelete] = useState<{id:number; version:number} | null>(null); const [deleting, setDeleting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null); const editorRef = useRef<HTMLDivElement>(null);
  const [hasOthers,setHasOthers]=useState(false);
  const empty=!title && !content && !tokens && !editingId;
  useEffect(() => {
    if(needsRecovery && title===(restored?.title??"") && content===(restored?.content??"") &&
      !tokens && !editingId && dirty===!!restored) return;
    const result=saveArticleDraft(draftKey,{ title, content, tokens, editingId, editVersion, previewStale },
      needsRecovery || loaded.unavailable ? loaded : undefined);
    setDraftError(result);
    if(!result && needsRecovery) setNeedsRecovery(false);
  }, [draftKey, title, content, tokens, editingId, editVersion, previewStale, dirty, needsRecovery, loaded, restored]);
  useEffect(()=>{
    if(!empty || !navigator.locks) return;
    const check=()=>setHasOthers(draftKeys().some(key=>key!==draftKey));
    check();
    window.addEventListener("storage",check);
    return ()=>window.removeEventListener("storage",check);
  },[empty,draftKey]);
  const recoverDraft=async()=>{
    setBusy(true);
    setError("");
    try {
      const next=await nextArticleDraft(draftKey);
      if(next) switchDraft(next);
      else setError("暂无可恢复的草稿。其他窗口正在使用的草稿不会被打开。");
    } catch(reason) {setError(`无法恢复草稿：${String(reason)}`);}
    finally {setBusy(false);}
  };
  const examples = readingBank();
  const [scene,setScene] = useState("");
  const [pageIndex,setPageIndex] = useState(0);
  const lines=useMemo(()=>scene==="mine"||scene==="saved" ? [] : sentenceBank(scene),[scene]);
  const reset = () => { setDirty(false); setTitle(""); setContent(""); setTokens(null); setEditingId(undefined); setEditVersion(undefined); setConflict(false); setPreviewStale(false); setError(""); };
  const edit = (article: Article) => {
    setDirty(false); setTitle(article.title); setContent(article.content); setTokens(contextualTokens(article).map((token) => ({ ...token, corrected: true }))); setPreviewStale(false); setError("");
    setEditVersion(article.id>0 ? article.edit_version??0 : undefined);
    setConflict(false);
    setEditingId(article.id > 0 ? article.id : undefined); editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const importFile = async (file?: File) => {
    if (!file) return;
    if (file.size > 1024 * 1024) { if(fileRef.current) fileRef.current.value=""; setError("请导入不超过 1 MB 的文本文件。"); return; }
    setBusy(true);
    try {
      const text=await readText(file);
      if(!text.trim()||text.length>20000) { setError("文章内容为空或超过 20000 个字符。"); return; }
      replaceEditor(()=>{
        reset(); setDirty(true); setContent(text); setTitle(file.name.replace(/\.txt$/i,"").slice(0,100));
      });
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : `读取文件失败：${String(reason)}`); }
    finally { setBusy(false); if (fileRef.current) fileRef.current.value = ""; }
  };
  const generate = (resetCorrections = false) => {
    setError("");
    try { const result = makeArticleTokens(content.trim(), words); if (!result.length) { setError("文章中没有可练习的汉字。"); return; }
      setDirty(true);
      let ambiguous=false;
      const regrouped=new Set<string>();
      const next=resetCorrections ? result : preserveCorrections(result,tokens??[],()=>{ambiguous=true;},unit=>regrouped.add(unit));
      if(ambiguous && !window.confirm("部分重复句的位置已变化，无法确定对应的校对读音。继续会用词库重新生成这些句子的读音，请在保存前核对。取消可保留原草稿。")) return;
      if(regrouped.size && !window.confirm("「"+[...regrouped].slice(0,5).join("、")+"」等位置的儿化分组已变化。这些位置将采用新读音，其他未改动句子的校对会保留。继续更新吗？")) return;
      setTokens(next); setPreviewStale(false); }
    catch (reason) { setError(`生成拼音失败：${String(reason)}`); }
  };
  const save = async (copy=false) => {
    if (!tokens?.length || previewStale || busy || (conflict && !copy)) return;
    if(!coversArticle(content,tokens)) {
      setPreviewStale(true);
      setError("拼音预览的文字或位置与正文不一致，请更新拼音并核对后再保存。");
      return;
    }
    const invalid = tokens.findIndex((token) => validateEntry(token.text, token.pinyin));
    if (invalid >= 0) { editorRef.current?.querySelectorAll<HTMLInputElement>(".preview-row input")[invalid]?.focus(); setError(`第 ${invalid + 1} 项「${tokens[invalid]!.text}」：${validateEntry(tokens[invalid]!.text, tokens[invalid]!.pinyin)}`); return; }
    setBusy(true); setError("");
    try { await onSave({ id: copy ? undefined : editingId, edit_version: copy ? undefined : editVersion, title: title.trim() || "未命名文章", content: content.trim(), tokens: tokens.map(({ corrected: _corrected, ...token }) => ({ ...token, pinyin: canonicalPinyin(token.pinyin) })) }); reset(); setScene("mine"); setQuery(""); setPageIndex(0); }
    catch (reason) {
      if(String(reason).includes("文章已修改或删除")) {
        // Persist the conflict as copy-only across reloads.
        setEditVersion(undefined);
        setConflict(true);
      }
      else setError(`保存失败，校对内容已保留：${String(reason)}`);
    }
    finally { setBusy(false); }
  };
  const removeArticle = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    setError("");
    try {
      await onDelete(pendingDelete.id, pendingDelete.version);
      if (editingId === pendingDelete.id) reset();
    } catch (reason) {
      setError(`删除文章失败：${String(reason)}`);
    } finally {
      setPendingDelete(null);
      setDeleting(false);
    }
  };
  const filtered = [...(!scene || scene==="mine" || scene==="saved" ? articles : []), ...examples.filter(a=>!scene || scene==="saved" || a.type===scene)]
    .filter(a=>scene!=="saved"||favorite_articles.includes(a.id))
    .filter(article => `${article.title} ${article.content}`.includes(query.trim()));
  const pages=Math.ceil(filtered.length/9);
  const page=Math.max(0,Math.min(pageIndex,pages-1));
  return <div className="content-page"><PageIntro eyebrow="在原句中练习" title="文章训练" description="导入文字，校对读音，再按文章顺序练习。每题自动保存进度。"/>
    <section className="panel scene-chooser">
      <div className="section-head"><div><span className="section-kicker">按场景选择素材</span><h3>{scene==="saved"?"收藏文章 · "+filtered.length:scene==="mine"?"我的文章":`${lines.length} 个短句 · ${examples.filter(a=>!scene || a.type===scene).length} 篇朗读`}</h3></div>
      {!!lines.length && <button className="primary-button" onClick={()=>onLines(lines)}>随机练 5 句 →</button>}</div>
      <div className="coach-tabs">{["",...scenes,"mine","saved"].map(s=><button key={s} className={scene===s?"active":""} onClick={()=>{setScene(s);setPageIndex(0);setQuery("");}}>{s==="saved"?"我的收藏":s==="mine"?"我的文章":s||"全部"}</button>)}</div>
      <small>短句按整句提交，文章可逐题练或连续打字。两种输入方式的进度分别保存。{!plain && "内置文章的「一」「不」填写本调。"}</small>
    </section>
    <ImportArticles onDone={()=>{setScene("mine");setQuery("");setPageIndex(0);}}/>
    <div className="article-workspace" ref={editorRef}><section className="article-import panel">
      {needsRecovery && <p className="inline-error" role="alert">草稿读取异常。{restored ? "已找回可读取的文字，请重新生成拼音并核对后另存为新文章。" : "无法还原正文，可以重新输入。"}原始草稿仍保留在本机，首次修改前会另存副本。</p>}
      {replacement && <div className="vault-confirm" role="alert">
        当前草稿有未保存的内容，继续会丢失正文或校对结果。
        <button autoFocus className="secondary-button" onClick={()=>setReplacement(undefined)}>保留草稿，取消操作</button>
        <button className="text-link danger-link" onClick={()=>{setReplacement(undefined);replacement.action();}}>放弃修改并继续</button>
      </div>}
      <fieldset disabled={!!replacement || busy || deleting} style={{border:0,padding:0,margin:0,minWidth:0}}>
      <div className="import-head"><div className="upload-icon">文</div><div><h3>{editingId ? "编辑与校对文章" : "导入或粘贴文章"}</h3><p>UTF-8 文本 · 最多 20000 字符 · 全程离线</p></div><button className="secondary-button" disabled={busy} onClick={() => fileRef.current?.click()}>选择文件</button><input ref={fileRef} hidden type="file" accept=".txt,text/plain" onChange={(e) => void importFile(e.target.files?.[0])}/></div>
      {empty && hasOthers && <button className="text-link" onClick={()=>void recoverDraft()}>恢复其他窗口留下的草稿</button>}
      <label className="field-label">文章标题<input className="title-input" value={title} maxLength={100} disabled={busy} onChange={(e) => {setDirty(true);setTitle(e.target.value);}} placeholder="文章标题（可选）"/></label>
      <label className="field-label">文章内容<textarea className="article-textarea" value={content} disabled={busy} maxLength={20000} onChange={(e) => { setDirty(true); setContent(e.target.value); setPreviewStale(true); }} placeholder="把想练习的文章粘贴在这里……"/></label>
      <div className="import-foot"><span>{content.length} / 20000 字符</span><div className="button-row">{(dirty || editingId || tokens) && <button className="secondary-button" disabled={busy} onClick={()=>replaceEditor(reset)}>取消编辑</button>}<button className="primary-button" disabled={!content.trim() || busy} onClick={() => generate()}>{tokens ? "更新拼音（保留校对）" : "生成拼音预览"} →</button>{tokens && <button className="secondary-button" disabled={busy || !content.trim()} onClick={() => replaceEditor(()=>generate(true))}>清除校对并应用最新词库</button>}</div></div>
      {tokens && !previewStale && <section className="reading-preview"><h3>校对拼音 · {tokens.length} 个练习项</h3><p>人名、地名和多音字请重点检查。音节用空格分开，儿化合写，如一会儿 yi1 huir4。修改会随文章保存。更新拼音会采用最新词库，并保留未改动句子的手动校对。已保存文章的读音默认保留；需要全部更新时，点击“清除校对并应用最新词库”。</p>{tokens.some(t=>!t.pinyin.trim()) && <p role="alert" className="inline-error">有未识别的汉字，请补全空白处的拼音并标明声调。</p>}<div className="preview-list">{tokens.map((token, index) => <label className="preview-row" key={index}><span className="preview-index">{index + 1}</span><strong>{token.text}</strong><input aria-label={`第 ${index + 1} 项 ${token.text} 的拼音`} placeholder="待校对" aria-invalid={!token.pinyin.trim()} value={token.pinyin} disabled={busy} onFocus={()=>{beforeEdit.current=token;}} onChange={(e) => {
        const updated=editReading(beforeEdit.current??token,e.target.value);
        setDirty(true);
        setTokens(current=>current!.map((item,i)=>i===index ? updated : item));
      }}/></label>)}</div><div className="import-foot"><span>{previewStale ? "正文已更改，请更新拼音预览后保存。" : conflict ? "另存不会改变原文或练习进度。" : editingId ? "修改练习内容会重置该文的逐题与连打进度。" : "保存后可在下方文章库开始练习。"}</span><button className="primary-button" disabled={busy || previewStale} onClick={() => void save(conflict)}>{busy ? "正在保存…" : conflict ? "另存为新文章" : "保存文章与拼音"}</button></div></section>}
      </fieldset>
      {conflict && <p className="inline-error" role="alert">原文已更改、删除或草稿版本未知。当前草稿已保留，可另存为新文章，或取消编辑后重新选择文章。</p>}
      {draftError && <p className="inline-error" role="status">{draftError}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}
    </section></div>
    <div className="library-head"><div><span className="section-kicker">练习素材</span><h3>文章列表 · {filtered.length} 篇</h3></div><input className="search-input" aria-label="搜索文章" placeholder="搜索标题或内容" value={query} onChange={(e) => {setQuery(e.target.value);setPageIndex(0);}}/></div>
    {pages>1 && <div className="pagination"><button className="secondary-button" disabled={page===0} onClick={()=>setPageIndex(page-1)}>上一页</button><span>第 {page+1} / {pages} 页</span><button className="secondary-button" disabled={page+1>=pages} onClick={()=>setPageIndex(page+1)}>下一页</button></div>}
    <div className="article-grid">{filtered.slice(page*9,page*9+9).map((article) => {
      const saved = progress.find((item) => item.article_key === (plain?"plain:":"")+article.id);
      const completed = articlePosition(article,saved); const continuing = completed > 0 && completed < article.tokens.length;
      return <section className="article-card" key={article.id}><div className="vault-bar"><span className="article-type">{article.id < 0 ? examples[-article.id-1].type : "我的文章"}</span><Star article={article.id}/></div><strong>{article.title}</strong><p>{article.content.slice(0, 80)}{article.content.length > 80 ? "…" : ""}</p><span className="article-card-foot">{completed} / {article.tokens.length} 项 · {completed === article.tokens.length ? "已完成" : continuing ? "练习中" : "未开始"}</span><div className="progress-track"><span style={{ width: `${completed / article.tokens.length * 100}%` }}/></div><div className="button-row"><button className="primary-button" onClick={() => onStart(article)}>{continuing ? "继续练习" : completed ? "再练一遍" : "开始练习"}</button><button className="text-link" onClick={()=>onFlow(article)}>连续打字</button><button className="text-link" disabled={busy||deleting||!!replacement} onClick={() => replaceEditor(()=>edit(article))}>{article.id < 0 ? "校对并另存" : "编辑拼音"}</button>{continuing && <button className="text-link" onClick={() => onStart(article, true)}>从头练</button>}{article.id > 0 && (pendingDelete?.id === article.id && pendingDelete.version === (article.edit_version??0) ? <span className="button-row"><span>同时删除该文的连打记录，确认删除？</span><button className="danger-button" disabled={busy||deleting||!!replacement} onClick={() => editingId===article.id?replaceEditor(()=>void removeArticle()):void removeArticle()}>{deleting ? "删除中…" : "删除"}</button><button className="text-link" disabled={deleting} onClick={() => setPendingDelete(null)}>取消</button></span> : <button className="text-link" disabled={busy||deleting||!!replacement} onClick={() => setPendingDelete({id:article.id, version:article.edit_version??0})}>删除</button>)}</div></section>;
    })}</div>{!filtered.length && <p className="stats-empty">没有匹配的文章。</p>}
  </div>;
}

export function MistakesPage({ mistakes, retired, onReview }: { mistakes: Mistake[]; retired: Mistake[]; onReview: (items: TrainingItem[]) => void }) {
  const [filter, setFilter] = useState("pending"); const [query, setQuery] = useState(""); const [category, setCategory] = useState(""); const [groupIndex, setGroupIndex] = useState(0);
  const items = reviewItems(mistakes);
  const filtered = items.filter((item) => (filter === "all" || (filter === "mastered" ? !item.due : item.due)) && matches(item.text,item.expected,"",query) && (!category || item.categories.includes(category)));
  const groupCount = Math.ceil(filtered.length / 10); const activeGroup = Math.min(groupIndex, Math.max(0, groupCount - 1));
  const groupItems = filtered.slice(activeGroup * 10, activeGroup * 10 + 10);
  const train = () => onReview(groupItems.map((item) => ({ id: item.key, text: item.text, pinyin: item.expected, note: item.categories.join(" · "), context: item.context || characterBank.find((char) => char.text === item.text && char.pinyin === item.expected)?.context })));
  return <div className="content-page"><PageIntro eyebrow="从错音到掌握" title="错音库" description="同一词语合并复习。按 1、3、7、14、30 天逐步拉长间隔。每天仅到期后的第一次复习推进进度；答错后明天重练。" action={<button className="primary-button" disabled={!groupItems.length} onClick={train}>复习本组 · {groupItems.length} 词</button>}/>
    {!!retired.length && <details className="panel"><summary>旧版读音已更新 · {retired.length} 条历史记录不再出题</summary>
      <p>以下记录保留在本机，不再计入待复习。过去的成绩保持不变。</p>
      {retired.map(m=><p key={m.id}>{m.item_text}　旧版答案 {m.expected}　{m.context}</p>)}
    </details>}
    <div className="mistake-summary"><div><span>待复习</span><strong>{items.filter((item) => item.due).length}</strong></div><div><span>巩固中</span><strong>{items.filter((item) => item.streak > 0 && item.streak < 3).length}</strong></div><div><span>较稳定</span><strong>{items.filter((item) => item.streak >= 3).length}</strong></div></div>
    <div className="filter-toolbar"><div className="segmented">{[["pending", "今日到期"], ["mastered", "未到期"] , ["all", "全部"]].map(([key, label]) => <button key={key} className={filter === key ? "selected" : ""} onClick={() => { setFilter(key!); setGroupIndex(0); }}>{label}</button>)}</div><input className="search-input" aria-label="搜索错音" placeholder="搜索词语或拼音" value={query} onChange={(e) => { setQuery(e.target.value); setGroupIndex(0); }}/><select aria-label="筛选错误分类" value={category} onChange={(e) => { setCategory(e.target.value); setGroupIndex(0); }}><option value="">所有分类</option>{[...new Set(items.flatMap((item) => item.categories))].map((name) => <option key={name}>{name}</option>)}</select></div>
    {filtered.length > 0 && <div className="pagination"><button className="secondary-button" disabled={!activeGroup} onClick={() => setGroupIndex(activeGroup - 1)}>上一组</button><span>第 {activeGroup + 1} / {groupCount} 组 · 每组最多 10 词</span><button className="secondary-button" disabled={activeGroup + 1 >= groupCount} onClick={() => setGroupIndex(activeGroup + 1)}>下一组</button></div>}
    {filtered.length ? <><div className="review-list panel">{groupItems.map((item) => <div className="review-row" key={item.key}><div><strong>{item.text}</strong><Star item={{text:item.text,pinyin:item.expected,context:item.context}}/><div className="word-pinyin">{item.due ? "复习时查看读音" : item.expected}</div></div><div><small>最近错误输入</small><div className="typed-error">{item.typed || "未输入"}</div></div><div className="feedback-tags">{item.categories.map((name) => <span key={name}>{name}</span>)}</div><span className={`mastery ${item.streak >= 3 ? "mastered" : ""}`}>{item.due ? "今日到期" : `下次 ${item.dueOn} · 第 ${item.streak} 阶段`}</span></div>)}</div></> : <div className="empty-state panel"><h3>{items.length ? "当前筛选没有词语" : "还没有错音记录"}</h3><p>{items.length ? "可以切换分类，或查看较稳定的词语。" : "练习和游戏里的错误会自动汇总到这里。"}</p></div>}
  </div>;
}
