import { analyzePinyin, canonicalPinyin, parsePinyin, validateReading } from "./pinyin";
import { matchesTopic, shuffle } from "./learning";
import { characterBank, phraseBank } from "./data";
import type { AttemptInput, TrainingItem } from "./types";

export type ArcadeMode = "rain" | "boss" | "sprint";
export type Difficulty = "easy" | "normal" | "hard";
export type Power = "slow" | "shield";
export type GameRecord = { id: string; mode: ArcadeMode; difficulty: Difficulty; chapter: number; score: number; correct: number; attempted: number; tone_correct: number; tone_total: number; max_combo: number; stars: number; won: boolean; completed: boolean; elapsed_ms: number; created_at: string };
export type Drop = { id: number; item: TrainingItem; lane: number; y: number; lifetime: number; born: number; typed: string; errors: string[] };
export type Spark = { id: number; lane: number; y: number; text: string; kind: "hit" | "miss" | "shield"; expires: number };
export type Arena = {
  id: string; mode: ArcadeMode; difficulty: Difficulty; chapter: number; power: Power; pool: TrainingItem[];
  status: "playing" | "ended"; paused: boolean; elapsed: number; duration: number; nextSpawn: number; nextId: number; cursor: number;
  drops: Drop[]; target: number | null; sparks: Spark[]; score: number; combo: number; maxCombo: number; hits: number; attempts: number; toneCorrect: number; toneTotal: number;
  lives: number; maxLives: number; bossHp: number; bossMax: number; charge: number; slowUntil: number; shield: boolean; skillUsed: boolean;
  hint: string; hintUntil: number; hitUntil: number; events: AttemptInput[]; mistakes: { text: string; pinyin: string; count: number; context?: string }[];
  won: boolean; completed: boolean;
};
export const DIFFICULTIES = { easy: { name: "轻松", speed: .8, lives: 5 }, normal: { name: "标准", speed: 1, lives: 3 }, hard: { name: "挑战", speed: 1.25, lives: 3 } };
export const SCENES = [
  { name: "萤火森林", subtitle: "在微光中找到节奏", theme: "forest" },
  { name: "潮汐海湾", subtitle: "听见词语的潮起潮落", theme: "ocean" },
  { name: "霓虹天际", subtitle: "穿过最后一场流星雨", theme: "city" },
];
export const BOSSES = [
  { name: "卷舌龙", subtitle: "z / zh · c / ch · s / sh", theme: "dragon", topics: ["z / zh", "c / ch", "s / sh"] },
  { name: "鼻音巨像", subtitle: "an / ang · en / eng · in / ing", theme: "golem", topics: ["an / ang", "en / eng", "in / ing"] },
  { name: "声调幽灵", subtitle: "一声到轻声的终极试炼", theme: "ghost", topics: ["声调"] },
];
const standardWords = new Map([...characterBank,...phraseBank].map(word=>[word.text,word]));

export function preparePool(items: TrainingItem[], mode: ArcadeMode, chapter: number): TrainingItem[] {
  const toneBoss=mode==="boss" && BOSSES[chapter]!.topics.includes("声调");
  const byKey = new Map<string, TrainingItem>();
  // Keep review priority independent of the source of the answer.
  const toneMistakes = new Map<string,TrainingItem>();
  for (const item of items.filter((candidate) => !validateReading(candidate.text, candidate.pinyin) && candidate.text.length <= 4)) {
    if(toneBoss && item.focus && !item.id.startsWith("custom-")) {
      if(matchesTopic(item,"声调") && !toneMistakes.has(item.text)) toneMistakes.set(item.text,item);
      continue;
    }
    const pinyin=canonicalPinyin(item.pinyin);
    const key=toneBoss ? item.text : item.text+":"+pinyin;
    const previous=byKey.get(key);
    const focus=!!item.focus || !!previous?.focus;
    if(toneBoss && previous?.id.startsWith("custom-") && !item.id.startsWith("custom-")) continue;
    byKey.set(key, { ...(previous?.pinyin===pinyin ? previous : {}), ...item, focus, pinyin });
  }
  if(toneBoss) {
    for(const [text,mistake] of toneMistakes) {
      // The arcade deck contains only a subset of the full built-in word bank.
      let current=byKey.get(text) ?? standardWords.get(text);
      // An active, unambiguous contextual reading can be a manual correction.
      // Do not infer the answer again from an isolated character.
      const context=mistake.context;
      if(!current?.id.startsWith("custom-") && context?.includes(text)) {
        const located=context.includes("【"+text+"】") || context.indexOf(text)===context.lastIndexOf(text);
        if(!located && current?.pinyin!==mistake.pinyin) continue;
        if(located) current={...mistake,pinyin:canonicalPinyin(mistake.pinyin)};
      }
      if(!current) continue; // No current reading. Keep the history in the mistake library.
      byKey.set(text,{...current,focus:true,pinyin:canonicalPinyin(current.pinyin)});
    }
    return [...byKey.values()].filter(item=>item.focus || item.pinyin.includes(" ") || matchesTopic(item,"声调"));
  }
  const relevant = [...byKey.values()].filter((item) => mode !== "boss" || BOSSES[chapter]!.topics.some((topic) => matchesTopic(item, topic)));
  return [...relevant.filter((item) => item.focus), ...relevant];
}
// Interleave different tone patterns and draw personal mistakes once per deck.
function mixPool(pool:TrainingItem[],mode:ArcadeMode,chapter:number) {
  if(mode!=="boss" || !BOSSES[chapter]!.topics.includes("声调")) return shuffle(pool);
  const buckets=new Map<string,{regular:TrainingItem[];weak:TrainingItem[]}>();
  const deck:TrainingItem[]=[];
  let ordinary=0, mistakes=0;
  for(const item of shuffle(pool)) {
    const pattern=item.pinyin.replace(/[^1-5]/g,"");
    const group=buckets.get(pattern)??{regular:[],weak:[]};
    if(item.focus) {group.weak.push(item);mistakes++;}
    else {group.regular.push(item);ordinary++;}
    buckets.set(pattern,group);
  }
  // Spread mistakes out while ordinary questions remain. Once the opening
  // patterns have varied, prefer keeping the gap over starting a new pass late.
  let nextWeak=0;
  const used=new Set<string>();
  while(buckets.size) {
    const patterns=shuffle([...buckets.keys()]).filter(p=>!used.has(p));
    const due=mistakes>0 && deck.length>=nextWeak;
    const weak=due && (patterns.find(p=>buckets.get(p)!.weak.length) ||
      (deck.length>=10 && [...buckets.keys()].find(p=>buckets.get(p)!.weak.length)));
    const pattern=weak || patterns.find(p=>buckets.get(p)!.regular.length);
    if(!pattern) {
      if(used.size) {used.clear();continue;}
      nextWeak=deck.length;
      continue;
    }
    const group=buckets.get(pattern)!;
    if(weak) {
      deck.push(group.weak.pop()!);
      mistakes--;
      nextWeak=deck.length+Math.min(3,Math.floor(ordinary/Math.max(1,mistakes)));
    } else {
      deck.push(group.regular.pop()!);
      ordinary--;
    }
    used.add(pattern);
    if(!group.weak.length && !group.regular.length) buckets.delete(pattern);
  }
  return deck;
}
export function createArena(mode: ArcadeMode, difficulty: Difficulty, chapter: number, power: Power, pool: TrainingItem[]): Arena {
  const lives = DIFFICULTIES[difficulty].lives;
  const game: Arena = { id: crypto.randomUUID(), mode, difficulty, chapter, power, pool: mixPool(pool,mode,chapter), status: "playing", paused: false,
    elapsed: 0, duration: mode === "rain" ? 120 : mode === "sprint" ? 60 : 180, nextSpawn: 0, nextId: 0, cursor: 0,
    drops: [], target: null, sparks: [], score: 0, combo: 0, maxCombo: 0, hits: 0, attempts: 0, toneCorrect: 0, toneTotal: 0, lives, maxLives: lives,
    bossHp: 200 + chapter * 40, bossMax: 200 + chapter * 40, charge: 0, slowUntil: 0, shield: false, skillUsed: false,
    hint: "输入完整拼音即可命中 · Tab 切换目标", hintUntil: 5, hitUntil: 0, events: [], mistakes: [], won: false, completed: false };
  spawn(game); game.nextSpawn = 4;
  return game;
}
export function phase(game: Arena): { name: string; speed: number; interval: number } {
  if (game.mode === "boss") {
    const ratio = game.bossHp / game.bossMax;
    return ratio > .65 ? { name: "试探 · 第一阶段", speed: 1, interval: 1 } : ratio > .3 ? { name: "觉醒 · 第二阶段", speed: 1.22, interval: .7 } : { name: "狂暴 · 最后阶段", speed: 1.45, interval: .4 };
  }
  if (game.elapsed < 25) return { name: "第一波 · 热身", speed: .85, interval: 5.5 };
  if (game.elapsed < 55) return { name: "第二波 · 词雨渐密", speed: 1, interval: 3.8 };
  if (game.elapsed < 70) return { name: "喘息 · 调整节奏", speed: .7, interval: 6 };
  if (game.elapsed < 100) return { name: "第三波 · 乘风而上", speed: 1.1, interval: 3.5 };
  return { name: "最后一波 · 全力以赴", speed: 1.2, interval: 2.8 };
}
function spawn(game: Arena) {
  if (!game.pool.length) return;
  const lanes = [0, 1, 2].filter((lane) => !game.drops.some((drop) => drop.lane === lane));
  if (!lanes.length || (game.mode !== "rain" && game.drops.length)) return;
  if (game.cursor >= game.pool.length) { game.pool = mixPool(game.pool,game.mode,game.chapter); game.cursor = 0; }
  const item = game.pool[game.cursor++]!;
  const lane = game.mode === "rain" ? lanes[Math.floor(Math.random() * lanes.length)]! : 1;
  game.drops.push({ id: ++game.nextId, item, lane, y: 0, lifetime: game.mode === "boss" ? 13 + item.text.length * 1.5 : 15 + item.text.length * 2.5, born: game.elapsed, typed: "", errors: [] });
  chooseTarget(game);
}
function chooseTarget(game: Arena) {
  if (!game.drops.some((drop) => drop.id === game.target)) game.target = [...game.drops].sort((a, b) => b.y - a.y)[0]?.id ?? null;
}
export function selectTarget(game: Arena, id?: number) {
  if (game.status !== "playing" || game.paused) return;
  const order = [...game.drops].sort((a, b) => a.lane - b.lane);
  game.target = id ?? order[(order.findIndex((drop) => drop.id === game.target) + 1) % order.length]?.id ?? null;
}
function emitAttempt(game: Arena, drop: Drop, typed: string, correct: boolean, reason?: '未及时作答' | '主动跳过') {
  const analysis = analyzePinyin(drop.item.pinyin, typed);
  if(!reason && !drop.errors.length && analysis.expected.length===analysis.actual.length) {
    analysis.expected.forEach((syllable,index)=>{
      const expected=parsePinyin(syllable), actual=parsePinyin(analysis.actual[index]);
      if(expected && actual) {
        game.toneTotal++;
        game.toneCorrect+=Number(expected.tone===actual.tone);
      }
    });
  }
  game.attempts++;
  game.events.push({ event_id: `${game.id}:${game.attempts}`, item_text: drop.item.text, expected: drop.item.pinyin, typed, correct,
    mode: drop.errors.length ? "retry:" + game.mode : game.mode, elapsed_ms: Math.round((game.elapsed - drop.born) * 1000), tags: reason ? [reason] : analysis.tags,
    context: drop.item.context ?? drop.item.sentence });
  if (!correct) {
    const mistake = game.mistakes.find((item) => item.text === drop.item.text && item.pinyin === drop.item.pinyin);
    if (mistake) mistake.count++; else game.mistakes.push({ text: drop.item.text, pinyin: drop.item.pinyin, count: 1, context: drop.item.context ?? drop.item.sentence });
  }
}
export function enterText(game: Arena, text: string, submit = false): boolean {
  if (game.status !== "playing" || game.paused) return false;
  const drop = game.drops.find((item) => item.id === game.target); if (!drop) return false;
  drop.typed = text;
  const analysis = analyzePinyin(drop.item.pinyin, text);
  // Wait for explicit neutral tone on auto-hit. Enter remains a manual submission.
  if (analysis.correct && (submit || analysis.actual.every(part => /[0-5]$/.test(part)))) {
    emitAttempt(game, drop, text, true);
    game.hits++; game.combo++; game.maxCombo = Math.max(game.maxCombo, game.combo);
    const earned = 100 + Math.min(100, (game.combo - 1) * 10) + (drop.errors.length ? 0 : 50);
    game.score += earned; game.charge = Math.min(100, game.charge + 20); game.hitUntil = game.elapsed + .45;
    game.sparks.push({ id: ++game.nextId, lane: drop.lane, y: drop.y, text: `${drop.errors.length ? "命中" : "完美"} +${earned}`, kind: "hit", expires: game.elapsed + .9 });
    game.drops = game.drops.filter((item) => item.id !== drop.id); chooseTarget(game);
    if (game.mode === "rain" && !game.drops.length) game.nextSpawn = game.elapsed + .25;
    if (game.mode === "boss") {
      game.bossHp = Math.max(0, game.bossHp - 20 - Math.min(10, game.combo * 2));
      if (!game.bossHp) finish(game, true); else game.nextSpawn = game.elapsed + .55;
    } else if (game.mode === "sprint") game.nextSpawn = game.elapsed + .12;
    return true;
  }
  const typed = text.trim();
  if (submit && typed && !drop.errors.includes(typed)) {
    emitAttempt(game, drop, typed, false); drop.errors.push(typed); game.combo = 0;
    game.hint = `${drop.item.text}：${drop.item.pinyin} · 可直接修改，不扣生命`; game.hintUntil = game.elapsed + 3;
  }
  return false;
}
export function skipTarget(game: Arena) {
  if (game.status !== "playing" || game.paused) return;
  const drop = game.drops.find((item) => item.id === game.target); if (!drop) return;
  const typed = drop.typed.trim();
  if (!typed || !drop.errors.includes(typed)) emitAttempt(game, drop, typed, false, '主动跳过');
  game.combo = 0; game.drops = game.drops.filter((item) => item.id !== drop.id); chooseTarget(game);
  if (game.mode === "sprint") game.nextSpawn = game.elapsed + .12;
}
export function usePower(game: Arena) {
  if (game.status !== "playing" || game.paused || game.mode === "sprint") return;
  if (game.mode === "rain" && game.charge < 100) return;
  if (game.mode === "boss" && game.skillUsed) return;
  if (game.mode === "rain") game.charge = 0; else game.skillUsed = true;
  if (game.mode === "boss" && game.power === "shield") { game.shield = true; game.hint = "护盾就绪 · 抵挡下一次攻击"; }
  else { game.slowUntil = game.elapsed + 6; game.hint = "时间减速 · 持续 6 秒"; }
  game.hintUntil = game.elapsed + 3;
}
export function finish(game: Arena, completed: boolean) {
  if (game.status === "ended") return;
  game.status = "ended"; game.completed = completed; game.paused = false;
  const accuracy = game.hits / Math.max(1, game.attempts);
  game.won = completed && (game.mode === "boss" ? game.bossHp <= 0 : game.mode === "sprint" ? game.hits > 0 : game.lives > 0 && game.hits >= 8 && accuracy >= .65);
}
export function tick(game: Arena, dt: number) {
  if (game.status !== "playing" || game.paused) return;
  game.elapsed = Math.min(game.duration, game.elapsed + dt);
  const wave = phase(game); const slow = game.elapsed < game.slowUntil ? .45 : 1;
  const adaptive = game.lives === 1 ? .85 : 1 + Math.min(.12, game.combo * .006);
  for (const drop of [...game.drops]) {
    if (game.mode === "sprint") continue;
    drop.y += dt / drop.lifetime * DIFFICULTIES[game.difficulty].speed * wave.speed * slow * adaptive * (1 + game.chapter * .07);
    if (drop.y < 1) continue;
    if (!drop.errors.includes(drop.typed.trim()) || !drop.typed.trim()) emitAttempt(game, drop, drop.typed.trim(), false, '未及时作答');
    game.combo = 0;
    const blocked = game.shield; if (blocked) game.shield = false; else game.lives = Math.max(0, game.lives - 1);
    game.sparks.push({ id: ++game.nextId, lane: drop.lane, y: .9, text: blocked ? "护盾格挡" : "生命 −1", kind: blocked ? "shield" : "miss", expires: game.elapsed + 1.2 });
    game.hint = `${drop.item.text}：${drop.item.pinyin}`; game.hintUntil = game.elapsed + 3;
    game.drops = game.drops.filter((item) => item.id !== drop.id); chooseTarget(game);
    if (!game.lives) { finish(game, true); break; }
    if (game.mode === "boss") game.nextSpawn = game.elapsed + 1;
  }
  game.sparks = game.sparks.filter((spark) => spark.expires > game.elapsed);
  if (!game.lives) return;
  if (game.elapsed >= game.duration) { finish(game, true); return; }
  if (game.elapsed >= game.nextSpawn) { spawn(game); game.nextSpawn = game.elapsed + (game.mode === "rain" ? wave.interval : .5); }
}
export function record(game: Arena): GameRecord {
  const accuracy = game.hits / Math.max(1, game.attempts);
  const stars = !game.won ? 0 : 1 + Number(accuracy >= .85) + Number(accuracy >= .95 && game.maxCombo >= 5);
  return { id: game.id, mode: game.mode, difficulty: game.difficulty, chapter: game.chapter, score: game.score, correct: game.hits, attempted: game.attempts, tone_correct: game.toneCorrect, tone_total: game.toneTotal, max_combo: game.maxCombo, stars, won: game.won, completed: game.completed, elapsed_ms: Math.round(game.elapsed * 1000), created_at: new Date().toISOString() };
}
