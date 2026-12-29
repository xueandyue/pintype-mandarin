import type { AttemptInput, Mistake } from './types';
export const localDay = () => new Date().toLocaleDateString('sv-SE');
export function afterDays(day: string, days: number) { const date = new Date(day + 'T12:00:00'); date.setDate(date.getDate() + days); return date.toLocaleDateString('sv-SE'); }
export function scheduleAnswer(rows: Mistake[], input: AttemptInput, today = localDay()) {
  const first = rows[0];
  const stage = Math.min(...rows.map(row => Math.max(0, row.correct_streak)), 5);
  const due = first?.review_due ?? today;
  const last = first?.review_last ?? '';
  const eligible = !!first && input.mode === 'review' && due <= today && last < today;
  const nextStage = !input.correct ? 0 : eligible ? Math.min(5, stage + 1) : stage;
  return { correct_streak: nextStage, review_due: !input.correct ? afterDays(today, 1) : eligible ? afterDays(today, [1, 3, 7, 14, 30][nextStage - 1]!) : due,
    review_last: eligible || !input.correct ? today : last,
    review_checks: (first?.review_checks ?? 0) + Number(eligible), review_correct: (first?.review_correct ?? 0) + Number(eligible && input.correct) };
}
