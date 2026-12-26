import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { FRAME_PICTURES } from '@/ui/framePictures';
import { WEB_ROOT } from './helpers/paths';

it('asks ahead for every picture the pre-login screens are framed with, and no other', () => {
  const styles = ['chrome.css', 'dreamerScreens.css'].map((file) => readFileSync(resolve(WEB_ROOT, 'src/ui', file), 'utf8')).join('');
  const named = new Set(styles.match(/\/assets\/UI\/Kit\/[\w-]+\.png/g));
  expect([...named].sort()).toEqual(FRAME_PICTURES);
});
