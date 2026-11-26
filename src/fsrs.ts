import { createEmptyCard, fsrs, Rating, type Grade } from 'ts-fsrs';
import type { Item } from './model';

const scheduler = fsrs();

function toGrade(rating: number): Grade {
  if (rating === Rating.Hard) return Rating.Hard;
  if (rating === Rating.Good) return Rating.Good;
  if (rating === Rating.Easy) return Rating.Easy;
  return Rating.Again;
}

export function schedule(item: Item, rating: number, now = new Date()) {
  const valid = Number.isFinite(now.getTime()) ? now : new Date();
  try {
    const card = {
      ...createEmptyCard(valid),
      ...(item as any),
      due: item.due ? new Date(item.due) : valid,
    };
    const result = scheduler.next(card, valid, toGrade(rating));
    const cardNext = result.card;
    const due = new Date(cardNext.due);
    return {
      ...item,
      due:
        Number.isFinite(due.getTime()) && due > valid
          ? due.toISOString()
          : new Date(valid.getTime() + 86400000).toISOString(),
      stability: Number.isFinite(cardNext.stability) ? cardNext.stability : 0,
      difficulty: Number.isFinite(cardNext.difficulty) ? cardNext.difficulty : 5,
      reps: Number.isFinite(cardNext.reps) ? cardNext.reps : 0,
      state: cardNext.state,
    };
  } catch {
    return {
      ...item,
      due: new Date(valid.getTime() + 86400000).toISOString(),
    };
  }
}

export const ratingValues = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};