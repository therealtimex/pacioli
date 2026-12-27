import test from 'tape';
import { drawPart } from './galleryPass';

test('gallery #77: part 11 of the pages, every state at 1920 to 390, light and dark: no sideways scroll, no console error, focus where the scenario says', (t) =>
  drawPart(t, 11));
