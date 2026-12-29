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
let generation = 0;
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

async function playRecording(source: string, speed: number) {
  const audio = new Audio(source+"?v="+Date.now()); active = audio;
  audio.playbackRate=speed;
  audio.preservesPitch=true;
  await new Promise<void>((resolve, reject) => {
    let settled=false;
    const timer = window.setTimeout(() => finish(new Error('录音播放超时')), 90000);
    const finish = (error?: Error) => { if(settled) return; settled=true; clearTimeout(timer); active=undefined; audio.onended = null; audio.onerror = null; cancelPending = undefined; audio.pause(); error ? reject(error) : resolve(); };
    cancelPending = () => finish(new Error('播放已取消'));
    audio.onended = () => finish(); audio.onerror = () => finish(playbackError(audio));
    void audio.play().catch(error => finish(playbackError(audio, error)));
  });
}

export async function playPronunciation(item: TrainingItem, speed=1): Promise<string> {
  stopPronunciation(); const ticket = generation;
  const source = await localAudio(item);
  if (ticket !== generation) throw new Error('播放已取消');
  if (source) {
    try {
      await playRecording(source, speed);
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
  if (ticket !== generation) throw new Error('播放已取消');
  await new Promise<void>((resolve, reject) => {
    const speech = new SpeechSynthesisUtterance(item.context?.replace("【"+item.text+"】",item.text) ?? item.sentence ?? item.text);
    const timer = window.setTimeout(() => { finish(new Error('语音播放超时，请重试')); synth.cancel(); }, 60000);
    const finish = (error?: Error) => { clearTimeout(timer); speech.onend = null; speech.onerror = null; cancelPending = undefined; error ? reject(error) : resolve(); };
    cancelPending = () => finish(new Error('播放已取消'));
    speech.voice = voice; speech.lang = voice.lang; speech.rate = 0.86*speed;
    speech.onend = () => finish();
    speech.onerror = (event) => {
      if (ticket !== generation || event.error === 'canceled' || event.error === 'interrupted') finish(new Error('播放已取消'));
      else finish(new Error('本机合成语音播放失败'));
    };
    try { synth.speak(speech); } catch { finish(new Error('本机合成语音播放失败')); }
  });
  return source ? '录音无法解码，已使用本机合成语音（仅供参考）' : '本机合成语音（仅供参考）';
}
