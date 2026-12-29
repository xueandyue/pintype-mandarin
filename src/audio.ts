import { pronunciationUrl } from './storage';
import type { TrainingItem } from './types';
let generation = 0;
let active: HTMLAudioElement | undefined;
let cancelPending: (() => void) | undefined;
export const audioKey = (item: TrainingItem) => 'word-' + Array.from(item.text).map(c => c.codePointAt(0)!.toString(16)).join('-') + '-' + item.pinyin.replaceAll('ü', 'v').replace(/[^a-z0-9]+/gi, '-');
export async function localAudio(item: TrainingItem) {
  return await pronunciationUrl(audioKey(item)) ?? (item.audioId ? await pronunciationUrl(item.audioId) : null);
}
export function stopPronunciation() { generation++; cancelPending?.(); cancelPending = undefined; active?.pause(); active = undefined; window.speechSynthesis?.cancel(); }
export async function playPronunciation(item: TrainingItem, speed=1): Promise<string> {
  stopPronunciation(); const ticket = generation;
  const source = await localAudio(item);
  if (ticket !== generation) throw new Error('播放已取消');
  if (source) {
    const audio = new Audio(source+"?v="+Date.now()); active = audio;
    audio.playbackRate=speed;
    audio.preservesPitch=true;
    await new Promise<void>((resolve, reject) => {
      let settled=false;
      const timer = window.setTimeout(() => finish(new Error('录音播放超时')), 90000);
      const finish = (error?: Error) => { if(settled) return; settled=true; clearTimeout(timer); active=undefined; audio.onended = null; audio.onerror = null; cancelPending = undefined; audio.pause(); error ? reject(error) : resolve(); };
      cancelPending = () => finish(new Error('播放已取消'));
      audio.onended = () => finish(); audio.onerror = () => finish(new Error('本地录音无法播放，请检查文件'));
      void audio.play().catch(() => finish(new Error('本地录音无法播放')));
    });
    return '本地录音';
  }
  if(item.onlyRecorded) throw new Error("找不到本地示范录音，请返回检查资源。");
  const synth = window.speechSynthesis;
  if (!synth) throw new Error('此设备不支持本地合成语音');
  if (!synth.getVoices().length) await new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timer); synth.removeEventListener('voiceschanged', finish); resolve(); };
    const timer = window.setTimeout(finish, 1200); synth.addEventListener('voiceschanged', finish);
  });
  if (ticket !== generation) throw new Error('播放已取消');
  const voice = synth.getVoices().find(v => /^zh[-_]CN$/i.test(v.lang) && v.localService);
  if (!voice) throw new Error('未找到本机中文语音。请安装 Windows 中文语音包，或按音频资源说明添加录音。');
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
  return '本机合成语音（仅供参考）';
}
