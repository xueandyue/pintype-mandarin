import { Settings } from "./Settings";
import { stopPronunciation } from "./audio";
import { usePreferences,updatePreferences } from "./preferences";
import { version as appVersion } from "../package.json";
import { wrongDeck } from "./outcomes";
import { localDay } from "./reviewSchedule";
import { growth } from "./growth";
import { EndlessPage } from "./EndlessPage";
import { GrowthPage } from "./GrowthPage";
import { Survival } from "./SurvivalPage";
import { FlowPage } from "./FlowPage";
import { flushGames } from "./arcadeStorage";
import { flushFlow } from "./flowStorage";
import { AssessmentPage, ContrastPage } from "./CoachPages";
import { dailyPlan } from "./coach";
import type { Paper } from "./types";
import { ListeningPage } from "./ListeningPage";
import { useEffect, useMemo, useRef, useState } from "react";
import { phraseBank, corePhrases } from "./data";
import { analyzePinyin } from "./pinyin";
import { emptySnapshot, loadSnapshot, saveArticle, saveAttempt, manageLibrary, type Change, deleteArticle } from "./storage";
import { reviewItems, shuffle } from "./learning";
import { partitionMistakes } from "./practiceReadings";
import { articlePosition, contextualTokens, reviewContext } from "./articles";
import { Home, PinyinPage, WordsPage, StatsPage } from "./Pages";
import { BackupPage } from "./BackupPage";
import { LibraryPage } from "./LibraryPage";
import { Collection } from "./Favorites";
import "./library.css";
import { ArticlePage, MistakesPage } from "./ContentPages";
import { Practice } from "./Practice";
import { Arcade } from "./Arcade";
import { arcadeWords } from "./arcadeWords";
import type { Analysis } from "./pinyin";
import type { Article, GameMode, PageKey, TrainingItem } from "./types";

export type SessionMode = "sentence" | "daily" | "assessment" | "contrast" | "listening" | "pinyin" | "words" | "article" | "review" | GameMode;
export type Session = {
  id: number; contrast?: boolean; plain: boolean; live: boolean; paper?: Paper; mode: SessionMode; title: string; items: TrainingItem[]; index: number; typed: string;
  questionAt: number; feedback: Analysis | null; seconds: number; duration: number; lives: number;
  bossHp: number; combo: number; maxCombo: number; score: number; earned: number; completed: number;
  correctCount: number; errors: { text: string; expected: string; typed: string; itemId?: string }[]; retrying: boolean; rematch: boolean;
  done: boolean; pendingEnd: boolean; paused: boolean; pausedAt?: number; articleKey?: string; articleRevision?: number; progressVersion?: number; topic?: string;
};
export const gameNames: Record<GameMode, string> = { rain: "拼音雨", sprint: "极速冲刺", survival: "生存挑战", boss: "弱点 Boss" };
const nav: { section: string; key: PageKey; icon: string; label: string }[] = [
  { section: "学习", key: "home", icon: "⌂", label: "首页" },
  { section: "学习", key: "growth", icon: "✦", label: "我的成长" },
  { section: "学习", key: "flow", icon: "键", label: "连续打字" },
  { section: "学习", key: "assessment", icon: "测", label: "能力测评" },
  { section: "学习", key: "contrast", icon: "辨", label: "易混音对比" },
  { section: "学习", key: "pinyin", icon: "拼", label: "拼音训练" },
  { section: "学习", key: "words", icon: "词", label: "词语训练" },
  { section: "学习", key: "listening", icon: "听", label: "听音与跟读" },
  { section: "学习", key: "article", icon: "文", label: "文章训练" },
  { section: "复盘", key: "mistakes", icon: "↻", label: "错音库" },
  { section: "复盘", key: "stats", icon: "▥", label: "学习统计" },
  { section: "我的内容", key: "library", icon: "☆", label: "我的词库" },
  { section: "我的内容", key: "backup", icon: "⇅", label: "备份与恢复" },
  { section: "我的内容", key: "settings", icon: "⚙", label: "设置" },
];

export default function App() {
  const {plain,size,han,theme,motion,volume}=usePreferences();
  // Each window owns its player. Mute also applies to manual replay and previews.
  useEffect(()=>{
    if(volume===0) stopPronunciation();
  },[volume]);
  useEffect(()=>{
    const root=document.documentElement;
    const media=window.matchMedia("(prefers-color-scheme: dark)");
    const apply=()=>{root.dataset.theme=theme==="system"?(media.matches?"dark":"light"):theme;};
    root.dataset.motion=motion?"on":"off";
    root.style.setProperty("--font-scale",String(size/100));
    root.style.setProperty("--han-scale",String(han/100));
    apply();
    media.addEventListener("change",apply);
    return ()=>media.removeEventListener("change",apply);
  },[size,han,theme,motion]);
  const [flowArticle,setFlowArticle] = useState<Article>();
  const [flowActive,setFlowActive] = useState(false);
  const [drill, setDrill] = useState(0);
  const [planAudio, setPlanAudio] = useState(() => localStorage.getItem("pintype.planAudio") !== "off");
  const [polyOnly, setPolyOnly] = useState(false);
  const [page, setPage] = useState<PageKey>(() => sessionStorage.getItem("pintype.restored") ? "backup" : "home");
  const [stored, setSnapshot] = useState(emptySnapshot);
  const {active,retired}=useMemo(()=>partitionMistakes(stored),[stored]);
  const snapshot=useMemo(()=>({...stored,mistakes:active}),[stored,active]);
  const rewards=useMemo(()=>growth(snapshot),[snapshot]);
  const previous=useRef<typeof rewards|undefined>(undefined);
  const [session, setSession] = useState<Session | null>(null);
  const [setup, setSetup] = useState<GameMode | "endless" | null>(null);
  const [arcadeActive, setArcadeActive] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [dailyTarget, setDailyTarget] = useState(() => { const saved = Number(localStorage.getItem("pintype.dailyTarget")); return [5, 10, 20, 30].includes(saved) ? saved : 10; });
  const [toast, setToast] = useState("");
  useEffect(()=>{
    const fail=()=>setToast("设置未保存，请检查本机存储空间。");
    window.addEventListener("pintype-settings-error",fail);
    return ()=>window.removeEventListener("pintype-settings-error",fail);
  },[]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const paperSubmission = useRef<{key:string; id:string} | null>(null);
  const nextId = useRef(0);
  const refreshId=useRef(0);
  const refresh = async () => {
    const id=++refreshId.current;
    const data=await loadSnapshot();
    if(refreshId.current===id) setSnapshot(data);
  };
  const initialize = async () => {
    setLoading(true); setLoadError("");
    try {
      try {await flushFlow();} catch {setToast("部分连打记录暂未同步，进入连打时会继续重试保存。");}
      try {await flushGames();} catch {setToast("部分游戏成绩暂未同步，请进入游戏室重试保存。");}
      await refresh();
    } catch (error) { setLoadError(`无法读取本地学习数据：${String(error)}`); }
    finally { setLoading(false); }
  };
  useEffect(() => { void initialize(); }, []);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(""), 5500); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => {
    if (!session || session.mode !== "sprint" || session.done || session.paused) return;
    let previous = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now(); const elapsed = Math.floor((now - previous) / 1000);
      if (!elapsed) return; previous += elapsed * 1000;
      setSession((current) => {
        if (!current || current.mode !== "sprint" || current.done || current.paused) return current;
        const seconds = Math.max(0, current.seconds - elapsed);
        return { ...current, seconds, done: seconds === 0 };
      });
    }, 200);
    return () => clearInterval(timer);
  }, [session?.id, session?.mode, session?.done, session?.paused]);

  useEffect(() => {
    let day = new Date().toLocaleDateString('sv-SE');
    const timer = window.setInterval(() => {
      const current = new Date().toLocaleDateString('sv-SE');
      if (current !== day && !savingRef.current) { day = current; void refresh().catch(() => setToast('跨日统计刷新失败，请重新打开应用。')); }
    }, 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(()=>{
    if(loading || loadError) return;
    const old=previous.current;
    previous.current=rewards;
    if(!old || rewards.xp<=old.xp) return;
    const notices:string[]=[];
    if(rewards.level>old.level) notices.push("升级至 Lv."+rewards.level);
    for(const badge of rewards.unlocked) if(!old.unlocked.some(b=>b.name===badge.name)) notices.push(badge.name+" +30");
    if(rewards.taskXP>old.taskXP) notices.push("任务奖励 +"+(rewards.taskXP-old.taskXP));
    if(notices.length) setToast(notices.join("　"));
  },[rewards,loading,loadError]);
  const pending = reviewItems(snapshot.mistakes).filter((item) => item.due);
  const wordPool = useMemo(() => [...phraseBank.filter((item) => !snapshot.words.some((word) => word.word === item.text)), ...snapshot.words.map((word) => ({ id: `custom-${word.id}`, text: word.word, pinyin: word.pinyin, note: word.note }))], [snapshot.words]);
  const plan = useMemo(() => page==="home" && !session && !setup ? dailyPlan(snapshot, snapshot.today_count >= dailyTarget ? snapshot.today_count + 5 : dailyTarget, wordPool, planAudio) : [], [snapshot,dailyTarget,wordPool,planAudio,page,!!session,setup]);
  const gameWords = useMemo(() => [...arcadeWords,...corePhrases,...wordPool.filter(w=>w.id.startsWith("custom-"))]
    .filter(w=>w.id.startsWith("custom-") || !snapshot.words.some(entry=>entry.word===w.text)),[wordPool,snapshot.words]);
  const libraryLock=useRef(false);
  const [libraryBusy,setLibraryBusy]=useState(false);
  async function updateLibrary(change:Change){
    if(libraryLock.current)throw Error("正在保存，请稍候。");
    libraryLock.current=true;setLibraryBusy(true);
    try{
      const n=await manageLibrary(change);
      await refresh();return n;
    }finally{libraryLock.current=false;setLibraryBusy(false);}
  }
  const canLeave = () => {
    if(libraryLock.current){setToast("正在处理本地数据，请稍候。");return false;}
    if (flowActive) { setToast("连打中请先按 Esc 暂停，选择「保存并返回」后再切换页面。"); return false; }
    if (arcadeActive) { setToast("请先在游戏中暂停并返回，或等成绩保存完成。"); return false; }
    if (savingRef.current) { setToast("正在保存这道题，请稍候。"); return false; }
    return true;
  };
  const openPage = (key: PageKey) => { if (!canLeave()) return; if (setup) void refresh().catch(() => setToast("统计刷新失败，请重新打开页面。")); setSession(null); setSetup(null); setPolyOnly(false); setFlowArticle(undefined); setPage(key); window.scrollTo(0,0); };
  const startSession = (mode: SessionMode, title: string, items: TrainingItem[], options: { contrast?: boolean; paper?: Paper; articleKey?: string; articleRevision?: number; progressVersion?: number; index?: number; duration?: number; topic?: string; limit?: number; fromGame?: boolean; rematch?: boolean } = {}) => {
    if (!options.fromGame && !canLeave()) return;
    let deck = items.filter((item) => item.pinyin.trim());
    if (mode === "boss") {
      deck = [...shuffle(deck.filter((item) => item.id.startsWith("weak-"))), ...shuffle(deck.filter((item) => !item.id.startsWith("weak-")))];
    } else if (mode === "pinyin" && options.topic === "声调") {
      deck = [...shuffle(deck.filter(item=>item.id.startsWith("tone-"))), ...shuffle(deck.filter(item=>!item.id.startsWith("tone-")))];
    } else if (!["article","assessment","daily"].includes(mode)) deck = shuffle(deck);
    if (options.limit) deck = deck.slice(0, options.limit);
    if (!deck.length) { setToast("这里还没有可练习的内容。"); return; }
    const index = Math.min(options.index ?? 0, deck.length - 1);
    setSetup(null);
    const live=["words","article","sentence","pinyin"].includes(mode) && !options.contrast && options.topic!=="声调";
    setSession({ id: ++nextId.current, plain:plain && live, live, contrast:options.contrast, paper: options.paper, mode, title, items: deck, index, typed: "", questionAt: Date.now(), feedback: null,
      seconds: options.duration ?? 60, duration: options.duration ?? 60, lives: 3, bossHp: 100, combo: 0, maxCombo: 0, score: 0, earned: 0,
      completed: options.paper?.results.length ?? 0, correctCount: options.paper?.results.filter(Boolean).length ?? 0, errors: [], retrying: false, rematch: !!options.rematch || !!options.fromGame, done: false, pendingEnd: false, paused: false, articleKey: options.articleKey, articleRevision:options.articleRevision, progressVersion:options.progressVersion, topic: options.topic });
  };
  useEffect(() => {
    if (session) window.scrollTo(0,0);
  }, [session?.id, session?.index, session?.done]);
  const continueWithoutAudio = () => {
    if (!session || savingRef.current || session.mode !== "daily") return;
    const used = new Set(session.items.map(item=>item.text));
    const alternatives = shuffle(wordPool.filter(w=>!used.has(w.text)));
    // A retry already has a scored first answer. Keep it in the deck for the error report.
    const index = session.index + Number(session.retrying);
    if (index >= session.items.length) { setSession({...session,done:true,retrying:false}); return; }
    const items = session.items.map((item,i)=> i >= index && item.kind==="listening" ?
      { ...alternatives.pop()!, kind:"words" as const, skill:"词语巩固" } : item);
    setSession({...session,items,index,retrying:false,id:++nextId.current,typed:"",questionAt:Date.now()});
  };
  const startPaper = (paper: Paper) => startSession("assessment","能力测评",paper.items,{paper,index:paper.results.length});
  const train = (index:number) => {
    if (!canLeave()) return;
    if (index === 9) openPage("listening");
    else if (index === 8) { openPage("words"); setPolyOnly(true); }
    else { setDrill(index); openPage("contrast"); }
  };
  const openGame = (mode: GameMode | 'endless') => { if (!canLeave()) return; if(setup) void refresh().catch(()=>setToast('成长记录刷新失败')); setSession(null); setFlowArticle(undefined); setSetup(mode); window.scrollTo(0,0); };
  const articleProgress = (id: number) => {
    const articleKey=(plain?"plain:":"")+id;
    const progress = snapshot.progress.find((item) => item.article_key === articleKey);
    return {articleKey,progress};
  };
  const startArticle = (article: Article, restart = false) => {
    const {articleKey,progress}=articleProgress(article.id);
    const items = contextualTokens(article).map((token, index) => ({ ...token, id: `article-${article.id}-${index}` }));
    const position=articlePosition(article,progress);
    const index = !restart && position < items.length ? position : 0;
    startSession("article", article.title, items, { articleKey, articleRevision:article.revision??0, progressVersion:progress?.progress_version??0, index });
  };
  const submitAnswer = async (skip = false, choice?: string) => {
    if (!session || session.done || session.feedback || session.paused || savingRef.current || (!skip && !choice && !session.typed.trim())) return;
    const item = session.items[session.index]!;
    const typed = choice ?? session.typed.trim();
    const mode = session.paper ? (item.kind === "listening" ? "assessment_audio" : "assessment") :
      session.mode === "daily" ? item.kind ?? "words" : session.mode;
    const baseAnalysis = analyzePinyin(item.pinyin, typed,session.plain);
    const analysis = skip ? { ...baseAnalysis, correct: false, tags: ["主动跳过"], diffs: baseAnalysis.diffs.map((diff) => ({ ...diff, tags: ["主动跳过"] })) } : baseAnalysis;
    const paper = session.paper ? {
      ...session.paper,
      completedDay: session.index + 1 === session.items.length ? localDay() : undefined,
      results: [...session.paper.results, analysis.correct],
      answers: [...(session.paper.answers ?? Array(session.paper.results.length).fill(null)), skip ? "" : typed],
    } : undefined;
    if(paper) {
      const key=JSON.stringify([session.id,paper.id,session.index,skip,typed]);
      if(paperSubmission.current?.key!==key) paperSubmission.current={key,id:"assessment:"+crypto.randomUUID()};
    }
    savingRef.current = true; setSaving(true);
    try {
      await saveAttempt({ item_text: item.text, expected: item.pinyin, typed, correct: analysis.correct, mode: (session.retrying || session.rematch ? "retry:" : "") + (session.plain ? "plain:" : "") + mode, paper,
        event_id: paper ? paperSubmission.current!.id : undefined,
        elapsed_ms: Date.now() - session.questionAt, tags: analysis.tags, context: mode==="sentence" ? undefined : item.context ?? (item.sentence && item.start!==undefined ? reviewContext(item.sentence,item.start,item.text) : item.sentence),
        progress: session.articleKey ? { article_key: session.articleKey, article_revision:session.articleRevision, progress_version:session.progressVersion, next_index: session.index + 1, total: session.items.length } : undefined });
      setSession((current) => {
        if (!current || current.id !== session.id) return current;
        const combo = current.retrying ? current.combo : analysis.correct ? current.combo + 1 : 0;
        const earned = analysis.correct && !current.retrying && !current.rematch ? 100 + current.combo * 10 : 0;
        const lives = current.lives - (!analysis.correct && current.mode === "survival" ? 1 : 0);
        const bossHp = Math.max(0, current.bossHp - (analysis.correct && current.mode === "boss" ? 10 : 0));
        const progressVersion=current.articleKey && !current.retrying && !current.rematch
          ? (current.progressVersion??0)+1 : current.progressVersion;
        return { ...current, progressVersion, typed, paper, feedback: analysis, lives, bossHp, combo, maxCombo: Math.max(current.maxCombo, combo), earned,
          score: current.score + earned, completed: current.completed + Number(!current.retrying), correctCount: current.correctCount + Number(analysis.correct && !current.retrying),
          errors: analysis.correct ? current.errors : [...current.errors, { text: item.text, expected: item.pinyin, typed, itemId:item.id }],
          pendingEnd: lives <= 0 || (current.mode === "boss" && bossHp === 0) };
      });
      try { await refresh(); } catch { setToast("答案已保存，但统计刷新失败；重新打开页面后可查看。"); }
    } catch (error) {
      if(session.articleKey && String(error).includes("文章内容已变化")) {
        setSession(null);
        try { await refresh(); setToast("文章已修改或删除，本次答案未计分。请从文章列表重新选择。"); }
        catch { setToast("文章内容已变化，读取失败，请重新打开应用。"); }
      } else if(session.articleKey && String(error).includes("文章进度已变化")) {
        setSession(null);
        try { await refresh(); setToast("其他窗口已更新练习进度，本次答案未计分。请从最新进度继续。"); }
        catch { setToast("文章进度已变化，读取失败，请重新打开应用。"); }
      } else if(paper && String(error).includes("测评进度已变化")) {
        try { await refresh(); setSession(null); setToast("测评已在其他窗口更新，请从最新进度继续。"); }
        catch { setToast("测评进度已变化，请重新打开测评记录。"); }
      } else setToast(`这道题未保存，请重试：${String(error)}`);
    }
    finally { savingRef.current = false; setSaving(false); }
  };
  // Skip a question without recording an attempt (used when pronunciation fails to play).
  const skipFree = () => {
    if (!session || session.done || session.feedback || savingRef.current || session.paper) return;
    const isGame = ["sprint", "survival", "boss"].includes(session.mode);
    const next = session.index + 1;
    if (!isGame && next >= session.items.length) { setSession({ ...session, done: true }); return; }
    const items = isGame && next >= session.items.length ? shuffle(session.items) : session.items;
    setSession({ ...session, items, index: next % items.length, typed: "", questionAt: Date.now(), feedback: null, retrying: false });
  };
  const advance = () => {
    if (!session || savingRef.current || session.paused) return;
    if (session.done) { setSession(null); return; }
    if (!session.feedback) return;
    const isGame = ["sprint", "survival", "boss"].includes(session.mode);
    const next = session.index + 1;
    if (session.pendingEnd || (!isGame && next >= session.items.length)) { setSession({ ...session, done: true }); return; }
    const items = isGame && next >= session.items.length ? shuffle(session.items) : session.items;
    setSession({ ...session, items, index: next % items.length, typed: "", questionAt: Date.now(), feedback: null, retrying: false });
  };
  const header = session?.title ?? (setup==='endless'?'无尽挑战':setup ? gameNames[setup] : nav.find((item) => item.key === page)?.label);
  return <Collection.Provider value={{snapshot,update:updateLibrary,busy:libraryBusy,notify:setToast}}><div className={`app-shell ${collapsed ? "sidebar-collapsed" : ""}`}>
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">拼</div><div className="brand-copy"><strong>拼练</strong><span>PinType</span></div><button className="collapse" aria-label={collapsed ? "展开侧栏" : "收起侧栏"} title={collapsed ? "展开侧栏" : "收起侧栏"} onClick={() => setCollapsed(!collapsed)}>{collapsed ? "›" : "‹"}</button></div>
      <div className="side-scroll">{["学习", "复盘", "我的内容"].map((section) => <div className="nav-section" key={section}><div className="nav-caption">{section}</div>{nav.filter((item) => item.section === section).map((item) => <button className={`nav-item ${page === item.key && !session && !setup ? "active" : ""}`} key={item.key} title={item.label} aria-label={item.label} onClick={() => openPage(item.key)}><span className="nav-icon">{item.icon}</span><span className="nav-label">{item.label}</span>{item.key === "mistakes" && pending.length > 0 && <small>{pending.length}</small>}</button>)}</div>)}
        <div className="nav-section game-menu"><div className="nav-caption">游戏模式</div>
          <button className={"nav-item"+(setup==="endless"?" active":"")} aria-label="无尽挑战" title="无尽挑战" onClick={()=>openGame("endless")}>
            <span className="game-dot dot-0">∞</span><span className="nav-label">无尽挑战</span></button>{(["survival", "rain", "boss", "sprint"] as GameMode[]).map((mode, index) => <button key={mode} className={`nav-item ${setup === mode || session?.mode === mode ? "active" : ""}`} title={gameNames[mode]} aria-label={gameNames[mode]} onClick={() => openGame(mode)}><span className={`game-dot dot-${index}`}>{["✦", "↗", "♥", "◆"][index]}</span><span className="nav-label">{gameNames[mode]}</span></button>)}</div>
      </div><div className="sidebar-bottom"><div className="offline-pill"><span className="online-dot"/><span className="nav-label">完全离线 · 数据在本机</span></div><div className="profile"><div className="avatar">拼</div><div className="nav-label"><strong>Lv.{rewards.level} · {rewards.title}</strong><span>本地学习空间 · {appVersion}</span></div></div></div>
    </aside>
    <main className="main-area"><header className="topbar"><div className="breadcrumb"><span>拼练</span><span>/</span><strong>{header}</strong></div><div className="top-actions"><span className="date-label">{new Date().toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" })}</span><span className="offline-label">● 离线运行</span></div></header>
      <div className="page-wrap">{loading ? <div className="loading-state">正在读取本地学习记录…</div> : loadError ? page==="backup" ? <BackupPage lock={libraryLock} emergency/> : <div className="empty-state panel" role="alert"><h2>暂时无法读取学习记录</h2><p>{loadError}</p><button className="primary-button" onClick={() => void initialize()}>重新读取</button> <button className="secondary-button" onClick={()=>openPage("backup")}>从备份恢复</button></div> : session ? <Practice key={`${session.id}-${session.index}`} session={session} saving={saving} onTrain={train} onSilent={continueWithoutAudio} onChoice={(answer)=>void submitAnswer(false,answer)} onChange={(typed) => setSession((current) => current ? { ...current, typed } : null)} onSubmit={() => void submitAnswer()} onSkip={() => void submitAnswer(true)} onSkipFree={skipFree} onRetry={() => setSession((current) => current ? { ...current, typed: "", feedback: null, questionAt: Date.now(), retrying: true } : null)} onAdvance={advance} onExit={() => { if (canLeave()) setSession(null); }} onPause={() => setSession((current) => current ? { ...current, paused: !current.paused, pausedAt: current.paused ? undefined : Date.now(), questionAt: current.paused ? current.questionAt + Date.now() - (current.pausedAt ?? Date.now()) : current.questionAt } : null)} onMistakes={() => startSession("review","本轮错题重练",wrongDeck(session.items,session.errors),{rematch:true})} onReplay={() => {
        if (["sprint", "survival", "boss"].includes(session.mode)) openGame(session.mode as GameMode);
        else if (session.articleKey) {
          const {articleKey,progress}=articleProgress(Number(session.articleKey.replace(/^plain:/,"")));
          // Keep the completed round's conflict check unless switching progress records.
          const progressVersion=articleKey===session.articleKey ? session.progressVersion : progress?.progress_version??0;
          startSession("article",session.title,session.items,{articleKey,articleRevision:session.articleRevision,progressVersion});
        } else startSession(session.mode, session.title, session.items, { contrast:session.contrast,topic:session.topic,rematch:session.rematch || session.mode==="review" });
      }} /> : setup==="endless" ? <EndlessPage snapshot={snapshot} growth={rewards} onActive={setArcadeActive} onRefresh={refresh}
        onGrowth={()=>openPage("growth")}
        onReview={items=>{setPage("mistakes");startSession("review","云海远航 · 错词重练",items,{fromGame:true});window.scrollTo(0,0);}}/>
        : setup==="survival" ? <Survival mistakes={snapshot.mistakes} onActive={setArcadeActive}
        onExit={()=>openPage("home")} onRefresh={refresh}
        onReview={items=>{setPage("mistakes");startSession("review","星夜列车 · 错词重练",items,{fromGame:true});window.scrollTo(0,0);}}/>
        : setup ? <Arcade key={setup} onRefresh={refresh} mode={setup} items={gameWords} mistakes={snapshot.mistakes} onActive={setArcadeActive} onReview={(items) => startSession("review", "本局错词复习", items, { fromGame: true })} onExit={() => { setSetup(null); void refresh().catch(() => setToast("统计刷新失败，请重新打开页面。")); }} /> : <>
        {["flow","words","pinyin","article","library"].includes(page) && !flowActive && <section className="panel typing-switch">
          <div><strong>输入方式</strong><small>{plain?"只练声母和韵母，ü 可用 v。":"拼写和声调一起练，轻声用 0 或 5。"}{page==="pinyin" && " 声调专项始终要求声调。"}</small></div>
          <div className="segmented" role="group" aria-label="练习输入方式">
            {[false,true].map(v=><button key={String(v)} aria-pressed={plain===v} className={plain===v?"selected":""}
              onClick={()=>{updatePreferences({plain:v});}}>
              {v?"无声调全拼":"带声调"} <code>{v?"zhongguo":"zhong1guo2"}</code></button>)}
          </div>
        </section>}
        {page==="growth" && <GrowthPage data={rewards} play={()=>openGame("endless")} navigate={openPage}/>}
        {page === "settings" && <Settings/>}
        {page === "home" && <Home snapshot={snapshot} rewards={rewards} onEndless={()=>openGame("endless")} plan={plan} audio={planAudio} onAudio={(enabled)=>{setPlanAudio(enabled);localStorage.setItem("pintype.planAudio",enabled?"on":"off");}} dailyTarget={dailyTarget} onDailyTargetChange={(target) => { setDailyTarget(target); localStorage.setItem("pintype.dailyTarget", String(target)); }} onStart={() => startSession("daily",snapshot.today_count >= dailyTarget ? "专项加练" : "今日计划",plan)} onNavigate={openPage} onGame={openGame} />}
        {page === "flow" && <FlowPage plain={plain} snapshot={snapshot} initial={flowArticle} onLock={setFlowActive}
          onRefresh={refresh} onImport={()=>openPage("article")}
          onReview={items=>{
            setFlowArticle(undefined);
            setFlowActive(false);
            startSession("review","连打错字重练",items,{rematch:true});
            window.scrollTo(0,0);
          }}/>}
        {page === "assessment" && <AssessmentPage snapshot={snapshot} onStart={startPaper} onTrain={train}/>}
        {page === "contrast" && <ContrastPage initial={drill} onStart={(items,title)=>startSession(items[0].choices?"contrast":"pinyin",title,items,{contrast:true})}/>}
        {page === "listening" && <ListeningPage attempts={snapshot.recent} onTrain={train} onStart={(items, limit, title) => startSession("listening", title, items, { limit })} />}
        {page === "pinyin" && <PinyinPage plain={plain} mistakes={snapshot.mistakes} onStart={(items, topic, limit) => { startSession("pinyin", topic ? "专项训练 · " + topic : "拼音训练", items, { limit, topic }); }} />}
        {page === "words" && <WordsPage plain={plain} initialPoly={polyOnly} words={snapshot.words} onStart={(items, limit, scope) => { startSession("words", scope === "custom" ? "我的生词" : scope === "polyphonic" ? "多音字训练" : scope === "neutral" ? "必读轻声" : "词语训练", items, { limit }); }} />}
        {page === "article" && <ArticlePage plain={plain} onFlow={a=>{openPage("flow");setFlowArticle(a);}} articles={snapshot.articles} words={snapshot.words} progress={snapshot.progress} onStart={startArticle} onLines={(items)=>startSession("sentence","场景短句",items,{limit:5})} onSave={async (article) => {
          const saved = await saveArticle(article).catch(async error=>{
            if(String(error).includes("文章已修改或删除")) await refresh().catch(()=>{});
            throw error;
          });
          try { await refresh(); setToast(`已保存「${saved.title}」及校对后的拼音。`); }
          catch { setToast("文章已保存，列表刷新失败，请重新打开应用。"); }
        }} onDelete={async (id, editVersion) => {
          try { await deleteArticle(id, editVersion); }
          catch (error) {
            if (String(error).includes("文章已修改或删除")) {
              await refresh().catch(()=>{});
              setToast("文章已修改或删除，本次未删除任何记录。请核对最新文章。");
            }
            throw error;
          }
          try { await refresh(); setToast("文章和练习进度已删除。"); }
          catch { setToast("文章已删除，列表刷新失败，请重新打开应用。"); }
        }} />}
        {page === "mistakes" && <MistakesPage retired={retired} mistakes={snapshot.mistakes} onReview={(items) => startSession("review", "错音复习", items)} />}
        {page === "stats" && <StatsPage onAssess={()=>openPage("assessment")} onTrain={train} snapshot={snapshot} />}
        {page==="library" && <LibraryPage onStart={(items,limit,starred)=>startSession("words",starred?"收藏练习":"我的生词",items,{limit})}/>}
        {page==="backup" && <BackupPage lock={libraryLock}/>}
      </>}</div>
    </main>{toast && <div className="toast" role="status">{toast}<button aria-label="关闭提示" onClick={() => setToast("")}>×</button></div>}
  </div></Collection.Provider>;
}
