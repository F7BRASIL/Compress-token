import { existsSync, statSync } from 'fs';
import { createRequire } from 'module';
import { dirname, extname, basename, join } from 'path';
import { formatNumber, t } from './language.js';

// sharp is a native module — import dynamically to give a clear error if not installed
async function getSharp(): Promise<typeof import('sharp').default> {
  try {
    const mod = await import('sharp');
    return mod.default;
  } catch {
    // O plugin do Claude Code não traz o sharp; ele pode ficar na pasta de dados do plugin.
    const dataDir = process.env.CLAUDE_PLUGIN_DATA;
    if (!dataDir) throw new Error(t('Dependência "sharp" não encontrada. Execute: npm install sharp', 'Dependency "sharp" not found. Run: npm install sharp'));
    try {
      return createRequire(join(dataDir, 'package.json'))('sharp');
    } catch {
      throw new Error(
        t('Dependência "sharp" não encontrada. Execute', 'Dependency "sharp" not found. Run') + `: npm install --prefix "${dataDir}" sharp`,
      );
    }
  }
}

export interface ImageCompressOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number; // 1–100, padrão 80
  outputPath?: string; // se omitido, salva ao lado do original com sufixo _compressed
}

export interface ImageCompressResult {
  outputPath: string;
  originalSize: number;
  compressedSize: number;
  savedBytes: number;
  savedPercent: number;
  originalDimensions: { width: number; height: number };
  finalDimensions: { width: number; height: number };
  // Tokens de visão estimados
  estimatedOriginalTokens: number;
  estimatedCompressedTokens: number;
  estimatedSavedTokens: number;
}

/** A API reduz a imagem para caber em 1568 px e cobra cerca de largura × altura / 750. */
function estimateVisionTokens(width: number, height: number): number {
  const ratio = Math.min(1, 1568 / Math.max(width, height, 1));
  return Math.ceil((width * ratio * height * ratio) / 750);
}

function resolveOutputPath(inputPath: string, outputPath?: string): string {
  if (outputPath) return outputPath;
  const dir = dirname(inputPath);
  const ext = extname(inputPath);
  const name = basename(inputPath, ext);
  const outExt = ext.toLowerCase() === '.png' ? '.png' : '.jpg';
  return join(dir, `${name}_compressed${outExt}`);
}

const SUPPORTED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.tiff', '.avif']);

export async function compressImage(
  inputPath: string,
  options: ImageCompressOptions = {}
): Promise<ImageCompressResult> {
  if (!existsSync(inputPath)) {
    throw new Error(t(`Arquivo não encontrado: ${inputPath}`, `File not found: ${inputPath}`));
  }

  const ext = extname(inputPath).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(ext)) {
    throw new Error(
      `${t('Formato não suportado', 'Unsupported format')}: ${ext}. ${t('Formatos aceitos', 'Accepted formats')}: ${[...SUPPORTED_EXTENSIONS].join(', ')}`
    );
  }

  const sharp = await getSharp();
  const { maxWidth = 1280, maxHeight = 1280, quality = 80 } = options;
  const outputPath = resolveOutputPath(inputPath, options.outputPath);
  const originalSize = statSync(inputPath).size;

  const image = sharp(inputPath);
  const meta = await image.metadata();
  const origW = meta.width ?? 0;
  const origH = meta.height ?? 0;

  let pipeline = image.resize(maxWidth, maxHeight, {
    fit: 'inside',
    withoutEnlargement: true,
  });

  if (ext === '.png') {
    pipeline = pipeline.png({ quality, compressionLevel: 9 });
  } else if (ext === '.webp' || ext === '.avif') {
    pipeline = pipeline.webp({ quality });
  } else {
    pipeline = pipeline.jpeg({ quality, mozjpeg: true });
  }

  const outputBuffer = await pipeline.toBuffer({ resolveWithObject: true });
  await sharp(outputBuffer.data).toFile(outputPath);

  const compressedSize = statSync(outputPath).size;
  const savedBytes = Math.max(0, originalSize - compressedSize);
  const savedPercent = Math.round((savedBytes / originalSize) * 100);

  const finalW = outputBuffer.info.width;
  const finalH = outputBuffer.info.height;

  const estimatedOriginalTokens = estimateVisionTokens(origW, origH);
  const estimatedCompressedTokens = estimateVisionTokens(finalW, finalH);
  const estimatedSavedTokens = Math.max(0, estimatedOriginalTokens - estimatedCompressedTokens);

  return {
    outputPath,
    originalSize,
    compressedSize,
    savedBytes,
    savedPercent,
    originalDimensions: { width: origW, height: origH },
    finalDimensions: { width: finalW, height: finalH },
    estimatedOriginalTokens,
    estimatedCompressedTokens,
    estimatedSavedTokens,
  };
}

export function formatImageReport(r: ImageCompressResult): string {
  const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
  return [
    `🖼️  ${t('Arquivo salvo em', 'File saved to')}: ${r.outputPath}`,
    `📐 ${t('Dimensões', 'Dimensions')}: ${r.originalDimensions.width}×${r.originalDimensions.height} → ${r.finalDimensions.width}×${r.finalDimensions.height}`,
    `💾 ${t('Tamanho', 'Size')}: ${kb(r.originalSize)} → ${kb(r.compressedSize)} (${t('economizou', 'saved')} ${kb(r.savedBytes)} · ${r.savedPercent}%)`,
    `🪙 ${t('Tokens de visão estimados', 'Estimated vision tokens')}: ${formatNumber(r.estimatedOriginalTokens)} → ${formatNumber(r.estimatedCompressedTokens)} (${t('economizou', 'saved')} ${formatNumber(r.estimatedSavedTokens)} tokens)`,
  ].join('\n');
}
