import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import sharp from 'sharp';
import { compressImage } from '../build/imageCompressor.js';
import { tempHome } from './helpers.mjs';

test('tokens de imagem seguem largura × altura / 750, como a API cobra', async (t) => {
  const file = path.join(tempHome(t), 'print.png');
  await sharp({ create: { width: 2560, height: 1440, channels: 3, background: '#123456' } }).png().toFile(file);
  const r = await compressImage(file);
  assert.deepEqual([r.estimatedOriginalTokens, r.estimatedCompressedTokens], [1844, 1229]);
});
