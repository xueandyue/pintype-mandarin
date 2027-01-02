import {usePromptVoice} from "./usePromptVoice";
import {updatePreferences, usePreferences} from "./preferences";
import { useEffect, useMemo, useRef, useState } from "react";
import { contextWindow } from "./articles";
import { analyzePinyin } from "./pinyin";
import { reviewItems } from "./learning";
import { BOSSES, DIFFICULTIES, SCENES, createArena, enterText, finish, phase, preparePool, record, selectTarget, skipTarget, tick, usePower } from "./arcadeEngine";
import type { ArcadeMode, Arena, Difficulty, GameRecord, Power } from "./arcadeEngine";
import { damagedGameKeys, exportDamagedGames, retryDamagedGames, enqueueAttempts, enqueueRun, flushGames, loadGameRuns } from "./arcadeStorage";
import type { GameMode, Mistake, TrainingItem } from "./types";
import "./arcade.css";

const macKeyboard = typeof navigator !== "undefined" && navigator.platform.startsWith("Mac");

const names: Record<ArcadeMode, string> = { rain: "拼音雨", boss: "弱点 Boss", sprint: "极速冲刺" };
function BossArt({ chapter, angry, hit }: { chapter: number; angry?: boolean; hit?: boolean }) {
  return <svg className={`boss-art boss-${chapter} ${angry ? "angry" : ""} ${hit ? "hit" : ""}`} viewBox="0 0 240 190" role="img" aria-label={BOSSES[chapter]!.name}>
    <ellipse className="boss-shadow" cx="120" cy="173" rx="70" ry="10"/>
    {chapter === 0 ? <><path className="boss-wing" d="M70 104 15 48 29 120 67 136M170 104 225 48 211 120 173 136"/><path className="boss-body" d="M67 73 58 38 94 59Q120 42 146 59L182 38 173 73Q199 115 172 150Q120 177 68 150Q41 115 67 73Z"/><path className="boss-detail" d="m92 65 10-24 18 15 18-15 10 24"/></> : chapter === 1 ? <><path className="boss-wing" d="M46 89 17 96 13 147 60 151M194 89 223 96 227 147 180 151"/><path className="boss-body" d="m74 35 86 0 31 44-10 77-61 18-61-18-10-77Z"/><path className="boss-detail" d="m119 36-15 39 24 21-12 32 11 42M61 135l32-13M180 69l-29 15"/></> : <><path className="boss-wing" d="M65 107 15 83 31 131 72 141M175 107 225 83 209 131 168 141"/><path className="boss-body" d="M65 93Q60 28 120 29Q180 28 175 93L193 167 158 150 138 172 117 151 95 173 76 152 47 169Z"/><path className="boss-detail" d="M89 38Q119 16 151 40M100 20l8-12m24 8 8-11"/></>}
    <path className="boss-brow" d={angry ? "m76 88 30 12m28 0 30-12" : "m76 92 30-4m28 0 30 4"}/><ellipse className="boss-eye" cx="91" cy="108" rx="9" ry="12"/><ellipse className="boss-eye" cx="149" cy="108" rx="9" ry="12"/><path className="boss-mouth" d="M99 136q21 16 42 0"/><path className="boss-fangs" d="m103 138 6 11 6-7m10 0 6 7 6-11"/>
  </svg>;
}

export function Arcade({ onRefresh, mode: initialMode, items, mistakes, onExit, onActive, onReview }: { onRefresh:()=>Promise<void>; mode: Exclude<GameMode,"survival">; items: TrainingItem[]; mistakes: Mistake[]; onExit: () => void; onActive: (active: boolean) => void; onReview: (items: TrainingItem[]) => void }) {
  const mode: ArcadeMode = initialMode;
  const [screen, setScreen] = useState<"hub" | "countdown" | "playing" | "result">("hub");
  const [difficulty, setDifficulty] = useState<Difficulty>(() => { const saved = localStorage.getItem("pintype.arcade.difficulty"); return saved === "normal" || saved === "hard" ? saved : "easy"; }); const [chapter, setChapter] = useState(() => { const saved = Number(localStorage.getItem(`pintype.arcade.${initialMode}.chapter`)); const max = initialMode === "sprint" ? 1 : 3; return Number.isInteger(saved) && saved >= 0 && saved < max ? saved : 0; }); const [power, setPower] = useState<Power>("shield");
  const [countdown, setCountdown] = useState(3); const [view, setView] = useState<Arena | null>(null);
  const [runs, setRuns] = useState<GameRecord[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [saving, setSaving] = useState(false);
  const {sound} = usePreferences();
  const [previousBest, setPreviousBest] = useState(0);
  const gameRef = useRef<Arena | null>(null); const inputRef = useRef<HTMLInputElement>(null); const audioRef = useRef<AudioContext | null>(null); const composed = useRef(false);
  const ended = useRef(false); const queuedRun = useRef(false); const soundRef = useRef(sound); soundRef.current = sound;
  const errorRef = useRef(error); errorRef.current = error;
  const lifecycle = useRef({ onActive }); lifecycle.current = { onActive };
  const weakItems = useMemo(() => reviewItems(mistakes).filter((item) => item.streak < 3).map((item) => ({ id: `weak-${item.key}`, text: item.text, pinyin: item.expected, note: item.categories.join(" · "), focus: true, context: item.context })), [mistakes]);
  const pool = useMemo(() => preparePool([...items, ...weakItems], mode, chapter).filter((item) => mode !== "sprint" || item.text.length <= (difficulty === "easy" ? 2 : difficulty === "normal" ? 3 : 4)), [items, weakItems, mode, chapter, difficulty]);
  const uniquePoolSize = useMemo(() => new Set(pool.map((item) => item.text + String.fromCharCode(0) + item.pinyin)).size, [pool]);
  const unlock = (index: number) => index === 0 || runs.some((run) => run.mode === mode && run.chapter === index - 1 && run.won && run.completed);
  const best = (index: number, level = difficulty) => Math.max(0, ...runs.filter((run) => run.mode === mode && run.chapter === index && run.difficulty === level && run.completed).map((run) => run.score));
  const stars = (index: number) => Math.max(0, ...runs.filter((run) => run.mode === mode && run.chapter === index && run.difficulty === difficulty).map((run) => run.stars));
  const [damaged,setDamaged]=useState(0);
  const [recoveryNote,setRecoveryNote]=useState('');
  async function recover(retry:boolean) {
    setSaving(true);
    try {
      if(retry) {
        const count=await retryDamagedGames();
        setRecoveryNote(count ? `已恢复 ${count} 份记录。` : '记录仍无法识别，原文已保留，可导出检查。');
        if(count) {await load();await onRefresh();}
      } else {
        const path=await exportDamagedGames();
        if(path) setRecoveryNote('已导出：'+path);
      }
    } catch(e) {setRecoveryNote('处理失败，原记录已保留：'+String(e));}
    finally {setSaving(false);}
  }
  async function load() {
    setLoading(true); setError("");
    try { await flushGames(); setRuns(await loadGameRuns()); } catch (reason) { setError(`本地记录读取失败：${String(reason)}`); }
    finally { setDamaged(damagedGameKeys().length); setLoading(false); }
  }
  useEffect(() => { void load(); return () => { lifecycle.current.onActive(false); void audioRef.current?.close(); }; }, []);
  useEffect(() => { onActive(screen === "playing" || screen === "countdown" || (screen === "result" && (saving || !!error))); }, [screen, saving, error, onActive]);
  function beep(kind: "hit" | "power" = "hit") {
    if (!soundRef.current) return;
    try {
      const context = audioRef.current ?? (audioRef.current = new AudioContext()); void context.resume();
      const oscillator = context.createOscillator(); const gain = context.createGain();
      oscillator.type = "sine"; oscillator.frequency.setValueAtTime(kind === "hit" ? 660 : 330, context.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(kind === "hit" ? 990 : 660, context.currentTime + .12);
      gain.gain.setValueAtTime(.055, context.currentTime); gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + .18);
      oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + .19);
    } catch { /* Audio feedback is optional; visual feedback remains available. */ }
  }
  function cacheEvents(game: Arena) {
    enqueueAttempts(game.events); game.events = [];
    if (game.status === "ended" && !queuedRun.current) { enqueueRun(record(game)); queuedRun.current = true; }
  }
  async function saveAll() {
    setSaving(true); setError("");
    try { if (gameRef.current) cacheEvents(gameRef.current); await flushGames(); setRuns(await loadGameRuns()); await onRefresh(); }
    catch (reason) { setError(`记录尚未写入数据库，请重试：${String(reason)}`); }
    finally { setSaving(false); }
  }
  function publish() {
    const game = gameRef.current; if (!game) return;
    try {
      if (game.events.length) { cacheEvents(game); void flushGames().catch((reason) => { if (game.status === "playing") game.paused = true; setError(`保存暂时失败，已暂停：${String(reason)}`); }); }
    } catch (reason) { game.paused = true; setError(`本地暂存失败，请重试保存：${String(reason)}`); }
    setView({ ...game, drops: game.drops.map((drop) => ({ ...drop })), sparks: [...game.sparks] });
    if (game.status === "ended" && !ended.current) { ended.current = true; setScreen("result"); void saveAll(); }
  }
  useEffect(() => {
    if (screen !== "countdown") return;
    const timer = window.setTimeout(() => {
      if (countdown > 1) setCountdown(countdown - 1);
      else { gameRef.current = createArena(mode, difficulty, chapter, power, pool); ended.current = false; queuedRun.current = false; publish(); setScreen("playing"); }
    }, 1000);
    return () => clearTimeout(timer);
  }, [screen, countdown]);
  useEffect(() => {
    if (screen !== "playing") return;
    let frame = 0; let previous = performance.now(); let rendered = previous;
    const loop = (time: number) => {
      const game = gameRef.current; const delta = (time - previous) / 1000; previous = time;
      if (game) { if (delta > 1) game.paused = true; else tick(game, delta); if (time - rendered >= 33 || game.status === "ended") { publish(); rendered = time; } }
      frame = requestAnimationFrame(loop);
    };
    const pause = () => { if (gameRef.current?.status === "playing") { gameRef.current.paused = true; publish(); } };
    const hidden = () => { if (document.hidden) pause(); };
    if (document.hidden || !document.hasFocus()) pause();
    frame = requestAnimationFrame(loop); window.addEventListener("blur", pause); document.addEventListener("visibilitychange", hidden);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("blur", pause); document.removeEventListener("visibilitychange", hidden); };
  }, [screen]);
  useEffect(() => { if (screen === "playing" && !view?.paused) inputRef.current?.focus(); }, [screen, view?.paused, view?.target]);
  useEffect(() => {
    if (screen !== "playing") return;
    const shortcuts = (event: KeyboardEvent) => {
      const game = gameRef.current; if (!game || event.isComposing || composed.current || event.repeat) return;
      if (event.key === "Escape") { event.preventDefault(); if (!game.paused || !errorRef.current) game.paused = !game.paused; publish(); }
      else if (!game.paused && event.key === "Tab" && document.activeElement === inputRef.current) { event.preventDefault(); selectTarget(game); publish(); }
      else if (!game.paused && event.code === "Space" && (macKeyboard ? event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey : event.ctrlKey)) { event.preventDefault(); usePower(game); beep("power"); publish(); }
    };
    window.addEventListener("keydown", shortcuts); return () => window.removeEventListener("keydown", shortcuts);
  }, [screen]);
  function begin(nextChapter = chapter) { if (loading || saving || error || !unlock(nextChapter)) return; setPreviousBest(best(nextChapter)); setChapter(nextChapter); localStorage.setItem(`pintype.arcade.${initialMode}.chapter`, String(nextChapter)); setCountdown(3); setScreen("countdown"); beep("power"); }
  function change(text: string, submit = false) {
    const game = gameRef.current; if (!game) return;
    const hit = enterText(game, text, submit); if (hit) beep(); publish();
  }
  const chosen = view?.drops.find((drop) => drop.id === view.target);
  const voiceNotice=usePromptVoice(mode,screen==="playing" && !view?.paused ? chosen?.item : undefined,chosen?.id);
  const feedback = chosen ? analyzePinyin(chosen.item.pinyin, chosen.typed) : null;
  const result = view ? record(view) : null;
  const scene = SCENES[chapter]!; const boss = BOSSES[chapter]!;
  const theme = mode === "boss" ? boss.theme : scene.theme;
  const progress = view ? Math.min(100, view.elapsed / view.duration * 100) : 0;
  return <div className={`arcade arcade-${theme}`}>
    {screen === "hub" ? <>
      {damaged>0 && <section className="panel" role="status">
        <p>已隔离 {damaged} 份异常游戏记录，正常记录仍可保存。原文随备份保留。</p>
        <button className="text-link" disabled={saving||loading} onClick={()=>void recover(false)}>导出异常记录</button>
        <button className="text-link" disabled={saving||loading} onClick={()=>void recover(true)}>重新检查并恢复</button>
      </section>}
      {recoveryNote && <p role="status">{recoveryNote}</p>}
      <header className="arcade-intro"><div><span className="arcade-eyebrow">PINTYPE ARCADE / 离线游戏室</span><h1>{names[mode]}<span>{mode === "rain" ? "让每个词，都化作一道光。" : mode === "boss" ? "把你的弱项，变成致命一击。" : "一分钟，只和自己的纪录较量。"}</span></h1></div><button className="arcade-quiet" onClick={onExit}>返回学习</button></header>
      <section className="arcade-feature"><div className="arcade-feature-copy"><span className="arcade-pill">{mode === "rain" ? "120 秒 · 三段场景" : mode === "boss" ? "三位守关者 · 专项突破" : "60 秒 · 个人纪录"}</span><h2>{mode === "rain" ? "拼对，就消除。" : mode === "boss" ? "击中弱点，一击破防。" : "进入你的打字心流。"}</h2><p>{mode === "rain" ? "词语从夜空落下，输入完整拼音即刻消除。连击蓄能，让时间慢下来。" : mode === "boss" ? "在蓄力结束前拼出词语，向 Boss 发起攻击。血量越低，攻击越快。" : "完整正确的拼音会立即切换下一词。优先答准，再逐步提速。"}</p><div className="arcade-controls"><span><kbd>Tab</kbd> 切换目标</span><span><kbd>Esc</kbd> 暂停</span><span>完整拼音自动命中</span></div></div><div className="arcade-feature-art">{mode === "boss" ? <BossArt chapter={chapter}/> : <div className="orbit-display"><span className="orbit-word ow-one">星光</span><span className="orbit-word ow-two">成长</span><span className="orbit-word ow-three">梦想</span><div className="orb-core">拼</div><span className="orbit-caption">PERFECT +150</span></div>}</div></section>
      {mode !== "sprint" && <div className="chapter-map">{(mode === "rain" ? SCENES : BOSSES).map((item, index) => <button key={item.name} disabled={!unlock(index) || loading} className={`chapter-node ${chapter === index ? "selected" : ""}`} onClick={() => { setChapter(index); localStorage.setItem(`pintype.arcade.${initialMode}.chapter`, String(index)); }}><span className="chapter-number">{unlock(index) ? `0${index + 1}` : "锁定"}</span><strong>{item.name}</strong><small>{unlock(index) ? item.subtitle : "通过上一关解锁"}</small><span className="chapter-stars">{"★".repeat(stars(index))}{"☆".repeat(3 - stars(index))}</span></button>)}</div>}
      <div className="arcade-config"><div><h3>选择节奏</h3><div className="arcade-options">{(Object.keys(DIFFICULTIES) as Difficulty[]).map((key) => <button className={difficulty === key ? "selected" : ""} key={key} onClick={() => { setDifficulty(key); localStorage.setItem("pintype.arcade.difficulty", key); }}>{DIFFICULTIES[key].name}<small>{mode === "sprint" ? key === "easy" ? "1–2 字词" : key === "normal" ? "1–3 字词" : "1–4 字词" : key === "easy" ? "5 颗心 · 慢速" : key === "normal" ? "3 颗心 · 标准" : "3 颗心 · 快速"}</small></button>)}</div></div><div className="arcade-record"><span>本关 · {DIFFICULTIES[difficulty].name}最佳</span><strong>{best(chapter).toLocaleString()}</strong><small>不同难度分别记录</small></div></div>
      {mode === "boss" && <div className="power-picker"><strong>携带一个技能 · 每局一次</strong><button className={power === "shield" ? "selected" : ""} onClick={() => setPower("shield")}>◇ 护盾 <small>抵挡下一次攻击</small></button><button className={power === "slow" ? "selected" : ""} onClick={() => setPower("slow")}>◷ 减速 <small>6 秒喘息时间</small></button></div>}
      <div className="arcade-rules"><p>正确输入如 <b>cheng2 zhang3</b>，轻声输入 0 或 5 自动命中。输错可直接修改；按 Enter 查看纠错，错误会进入错音库。{mode !== "sprint" && "落底或 Boss 蓄力完成才扣生命。"}</p><p>{mode === "rain" ? "坚持两分钟、消除至少 8 个词且正确率达到 65% 即可通关。" : mode === "boss" ? "三分钟内击败 Boss 即可通关。" : "一分钟内尽量获得高分；没有生命惩罚，难度调整词语长度。"}首次正确额外 +50 分；正确率 85% 得两星，95% 且连击 5 得三星。</p></div>
      <footer className="arcade-launch"><label><input type="checkbox" checked={sound} onChange={e=>updatePreferences({sound:e.target.checked})}/> 轻音效</label><span>{uniquePoolSize} 个可练词语 · {pool.some((item) => item.focus) ? "个人错词抽中率已提高" : "学习数据共享"}</span><button className="arcade-primary" disabled={loading || saving || !!error || !pool.length} onClick={() => begin()}>{loading ? "读取本地进度…" : "开始挑战"} <b>→</b></button></footer>
    </> : screen === "countdown" ? <div className="arcade-countdown"><span>准备好你的键盘</span><strong key={countdown}>{countdown}</strong><h2>{mode === "boss" ? boss.name : names[mode]}</h2><p>输入完整拼音自动命中 · 不需要逐题按 Enter</p><button className="arcade-quiet" onClick={() => setScreen("hub")}>取消</button></div> : view && screen === "playing" ? <>
      <header className="arena-toolbar"><div><span className="arcade-eyebrow">{mode === "boss" ? boss.name : mode === "rain" ? scene.name : "极速冲刺"} / {DIFFICULTIES[difficulty].name}</span><strong>{mode === "sprint" ? "专注每一次正确输入" : phase(view).name}</strong></div><div className="arena-score"><span>得分</span><strong>{view.score.toLocaleString()}</strong></div><div className={`arena-combo ${view.combo >= 5 ? "hot" : ""}`}><span>连击</span><strong>×{view.combo}</strong></div><div className="arena-time">{Math.floor(Math.ceil(view.duration - view.elapsed) / 60)}:{String(Math.ceil(view.duration - view.elapsed) % 60).padStart(2, "0")}</div><button className="arcade-quiet" onClick={() => { gameRef.current!.paused = true; publish(); }}>暂停</button></header>
      <div className="arena-duration"><span style={{ width: `${progress}%` }}/></div>
      <div className={`arena-field ${mode === "boss" ? "boss-field" : ""} ${view.elapsed < view.slowUntil ? "time-slow" : ""} ${view.hitUntil > view.elapsed ? "impact" : ""}`}>
        <div className="arena-stars"/><div className="arena-horizon"/><div className="arena-landscape"/>
        {mode === "boss" && <div className="boss-stage"><div className="boss-title"><span>{boss.name}</span><b>{view.bossHp} / {view.bossMax}</b></div><div className="boss-life"><span style={{ width: `${view.bossHp / view.bossMax * 100}%` }}/></div><BossArt chapter={chapter} angry={view.bossHp < view.bossMax * .3} hit={view.hitUntil > view.elapsed}/><div className="boss-cast"><span>攻击蓄力</span><div><i style={{ width: `${(chosen?.y ?? 0) * 100}%` }}/></div></div>{view.hitUntil > view.elapsed && <div className="attack-beam"/>}</div>}
        {!view.paused && view.drops.map((drop) => <button aria-label={`目标 ${drop.item.text}`} onClick={() => { selectTarget(gameRef.current!, drop.id); publish(); inputRef.current?.focus(); }} key={drop.id} className={`falling-word ${drop.id === view.target ? "targeted" : ""} ${drop.y > .75 ? "danger" : ""} ${mode !== "rain" ? "fixed-word" : ""}`} style={{ left: `${17 + drop.lane * 33}%`, top: mode === "rain" ? `calc(18px + ${drop.y} * (100% - 178px))` : mode === "boss" ? "61%" : "40%" }}><small>{drop.id === view.target ? "当前目标" : "Tab 切换"}</small><strong>{drop.item.text}</strong><span>{drop.item.context ? contextWindow(drop.item.context,drop.item.text,18) : "◆"}</span></button>)}
        {view.sparks.map((spark) => <div className={`arcade-spark spark-${spark.kind}`} key={spark.id} style={{ left: `${17 + spark.lane * 33}%`, top: `${mode === "rain" ? 8 + spark.y * 68 : mode === "boss" ? 58 : 38}%` }}>{spark.text}</div>)}
        <div className="arena-floor"><div className={`player-ship ${view.shield ? "shielded" : ""}`}>◆</div><span role="status">{voiceNotice || (mode === "sprint" ? "保持专注，争取新纪录" : "守住这条防线")}</span><div className="arena-hearts" aria-label={`剩余 ${view.lives} 颗心`}>{mode !== "sprint" && "♥".repeat(view.lives) + "♡".repeat(view.maxLives - view.lives)}</div></div>
        {view.paused && <div className="arena-pause"><span>Ⅱ</span><h2>休息一下</h2><p>计时已停止，题目已隐藏。</p><button className="arcade-primary" disabled={!!error} onClick={() => { gameRef.current!.paused = false; publish(); }}>继续挑战</button><button className="arcade-quiet" onClick={() => { finish(gameRef.current!, false); publish(); }}>结束本局并保存</button></div>}
      </div>
      <div className="arena-input-panel"><div className="target-progress"><span>{view.paused ? "已暂停" : chosen ? `目标：${chosen.item.text}` : "下一波即将到来"}</span>{!view.paused && chosen?.item.pinyin.split(/\s+/).map((syllable, i) => { const complete = !!feedback && feedback.actual[i] !== undefined && analyzePinyin(syllable, feedback.actual[i]!).correct; return <b className={complete ? "complete" : ""} key={i}>{complete ? syllable : "···"}</b>; })}</div><div className="arcade-input-row"><input ref={inputRef} aria-label="游戏拼音输入" placeholder="数字声调可连写，例如 xing1guang1" value={view.paused ? "" : chosen?.typed ?? ""} disabled={view.paused || !chosen} autoComplete="off" autoCapitalize="none" spellCheck={false} onCompositionStart={() => { composed.current = true; }} onCompositionEnd={(e) => { composed.current = false; change(e.currentTarget.value); }} onChange={(e) => { if (composed.current) { const drop = gameRef.current?.drops.find((d) => d.id === gameRef.current?.target); if (drop) drop.typed = e.target.value; publish(); } else change(e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.repeat) { e.preventDefault(); change(e.currentTarget.value, true); } }}/>{mode === "sprint" && <button className="secondary-button" disabled={view.paused || !chosen} onClick={() => { skipTarget(gameRef.current!); publish(); inputRef.current?.focus(); }}>跳过此词</button>}{mode !== "sprint" && <button className="power-button" disabled={view.paused || (mode === "rain" ? view.charge < 100 : view.skillUsed)} onClick={() => { usePower(gameRef.current!); beep("power"); publish(); inputRef.current?.focus(); }}><strong>{mode === "rain" || power === "slow" ? "◷ 减速" : "◇ 护盾"}</strong><small>{mode === "rain" ? `能量 ${view.charge}%` : view.skillUsed ? "已使用" : "本局一次"}</small></button>}</div><div className="arena-hint" aria-live="polite">{view.paused ? "暂停中" : view.hintUntil > view.elapsed ? view.hint : mode === "sprint" ? "完整正确自动切题 · Enter 查看纠错" : `Tab 切换目标 · 点击技能或 ${macKeyboard ? "Shift" : "Ctrl"} + 空格释放 · Esc 暂停`}</div></div>
    </> : view && result ? <div className="arcade-result"><span className="arcade-eyebrow">{result.completed ? "挑战结算" : "本局提前结束 · 已作答记录仍保留"}</span><div className="result-stars">{"★".repeat(result.stars)}{"☆".repeat(3 - result.stars)}</div><h1>{view.won ? mode === "boss" ? `${boss.name} 已被击败` : "这一局，漂亮！" : result.completed ? "离突破，又近了一点" : "下次继续挑战"}</h1><p>{result.completed && result.score > previousBest ? previousBest ? `新纪录！超过原纪录 ${result.score - previousBest} 分` : "你的第一份个人纪录已诞生" : `本关同难度最佳：${Math.max(previousBest, result.completed ? result.score : 0)} 分`}</p><div className="result-metrics"><div><strong>{view.score}</strong><span>本局得分</span></div><div><strong>{view.hits}</strong><span>消除 / 命中</span></div><div><strong>{view.attempts ? Math.round(view.hits / view.attempts * 100) : 0}%</strong><span>答题正确率</span></div><div><strong>{view.toneTotal ? Math.round(view.toneCorrect / view.toneTotal * 100)+"%" : "—"}</strong><span>首答声调准确率</span></div><div><strong>{view.maxCombo}</strong><span>最高连击</span></div></div><p className="result-goal">{!result.completed ? "提前结束不计入纪录和关卡星级。" : mode === "rain" && !view.won ? "通关目标：坚持两分钟，消除 8 词且正确率达到 65%。" : previousBest >= view.score ? `再获得 ${previousBest - view.score + 1} 分，就能打破本关纪录。` : "下一局，试着把正确率和最高连击再提高一点。"}</p>
      {view.mistakes.length > 0 && <div className="result-review"><h3>下次先练这几个词</h3>{[...view.mistakes].sort((a, b) => b.count - a.count).slice(0, 3).map((item) => <div key={`${item.text}:${item.pinyin}`}><strong>{item.text}</strong><span>{item.pinyin}</span><small>错过 {item.count} 次</small></div>)}<p>错词已记入错音库。同一目标纠正后仍可得分，学习统计只计首答。</p><button className="secondary-button" disabled={saving || !!error} onClick={() => onReview(view.mistakes.map((item, index) => ({ id: `round-mistake-${index}`, text: item.text, pinyin: item.pinyin, note: "本局错词", context: item.context })))}>复习本局错词</button></div>}
      <div className="result-actions"><button className="arcade-quiet" disabled={saving || !!error} onClick={() => { setScreen("hub"); gameRef.current = null; }}>返回游戏室</button><button className="arcade-primary" disabled={saving || !!error} onClick={() => begin()}>再来一局 →</button>{view.won && mode !== "sprint" && chapter < 2 && <button className="arcade-primary next-chapter" disabled={saving || !!error} onClick={() => begin(chapter + 1)}>下一关 →</button>}</div><p className="save-note">{saving ? "正在保存本地记录…" : error ? "请重试保存后继续" : "学习记录与对局成绩已保存到本机"}</p>
    </div> : null}
    {error && <div className="arcade-error" role="alert"><span>{error}</span><button disabled={saving} onClick={() => void (gameRef.current ? saveAll() : load())}>重试保存 / 读取</button></div>}
  </div>;
}
