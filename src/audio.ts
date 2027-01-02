import {preferences} from "./preferences";
import { pronunciationUrl } from './storage';
import type { TrainingItem } from './types';
// Keep regional voice consent local to this running app, outside transferable backups.
export let regionalVoice = "";
export function selectRegionalVoice(uri: string) { regionalVoice = uri; }

export function localMandarinVoice(voices: SpeechSynthesisVoice[], fallback = regionalVoice) {
  const local = voices.filter(v => v.localService);
  return local.find(v => /^zh[-_](Hans[-_])?CN$/i.test(v.lang))
    ?? local.find(v => /^(zh[-_]Hans|cmn([-_]Hans)?([-_]CN)?)$/i.test(v.lang))
    ?? local.find(v => !!fallback && v.voiceURI === fallback && /^zh[-_](Hant[-_])?TW$/i.test(v.lang));
}
export const mutedMessage = "发音音量为零，请在设置中调高音量";
let generation = 0;
let automaticTicket: number | undefined;

// Only stop a preference-driven cue. A replay may have taken its place.
export function stopAutomaticPronunciation() {
  if (automaticTicket === generation) stopPronunciation();
}
let active: HTMLAudioElement | undefined;
let cancelPending: (() => void) | undefined;
export const audioKey = (item: TrainingItem) => 'word-' + Array.from(item.text).map(c => c.codePointAt(0)!.toString(16)).join('-') + '-' + item.pinyin.replaceAll('ü', 'v').replace(/[^a-z0-9]+/gi, '-');
export async function localAudio(item: TrainingItem) {
  return await pronunciationUrl(audioKey(item)) ?? (item.audioId ? await pronunciationUrl(item.audioId) : null);
}
export function stopPronunciation() { generation++; cancelPending?.(); cancelPending = undefined; active?.pause(); active = undefined; window.speechSynthesis?.cancel(); }
class UnsupportedRecording extends Error {}

function playbackError(audio: HTMLAudioElement, error?: DOMException) {
  // MediaError 3 = decoding failed, 4 = unsupported source.
  if (audio.error?.code === 3 || audio.error?.code === 4 || error?.name === 'NotSupportedError') {
    return new UnsupportedRecording("本机无法解码此录音。原文件已保留，请在录音管理中换用可播放的格式。");
  }
  return new Error("本地录音无法播放，请检查文件和播放权限。");
}

async function playRecording(source: string, speed: number, volume:number) {
  const audio = new Audio(source+"?v="+Date.now()); active = audio;
  audio.volume=volume;
  audio.playbackRate=speed;
  audio.preservesPitch=true;
  await new Promise<void>((resolve, reject) => {
    let settled=false;
    const timeout = () => finish(new Error('录音播放超时'));
    let timer = window.setTimeout(timeout, 90000);
    const finish = (error?: Error) => {
      if(settled) return;
      settled=true;
      window.clearTimeout(timer);
      audio.onloadedmetadata = audio.onended = audio.onerror = null;
      active = cancelPending = undefined;
      audio.pause();
      error ? reject(error) : resolve();
    };
    audio.onloadedmetadata = () => {
      // Some recordings lack a finite duration. Allow the full 60-second import limit.
      const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 60;
      const playbackMs = Math.ceil(duration * 1000 / audio.playbackRate);
      window.clearTimeout(timer);
      timer = window.setTimeout(timeout, Math.max(90000, playbackMs + 15000));
    };
    cancelPending = () => finish(new Error('播放已取消'));
    audio.onended = () => finish(); audio.onerror = () => finish(playbackError(audio));
    void audio.play().catch(error => finish(playbackError(audio, error)));
  });
}

type PlaybackOptions = { automatic?: boolean; single?: boolean };
export async function playPronunciation(item: TrainingItem, speed=1, {automatic,single}:PlaybackOptions={}): Promise<string> {
  stopPronunciation();
  const ticket = generation;
  if (automatic) automaticTicket = ticket;
  try {
    return await playSequence(item, speed, ticket, single);
  } finally {
    if (automaticTicket === ticket) automaticTicket = undefined;
  }
}

async function playSequence(item: TrainingItem, speed: number, ticket: number, single=false) {
  const settings=preferences();
  if(!settings.volume) throw new Error(mutedMessage);
  const source = item.onlyRecorded || settings.source==="recording" ? await localAudio(item) : null;
  let result="";
  // A scripted sequence controls its own order and number of repetitions.
  const repeats=single ? 1 : settings.repeats;
  for(let i=0;i<repeats;i++){
    if(i) {
      await new Promise(resolve=>window.setTimeout(resolve,350));
      if(ticket!==generation) throw new Error("播放已取消");
      // A background window can observe the new value before its storage event runs.
      if(!preferences().volume) throw new Error(mutedMessage);
    }
    result=await playOnce(item,source,ticket,speed*settings.speed,settings.volume/100);
    if(ticket!==generation) throw new Error("播放已取消");
  }
  return result;
}

// Prefer a pause in the second half of a chunk. Keep a short tail with the final
// punctuation and split on code points so supplementary Han characters stay intact.
function* speechChunks(text:string) {
  const chars=Array.from(text);
  let start=0;
  while(chars.length-start>120) {
    let end=Math.min(start+120,chars.length-20);
    for(let i=end;i>=start+60;i--) {
      if(/[。！？；，、：,.!?;:\s]/u.test(chars[i-1])) {end=i;break;}
    }
    yield chars.slice(start,end).join("");
    start=end;
  }
  yield chars.slice(start).join("");
}

async function playOnce(item:TrainingItem,source:string|null,ticket:number,speed:number,volume:number) {
  if (ticket !== generation) throw new Error('播放已取消');
  if (source) {
    try {
      await playRecording(source, speed, volume);
      return '本地录音';
    } catch (error) {
      if (ticket !== generation) throw new Error('播放已取消');
      if (!(error instanceof UnsupportedRecording) || item.onlyRecorded) throw error;
    }
  }
  if(item.onlyRecorded) throw new Error("找不到本地示范录音，请返回检查资源。");
  const synth = window.speechSynthesis;
  if (!synth) throw new Error('此设备不支持本地合成语音');
  if (!synth.getVoices().length) await new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timer); synth.removeEventListener('voiceschanged', finish); resolve(); };
    const timer = window.setTimeout(finish, 1200); synth.addEventListener('voiceschanged', finish);
  });
  if (ticket !== generation) throw new Error('播放已取消');
  const voice = localMandarinVoice(synth.getVoices());
  if (!voice) throw new Error('未找到本机中文语音。请下载普通话语音、添加录音，或到「听音与跟读」选择可用的地区语音。');
  await new Promise(resolve => window.setTimeout(resolve, 80));
  const text=item.context?.replace("【"+item.text+"】",item.text) ?? item.sentence ?? item.text;
  for(const chunk of speechChunks(text)) {
    if(ticket!==generation) throw new Error('播放已取消');
    if(!preferences().volume) throw new Error(mutedMessage);
    await speakChunk(synth,voice,chunk,0.86*speed,volume,ticket);
  }
  return source ? '录音无法解码，已使用本机合成语音（仅供参考）' : '本机合成语音（仅供参考）';
}

function speakChunk(synth:SpeechSynthesis,voice:SpeechSynthesisVoice,text:string,rate:number,volume:number,ticket:number) {
  return new Promise<void>((resolve, reject) => {
    const speech = new SpeechSynthesisUtterance(text);
    // Allow two characters per second at normal speed plus startup and pauses.
    const timeoutMs=Math.max(60000,15000+Math.ceil(Array.from(text).length*500/rate));
    const timer = window.setTimeout(() => { finish(new Error('语音播放超时，请重试')); synth.cancel(); }, timeoutMs);
    let settled=false;
    const finish = (error?: Error) => {
      if(settled) return;
      settled=true;
      window.clearTimeout(timer);
      speech.onend = speech.onerror = null;
      cancelPending = undefined;
      error ? reject(error) : resolve();
    };
    cancelPending = () => finish(new Error('播放已取消'));
    speech.volume=volume; speech.voice = voice; speech.lang = voice.lang; speech.rate = rate;
    speech.onend = () => finish();
    speech.onerror = (event) => {
      if (ticket !== generation || event.error === 'canceled' || event.error === 'interrupted') finish(new Error('播放已取消'));
      else finish(new Error('本机合成语音播放失败'));
    };
    try { synth.speak(speech); } catch { finish(new Error('本机合成语音播放失败')); }
  });
}
