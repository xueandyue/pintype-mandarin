import { localDay } from "./reviewSchedule";
import { parsePinyin } from "./pinyin";
import type { Mistake, TrainingItem } from "./types";

export const weaknessLabels = ["z / zh", "c / ch", "s / sh", "n / l", "an / ang", "en / eng", "in / ing", "声调"];
export type ReviewItem = { key: string; text: string; expected: string; typed: string; categories: string[]; count: number; streak: number; lastSeen: string; dueOn: string; due: boolean; checks: number; retained: number; context?: string };
export function reviewItems(mistakes: Mistake[]): ReviewItem[] {
  const groups = new Map<string, ReviewItem>();
  for (const m of mistakes) {
    const key = `${m.item_text}\t${m.expected}`;
    const item = groups.get(key);
    if (!item) groups.set(key, { key, text: m.item_text, expected: m.expected, typed: m.typed, categories: [m.category], count: m.count, streak: m.correct_streak ?? 0, lastSeen: m.last_seen, dueOn: m.review_due ?? localDay(), due: (m.review_due ?? localDay()) <= localDay(), checks: m.review_checks ?? 0, retained: m.review_correct ?? 0, context: m.context });
    else {
      if (!item.categories.includes(m.category)) item.categories.push(m.category);
      item.count += m.count;
      item.streak = Math.min(item.streak, m.correct_streak ?? 0);
      if (m.last_seen > item.lastSeen) { item.lastSeen = m.last_seen; item.typed = m.typed; }
      if (!item.context && m.context) item.context = m.context;
    }
  }
  return [...groups.values()].sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.streak - b.streak);
}
export function weakTopic(mistakes: Mistake[]): string | null {
  const weights = new Map<string, number>();
  for (const m of mistakes.filter((item) => (item.correct_streak ?? 0) < 3)) {
    for (const label of weaknessLabels) {
      const matches = label === "声调" ? m.category === "声调" : label.split(" / ").every((part) => m.category.split(/\s+/).includes(part));
      if (matches) weights.set(label, (weights.get(label) ?? 0) + m.count);
    }
  }
  return [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
export function matchesTopic(item: TrainingItem, topic: string): boolean {
  if (topic === "声调") return /声调|轻声|[一二三四]声/.test(item.note ?? "");
  const sounds = topic.split(" / ");
  const isFinal = ["an", "en", "in"].includes(sounds[0]!);
  return item.pinyin.split(/\s+/).some((syllable) => {
    const part = parsePinyin(syllable);
    return !!part && (isFinal ? sounds.some((sound) => part.final.endsWith(sound)) : sounds.includes(part.initial));
  });
}
export function shuffle<T>(values: T[]): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [result[i], result[j]] = [result[j]!, result[i]!]; }
  return result;
}
