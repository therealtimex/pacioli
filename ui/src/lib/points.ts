import { num } from './format';
import { tn } from './session';

/** "1 point", "38,000 points": a number of loyalty points in a sentence. */
export const pointsWords = (points: number) =>
  tn('pointsBack.count', points, { shown: num(points) });
