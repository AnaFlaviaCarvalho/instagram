import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// Binários do FFmpeg. FFMPEG_PATH/FFPROBE_PATH no .env têm prioridade. No macOS, o
// ffmpeg padrão do Homebrew (9.x) vem sem libfreetype, ou seja, sem o filtro drawtext;
// por isso, se existir o pacote ffmpeg-full (brew install ffmpeg-full), ele é preferido.
const FULL_DIRS = ['/opt/homebrew/opt/ffmpeg-full/bin', '/usr/local/opt/ffmpeg-full/bin'];
function resolveBin(name, envVar) {
  if (process.env[envVar]) return process.env[envVar];
  for (const d of FULL_DIRS) { const p = path.join(d, name); if (fs.existsSync(p)) return p; }
  return name;
}
export const FFMPEG_BIN = resolveBin('ffmpeg', 'FFMPEG_PATH');
export const FFPROBE_BIN = resolveBin('ffprobe', 'FFPROBE_PATH');

export function run(cmd, args, { timeoutMs = 10 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`${cmd} excedeu o tempo limite`)); }, timeoutMs);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; if (err.length > 200000) err = err.slice(-100000); });
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    p.on('close', (code) => {
      clearTimeout(t);
      if (code === 0) resolve({ out, err });
      else {
        const hint = /No such filter: 'drawtext'/.test(err) ? '\nDica: este FFmpeg não tem o filtro drawtext. No Mac: brew install ffmpeg-full (o sistema usa automaticamente) ou defina FFMPEG_PATH no .env.' : '';
        reject(new Error(`${cmd} falhou (código ${code}): ${err.split('\n').slice(-15).join('\n')}${hint}`));
      }
    });
  });
}

export const ffmpeg = (args, opts) => run(FFMPEG_BIN, ['-hide_banner', '-loglevel', 'error', '-y', ...args], opts);

export async function probe(file) {
  const { out } = await run(FFPROBE_BIN, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  const j = JSON.parse(out);
  const v = j.streams.find((s) => s.codec_type === 'video');
  const a = j.streams.find((s) => s.codec_type === 'audio');
  return {
    duration: Number(j.format.duration),
    size: Number(j.format.size),
    video: v && { codec: v.codec_name, width: v.width, height: v.height, fps: v.r_frame_rate, pix_fmt: v.pix_fmt },
    audio: a && { codec: a.codec_name, sample_rate: Number(a.sample_rate), channels: a.channels },
  };
}

// Escapa um caminho para uso dentro de um filtro do FFmpeg (ex.: ass=..., fontfile=...).
export function filterPath(p) { return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'"); }

// Quebra texto em linhas de até N caracteres (drawtext não quebra sozinho).
export function wrap(text, max = 18) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = []; let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > max && line) { lines.push(line); line = w; } else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  return lines.join('\n');
}

// Quanto a imagem muda de um quadro para o outro (média da diferença de brilho, 0–255),
// medido em até 8 s com o vídeo reduzido. Carro ou moto andando (ou câmera do piloto
// em movimento) dá valores altos; veículo parado com câmera fixa dá perto de zero.
export const MIN_MOTION = Number(process.env.MIN_MOTION ?? 5);
export async function motionScore(file, { seconds = 8 } = {}) {
  const { out } = await run(FFMPEG_BIN, ['-hide_banner', '-loglevel', 'error', '-t', String(seconds), '-i', file,
    '-vf', 'fps=10,scale=320:-2,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-',
    '-an', '-f', 'null', '-']);
  return parseMotion(out);
}
export function parseMotion(text) {
  const v = [...String(text).matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1])).slice(1); // 1º quadro não tem anterior
  return v.length ? Number((v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)) : 0;
}
