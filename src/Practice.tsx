import { PracticeSettings } from "./Settings";
import {setMode,usePreferences} from "./preferences";
import {usePlaybackMessage} from "./usePromptVoice";
import { promptContext } from "./outcomes";
import { Collection, Star } from "./Favorites";
import { inputStatus, readingUnits, spelling } from "./pinyin";
import { marked } from "./flow";
import { PaperReport, type Drill } from "./CoachPages";
import { guides, topics, writtenReport } from "./coach";
import { mutedMessage, playPronunciation, stopAutomaticPronunciation, stopPronunciation } from "./audio";
import { SpeakingPractice } from "./SpeakingPractice";
import { useContext, useEffect, useRef, useState } from "react";
import type { Session } from "./App";

const mutedHint="发音已静音，可在练习设置中调高音量。";

export function Practice({ session, saving, onSilent, onChoice, onTrain, onChange, onSubmit, onAdvance, onExit, onReplay, onMistakes, onPause, onSkip, onSkipFree, onRetry }: {
  session: Session; onChoice:(value:string)=>void; onTrain:Drill; saving: boolean; onSilent:()=>void; onChange: (text: string) => void; onSubmit: () => void; onAdvance: () => void;
  onExit: () => void; onReplay: () => void; onMistakes: () => void; onPause: () => void; onSkip: () => void; onSkipFree: () => void; onRetry: () => void;
}) {
  const {snapshot}=useContext(Collection);
  const item = session.items[session.index]!; const isGame = ["sprint", "survival", "boss"].includes(session.mode);
  const inputRef = useRef<HTMLInputElement>(null); const replayRef = useRef<HTMLButtonElement>(null);
  const choicesRef=useRef<HTMLDivElement>(null);
  const [partial,setPartial] = useState(false);
  const [settingsOpen,setSettingsOpen]=useState(false);
  const savedSelection=useRef<Parameters<HTMLInputElement["setSelectionRange"]> | null>(null);
  useEffect(()=>{
    // The modal must have unmounted before its background can receive focus.
    if(settingsOpen || partial || saving || session.paused) return;
    if(session.done) {
      replayRef.current?.focus();
      return;
    }
    const input=inputRef.current;
    input?.focus();
    if(input && savedSelection.current) input.setSelectionRange(...savedSelection.current);
    savedSelection.current=null;
  },[settingsOpen,session.index,session.feedback,session.done,session.paused,saving,partial]);
  const [recording, setRecording] = useState(false);
  const [heard, setHeard] = useState(false); const [playing, setPlaying] = useState(false);
  const prefs=usePreferences();
  const [playbackStatus, setAudioStatus] = usePlaybackMessage(prefs.volume,mutedHint);
  const [playbackError, setAudioError] = useState('');
  const alive = useRef(true);
  const playback = useRef(0);
  const autoTimer = useRef<number | undefined>(undefined);
  useEffect(() => { alive.current = true; return () => { alive.current = false; playback.current++; stopPronunciation(); }; }, []);
  useEffect(() => { if (session.done || session.paused) { stopPronunciation(); setPlaying(false); } }, [session.done, session.paused]);
  const listening = session.mode === 'listening' || item.kind === 'listening' || !!item.choices; const hidden = listening && !session.feedback;
  // Mute is a current setting, not a playback failure. Keep any real error underneath.
  const audioError=hidden && !heard && prefs.volume===0 ? mutedMessage : playbackError;
  const audioStatus=playbackStatus || (hidden && !heard ? "点击右上角「听发音」播放读音，听完后再作答" : "");
  const mode=session.contrast?"contrast":session.mode==="assessment"?"listening":session.mode;
  const automatic=prefs.auto && prefs.modes[mode];
  const canSpeak=!session.paper || listening;
  const stopped=session.done || session.paused || partial;
  const blocked = saving || (hidden && (!heard || playing || !!audioError));
  // Keep the listening gate for keyboard answers, including during replay.
  useEffect(() => {
    const choices = item.choices;
    if (settingsOpen || !choices || blocked || session.feedback || session.done || session.paused || partial) return;
    const choose = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable]')) return;
      const answer = choices[Number(event.key) - 1];
      if (answer) { event.preventDefault(); onChoice(answer); }
    };
    window.addEventListener('keydown', choose);
    return () => window.removeEventListener('keydown', choose);
  }, [settingsOpen, item.choices, blocked, session.feedback, session.done, session.paused, partial, onChoice]);
  const play = async (speed=1,automaticCue=false) => {
    // A muted optional cue must not prevent advancing. Listening still requires successful playback.
    if(prefs.volume===0) {
      if(hidden) setHeard(false);
      else setAudioError("");
      setAudioStatus(hidden || automaticCue ? "" : mutedHint);
      return;
    }
    window.clearTimeout(autoTimer.current);
    const ticket=++playback.current;
    if(hidden) setHeard(false);
    setPlaying(true);
    setAudioError('');
    setAudioStatus('正在播放…');
    try {
      const source=await playPronunciation(item,speed,{automatic:automaticCue});
      if(!alive.current || playback.current!==ticket) return;
      setHeard(true);
      setAudioStatus(source);
      if(hidden || !automaticCue) inputRef.current?.focus();
    } catch(error) {
      if(!alive.current || playback.current!==ticket) return;
      const message=error instanceof Error ? error.message : String(error);
      if(message==='播放已取消') setAudioStatus('播放已停止，可重新点击「听发音」');
      else {setAudioStatus('');setAudioError(message===mutedMessage ? "" : message);}
    } finally {
      if(alive.current && playback.current===ticket) setPlaying(false);
    }
  };
  const cancel=()=>{
    window.clearTimeout(autoTimer.current);
    playback.current++;
    stopPronunciation();
    setPlaying(false);
    setAudioStatus("");
  };
  const openSettings=()=>{
    const input=inputRef.current;
    savedSelection.current=input && !input.readOnly
      ? [input.selectionStart,input.selectionEnd,input.selectionDirection ?? "none"] : null;
    cancel();
    setSettingsOpen(true);
  };
  const retry = () => {
    // The feedback panel unmounts on retry. Clear its busy flag in the same
    // render so the new question can schedule its cue before effect cleanup.
    setRecording(false);
    // The same component stays mounted. A replay on the feedback screen
    // must not unlock the next listening attempt, even if it finishes late.
    if(listening) {
      playback.current++;
      stopPronunciation();
      setPlaying(false);
      setHeard(false);
      setAudioError('');
      setAudioStatus('');
    }
    onRetry();
  };
  const feedback=session.feedback;
  const autoRead=feedback ? !session.paper && automatic && (feedback.correct ? prefs.correct : prefs.wrong)
    : session.paper ? hidden : automatic;
  const optionalCueOff=!hidden && (!autoRead || prefs.volume===0);
  useEffect(()=>{
    // A previous failure no longer applies once the user disables the optional cue.
    if(optionalCueOff) setAudioError("");
    if(!autoRead || optionalCueOff) {
      window.clearTimeout(autoTimer.current);
      stopAutomaticPronunciation();
    }
  },[autoRead,optionalCueOff]);
  useEffect(()=>{
    if(stopped) return;
    cancel();
    setAudioError("");
    if(hidden) setHeard(false);
    if(session.mode==="listening" && !feedback) window.scrollTo(0,0);
    if(!autoRead || !canSpeak || settingsOpen || recording || prefs.volume===0) return;
    autoTimer.current=window.setTimeout(()=>void play(1,true),0);
    return ()=>window.clearTimeout(autoTimer.current);
    // The parent remounts this component on each question. Only a phase
    // transition or retry should trigger speech, never a keystroke.
  },[feedback,hidden,stopped]);
  useEffect(()=>{
    if(stopped || recording || settingsOpen || !canSpeak || prefs.shortcut==="off")return;
    const key=(e:KeyboardEvent)=>{
      if(e.key!==prefs.shortcut || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)return;
      e.preventDefault();
      if(!e.repeat) void play();
    };
    window.addEventListener("keydown",key);
    return ()=>window.removeEventListener("keydown",key);
  });
  // Each question has its own Practice instance. Keep the clip available after recording stops.
  const manualAdvance=useRef(false);
  const advanceRef=useRef(onAdvance);
  advanceRef.current=onAdvance;
  useEffect(()=>{
    if(manualAdvance.current || !prefs.next || !feedback?.correct || session.paper || isGame || saving || stopped ||
      settingsOpen || playing || recording || (audioError && !optionalCueOff))return;
    const timer=window.setTimeout(()=>{
      if(!manualAdvance.current) advanceRef.current();
    },prefs.delay*1000);
    return ()=>window.clearTimeout(timer);
  },[prefs.next,prefs.delay,feedback,session.paper,isGame,saving,stopped,settingsOpen,playing,recording,audioError,optionalCueOff]);
  const status = prefs.live && session.live && !session.feedback && session.typed.trim() ? inputStatus(item.pinyin, session.typed,session.plain) : null;
  const units = session.feedback ? readingUnits(item.text,session.feedback.expected) : null;
  const correction = session.feedback?.tags.map(tag=>topics.findIndex(t=>tag.includes(t))).find(i=>i>=0 && i<8);
  if (partial && session.paper) return <><PaperReport paper={writtenReport(session.paper)} onTrain={onTrain}/><button className="secondary-button" onClick={()=>setPartial(false)}>继续听写</button> <button className="primary-button" onClick={onExit}>保存进度并返回</button></>;
  const reminders = [
    session.plain && "无声调全拼不计声调成绩，ü 可用 v。",
    !session.plain && prefs.tones && "数字声调和声调符号均可连写，如 zhong1guo2 或 zhōngguó；轻声用 0 或 5，儿化在声调数字前加 r，如 huir4。",
    session.articleKey && "提交或跳过即保存进度，错题可在本轮结束后重练。",
    session.rematch && "本轮仅巩固错题，不计入每日目标和首答正确率。"
  ].filter(Boolean).join(" ");
  const nextLabel = session.pendingEnd || (!isGame && session.index === session.items.length - 1) ? "查看结果" : "下一题";
  return <div className="practice-view">{settingsOpen && <PracticeSettings close={()=>setSettingsOpen(false)}/>}<div className="practice-top"><button className="back-button" disabled={saving} onClick={onExit}>← 返回</button><span className="practice-label">{session.title}{session.live && (session.plain?" · 无声调全拼":" · 带声调")}</span>{!session.done && <span className="practice-count">{isGame ? `第 ${session.completed + (session.feedback ? 0 : 1)} 题` : `${session.index + 1} / ${session.items.length}`}</span>}</div>
    {isGame && !session.done && <div className="game-hud">{session.mode === "sprint" && <div className={`hud-box timer-box ${session.seconds < 10 ? "urgent" : ""}`}><span>剩余时间</span><strong>{String(Math.floor(session.seconds / 60)).padStart(2, "0")}:{String(session.seconds % 60).padStart(2, "0")}</strong></div>}{session.mode === "survival" && <div className="hud-box"><span>剩余生命</span><strong className="hearts">{"♥".repeat(session.lives)}{"♡".repeat(3 - session.lives)}</strong></div>}{session.mode === "boss" && <div className="boss-health"><div className="boss-info"><span>{session.topic} Boss</span><strong>{session.bossHp}%</strong></div><div className="boss-track"><span style={{ width: `${session.bossHp}%` }}/></div><small>答对一题减少 10 点生命</small></div>}<div className="hud-box"><span>当前连击</span><strong>× {session.combo}</strong></div><div className="hud-box"><span>本局得分</span><strong>{session.score}</strong></div><button className="secondary-button" disabled={saving || session.pendingEnd} onClick={onPause}>{session.paused ? "继续" : "暂停"}</button></div>}
    {session.done && session.paper ? <><PaperReport paper={session.paper} papers={snapshot.papers} onTrain={onTrain}/><button className="primary-button" onClick={onExit}>返回测评记录</button></> : session.done ? <div className="practice-end panel"><span className="section-kicker">{session.rematch?"错题巩固 · 不计入首答和每日目标":"本轮结果"}</span><h1>{!session.completed ? "本轮未答题" : session.mode === "boss" && session.bossHp === 0 ? "挑战成功！" : "练习结束"}</h1><p>{session.completed ? `完成 ${session.completed} 道题，答对 ${session.correctCount} 道。` : "准备好后可以再练一轮。"}{session.errors.length > 0 ? ` ${session.errors.length} 次错误已记录，可到错音库复习。` : session.completed ? " 本轮全部答对！" : ""}</p>
      <div className="end-stats"><div><strong>{session.completed ? Math.round(session.correctCount / session.completed * 100) + "%" : "—"}</strong><span>{session.rematch?"本轮重练正确率":"拼音首答正确率"}</span></div><div><strong>{session.maxCombo}</strong><span>最高连击</span></div>{!session.rematch&&<div><strong>{session.score}</strong><span>本轮得分</span></div>}</div>
      {session.errors.length > 0 && <div className="end-errors"><h3>本轮易错词</h3>{[...new Map(session.errors.map((error) => [`${error.text}\t${error.expected}`, error])).values()].map((error) => <div key={`${error.text}\t${error.expected}`}><strong>{error.text}</strong><span className="typed-error">{error.typed||"跳过"}</span><span>→</span><span className="word-pinyin">{error.expected}</span></div>)}</div>}
      <div className="button-row"><button ref={session.mode==="daily"&&!session.errors.length?replayRef:undefined} className="secondary-button" disabled={saving} onClick={onAdvance}>完成并返回</button>{session.mode!=="daily" && <button ref={session.errors.length?undefined:replayRef} className={session.errors.length?"secondary-button":"primary-button"} disabled={saving} onClick={onReplay}>再练一轮 →</button>}
      {!!session.errors.length && <button ref={replayRef} className="primary-button" disabled={saving} onClick={onMistakes}>只练错题 · 带声调 →</button>}</div>{saving && <p role="status">正在保存最后一题…</p>}
    </div> : session.paused ? <div className="empty-state panel"><h2>已暂停</h2><p>题目已隐藏，准备好后继续。</p><button className="primary-button" onClick={onPause}>继续练习</button></div> : <>
      {!isGame && <div className="practice-progress"><span style={{ width: `${(session.index + Number(!!session.feedback)) / session.items.length * 100}%` }}/></div>}
      <section className="practice-card panel"><div className="question-meta"><span className="question-tag">{hidden ? "听完整读音后作答" : session.paper ? "独立作答 · 文字题" : session.mode==="daily" ? item.skill : item.note || (session.mode === "article" ? "按文章顺序练习" : "听清声韵调")}</span>{!session.paper && session.feedback && <Star item={{text:item.text,pinyin:item.pinyin,context:promptContext(item)}}/>}<div className="voice-actions">{canSpeak && <button className="sound-button" title={prefs.shortcut==="off"?"播放发音":"播放发音 · "+prefs.shortcut} disabled={recording} onClick={() => { if(playing) stopPronunciation(); else void play(); }}>{playing ? '停止播放' : <>◖)) {item.sentence || item.context ? "听语境" : heard?"再听一次":"听发音"}</>}</button>}
        {!session.paper && <><label><input type="checkbox" checked={automatic} disabled={recording || !prefs.auto} onChange={e=>{
          setMode(mode,e.target.checked);
          (inputRef.current ?? choicesRef.current)?.focus({preventScroll:true});
        }}/>自动发音{!prefs.auto && "（全局已关闭）"}</label>
        <button className="pref-gear" type="button" aria-label="练习设置" title="练习设置" disabled={recording} onClick={openSettings}>⚙</button></>}
        </div></div>
        {!hidden && session.mode!=="sentence" && item.sentence && <div className="sentence-context"><span>当前原句</span><p>{item.sentence.slice(0, item.start)}<mark>{item.sentence.slice(item.start, item.end)}</mark>{item.sentence.slice(item.end)}</p></div>}
        {!hidden && item.context && <p className="character-context">请填写「{item.context}」中{item.context==="哩哩啦啦" && item.text==="哩"?"第一个":""}「{item.text}」的读音</p>}
        <div className={item.text.length>5 && !hidden ? "question-word sentence-word" : "question-word"}>{session.mode==="sentence" ? item.sentence : session.paper && session.feedback ? "已作答" : hidden ? (item.choices?"听音选择":"听音填写拼音") : item.text}</div><p role="status" className={audioError ? "audio-error" : undefined}>{audioError ? `语音播放失败：${audioError}。${!listening ? "可重试或继续作答。" : session.paper ? "可重试或保留进度稍后继续，本题暂不计分。" : session.mode==="daily" ? "可重试、跳过或切换看词拼写。" : "可重试或跳过本题，不计成绩。"}` : audioStatus}</p>{hidden && !session.paper && <button className="text-link" disabled={playing || recording} onClick={()=>void play(0.75)}>慢速听 · 0.75×</button>}{hidden && session.paper && <button className="text-link" disabled={saving} onClick={()=>{stopPronunciation();setPartial(true);}}>先看 40 道文字题报告</button>}{hidden && session.mode==="daily" && <button disabled={saving} className="text-link" onClick={onSilent}>{session.retrying && (session.index+1===session.items.length ? "结束重试，查看结果" : "结束重试，")}{(!session.retrying || session.index+1<session.items.length) && "本轮剩余听音改为看词拼写"}</button>}<p className="question-translation">{session.plain ? (session.mode==="sentence"?"整句连写，无需标点。":"")+"只输入字母，如 zhongguo 或 zhong guo。" : session.mode==="sentence" ? "整句输入 · 共 "+item.pinyin.split(" ").length+" 个音节，数字声调可连写，「一」「不」用本调，无需标点" : session.mode==="listening" && item.text.length>2 ? "整句输入 · "+item.pinyin.split(" ").length+" 个音节，按本调填写，无需标点" : item.choices ? (session.feedback?"对照读音，再试着跟读":"选择听到的拼音") : session.mode === "article" ? "填写高亮词语的拼音，数字声调可连写" : "数字声调可连写，如 zhong1guo2，也可用空格分开"}</p>
        {item.choices && !session.feedback ? <div className="pair-grid" ref={choicesRef} tabIndex={-1}>{item.choices.map((c,i)=><button className="score-cell" key={c} disabled={blocked} onClick={()=>onChoice(c)}><kbd>{i+1}</kbd> <b>{c}</b></button>)}</div> : <div className={`answer-field ${session.feedback && !session.paper ? session.feedback.correct ? "answer-correct" : "answer-wrong" : ""}`}><label className="input-prefix" htmlFor="pinyin-answer">拼音</label><input id="pinyin-answer" ref={inputRef} value={session.typed} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.repeat) { e.preventDefault(); if (!blocked) session.feedback ? onAdvance() : onSubmit(); } }} readOnly={!!session.feedback || blocked} autoComplete="off" spellCheck={false} placeholder={session.plain?"输入无声调全拼":"在这里输入拼音"}/><span className="input-hint">↵</span></div>}
        {status && <div className={"typing-live"+(status.wrong?" off":"")} role="status">
          <strong>{status.done} / {status.total} 音节</strong>
          <span>{status.wrong ? (status.done===status.total?"有多余输入，请检查末尾。":"请检查第 "+(status.done+1)+" 个音节，提交前可退格修改。") :
            status.needsTone ? (prefs.tones?"请补上声调数字。":"继续输入。") : status.done===status.total ? "拼写完整，按 Enter 提交。" : "当前拼写匹配，继续输入。"}</span>
        </div>}
        {session.feedback && session.paper ? <p role="status" className="coach-saved">答案已保存，完成测评后统一查看结果。</p> : session.feedback && <div className={`feedback-box ${session.feedback.correct ? "feedback-good" : "feedback-bad"}`} role="status"><div className="feedback-heading"><strong>{session.feedback.correct ? "回答正确" : "看清差别，继续练习"}</strong><span>{session.feedback.correct ? session.rematch || session.retrying ? "重练正确 · 不计首答" : `+${session.earned}` : "已加入错音库"}</span></div>{session.feedback.correct ? <p>标准读音　{marked(item.pinyin)}{session.mode === "review" && !session.rematch && " · 仅跨日到期首答推进复习阶段。"}</p> : <><div className="correct-line">正确答案 <strong>{session.plain?spelling(item.pinyin)+" · "+marked(item.pinyin):item.pinyin}</strong></div><div className="feedback-tags">{session.feedback.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>{session.feedback.diffs.map((diff) => <div className="diff-line" key={diff.index}><span>第 {diff.index + 1} 音节{units?.[diff.index] ? " · "+units[diff.index] : ""}</span><span className="typed-error">你的输入：{diff.actual}</span><span className="correct-reading">正确：{session.plain?spelling(diff.expected):diff.expected}</span></div>)}</>}</div>}
        {session.feedback && !session.paper && correction !== undefined && <p className="coach-saved">{guides[correction]}</p>}
        {session.feedback && !session.paper && <SpeakingPractice onRecordStart={()=>{manualAdvance.current=true;}} items={[item]} disabled={playing} onRecordingChange={setRecording} key={`${session.id}-${session.index}-${session.retrying}`} />}
        <div className="practice-foot"><span>{item.choices && !session.feedback ? "听完后按 1、2 或点击选项" : <><kbd>Enter</kbd> {saving ? "正在保存…" : session.feedback ? nextLabel : "提交答案"}</>}</span><div className="button-row">{!session.feedback && listening && audioError && !session.paper && <button className="secondary-button" disabled={saving} onClick={() => { stopPronunciation(); onSkipFree(); }}>语音异常 · 跳过本题（不计成绩）</button>}{hidden && audioError && session.paper ? <button className="secondary-button" disabled={saving} onClick={onExit}>保留进度，稍后继续</button> : !session.feedback && !(hidden && audioError) && <button className="secondary-button" disabled={blocked} onClick={() => { stopPronunciation(); onSkip(); }}>{session.paper ? "不会，跳过本题" : "不会，查看答案"}</button>}{session.feedback && !session.paper && !session.feedback.correct && <button className="secondary-button" disabled={saving} onClick={retry}>再试一次</button>}{(!item.choices || session.feedback) && <button className="primary-button" disabled={blocked || (!session.feedback && !session.typed.trim())} onClick={session.feedback ? onAdvance : onSubmit}>{saving ? "正在保存…" : session.feedback ? nextLabel : "确认答案"} →</button>}</div></div>
      </section>{reminders && <div className="practice-reminder">{reminders}</div>}
    </>}
  </div>;
}
