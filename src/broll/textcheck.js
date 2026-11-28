// Verifica se um vídeo tem texto queimado (legendas, letreiros, logotipos com letras).
// Extrai quadros ao longo do clipe e roda OCR com o Tesseract (gratuito, local).
// Sem Tesseract instalado, a verificação é marcada como "não verificada" e o
// quadro de contato é salvo para conferência visual.
import fs from 'node:fs';
import path from 'node:path';
import { run, ffmpeg } from '../video/ffmpeg.js';

let tesseractOk;
export async function hasTesseract() {
  if (tesseractOk === undefined) {
    try { await run('tesseract', ['--version'], { timeoutMs: 10000 }); tesseractOk = true; } catch { tesseractOk = false; }
  }
  return tesseractOk;
}

// Interpreta o TSV do Tesseract e devolve as palavras "reais" encontradas.
export function parseTesseractTsv(tsv, { minConf = 70, minLen = 3 } = {}) {
  const words = [];
  for (const line of String(tsv).split('\n').slice(1)) {
    const c = line.split('\t');
    if (c.length < 12) continue;
    const conf = Number(c[10]); const text = c[11].trim();
    const h = Number(c[9]);
    const letters = text.replace(/[^\p{L}\p{N}]/gu, '');
    // palavra legível: confiança alta, letras suficientes, maioria alfanumérica e altura plausível
    if (conf >= minConf && letters.length >= minLen && letters.length / text.length >= 0.7 && h >= 12 && /\p{L}{2,}/u.test(letters)) {
      words.push({ text, conf });
    }
  }
  return words;
}

export async function extractFrames(file, duration, dir, { count = 5 } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const frames = [];
  for (let i = 0; i < count; i++) {
    const t = Math.max(0, duration * ((i + 0.5) / count));
    const out = path.join(dir, `quadro-${i}.png`);
    await ffmpeg(['-ss', t.toFixed(2), '-i', file, '-frames:v', '1', '-vf', 'scale=960:-2', out]);
    frames.push(out);
  }
  return frames;
}

/**
 * @returns {{checked:boolean, hasText:boolean|null, words:string[]}}
 */
export async function detectBurnedText(file, duration, { workDir, count = 5 } = {}) {
  if (!(await hasTesseract())) return { checked: false, hasText: null, words: [] };
  const dir = workDir ?? path.join(path.dirname(file), `.ocr-${path.basename(file)}`);
  const frames = await extractFrames(file, duration, dir, { count });
  const found = [];
  for (const f of frames) {
    // psm 11: texto esparso em qualquer ponto do quadro
    const { out } = await run('tesseract', [f, 'stdout', '--psm', '11', '-l', 'eng', 'tsv'], { timeoutMs: 60000 });
    found.push(...parseTesseractTsv(out).map((w) => w.text));
  }
  fs.rmSync(dir, { recursive: true, force: true });
  // Uma palavra isolada costuma ser falso positivo (textura, folhagem); duas ou mais indicam texto.
  return { checked: true, hasText: found.length >= 2, words: [...new Set(found)] };
}
