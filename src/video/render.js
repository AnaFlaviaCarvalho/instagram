// Montagem real do Reel com FFmpeg: 9:16, 1080×1920, 30 fps, H.264 + AAC 48 kHz.
// Etapas: cenas (B-roll licenciado ou fundo da marca) → texto na tela → transições
// → legendas sincronizadas (ASS) → narração + trilha com ducking → MP4 + capa JPEG.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { ffmpeg, probe, filterPath, wrap } from './ffmpeg.js';
import { buildAss, estimateWords } from './subtitles.js';

const W = 1080; const H = 1920; const FPS = 30; const XF = 0.4; // duração da transição (s)
const hex = (c) => `0x${c.replace('#', '')}`;

function writeText(dir, name, text) { const p = path.join(dir, name); fs.writeFileSync(p, text); return p; }

// Monta a linha do tempo: [{text, onScreen, start, end, broll}]
export function buildTimeline(script, { narrationDuration = null, words = [] } = {}) {
  const segs = [
    { text: script.hook.text, onScreen: script.hook.on_screen_text || script.hook.text, d: script.hook.duration_s || 3, isHook: true },
    ...script.scenes.map((s) => ({ text: s.narration, onScreen: s.on_screen_text, d: s.duration_s || 5, broll_query: s.broll_query })),
  ];
  if (words.length) {
    // Limites de cena definidos pelos tempos reais das palavras da narração.
    let wi = 0; let t = 0;
    for (const [i, s] of segs.entries()) {
      const n = s.text.split(/\s+/).filter(Boolean).length;
      const last = words[Math.min(words.length - 1, wi + n - 1)];
      wi += n;
      const end = i === segs.length - 1 ? Math.max(last.end + 0.8, t + 1) : Math.max(last.end + 0.15, t + 1);
      s.start = t; s.end = end; t = end;
    }
  } else {
    const total = segs.reduce((a, s) => a + s.d, 0);
    const scale = narrationDuration ? (narrationDuration + 0.8) / total : 1;
    let t = 0;
    for (const s of segs) { s.start = t; s.end = t + s.d * scale; t = s.end; }
  }
  return segs.map(({ d, ...s }) => s);
}

async function renderScene(seg, i, n, { clip, dir, brand, handle }) {
  const L = seg.end - seg.start + (i < n - 1 ? XF : 0);
  const out = path.join(dir, `cena-${String(i).padStart(2, '0')}.mp4`);
  const font = filterPath(config.media.fontFile);
  const fontR = filterPath(config.media.fontFileRegular);
  const tf = filterPath(writeText(dir, `texto-${i}.txt`, wrap(seg.onScreen, seg.isHook ? 16 : 20)));
  const footer = filterPath(writeText(dir, 'rodape.txt', handle));
  const input = clip
    ? ['-stream_loop', '-1', '-i', clip]
    : ['-f', 'lavfi', '-i', `gradients=s=${W}x${H}:r=${FPS}:c0=${hex(brand.primary)}:c1=${hex(brand.dark)}:c2=${hex(brand.accent)}:n=3:speed=0.015:seed=${17 + i}:d=${L.toFixed(2)}`];
  const textY = seg.isHook ? '(h-text_h)/2-120' : 'h*0.14';
  const size = seg.isHook ? 92 : 70;
  const vf = [
    clip ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS}` : 'setsar=1',
    clip ? `zoompan=z='min(zoom+0.0006,1.08)':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${W}x${H}:fps=${FPS}` : null,
    'drawbox=x=0:y=0:w=iw:h=ih:color=black@0.28:t=fill',
    `drawtext=fontfile='${font}':textfile='${tf}':fontsize=${size}:fontcolor=white:line_spacing=14:box=1:boxcolor=${hex(brand.primary)}@0.92:boxborderw=30:x=(w-text_w)/2:y=${textY}:alpha='min(1,t/0.35)'`,
    `drawbox=x=0:y=ih-110:w=iw:h=110:color=${hex(brand.primary)}@1:t=fill`,
    `drawbox=x=0:y=ih-116:w=iw:h=6:color=${hex(brand.accent)}@1:t=fill`,
    `drawtext=fontfile='${fontR}':textfile='${footer}':fontsize=38:fontcolor=white:x=(w-text_w)/2:y=h-75`,
    'format=yuv420p',
  ].filter(Boolean).join(',');
  await ffmpeg([...input, '-t', L.toFixed(3), '-vf', vf, '-an', '-r', String(FPS), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', out]);
  return out;
}

// Trilha original gerada localmente (acordes suaves), livre de direitos de terceiros.
export async function generateLocalMusic(out, duration) {
  if (fs.existsSync(out)) return out;
  const chord = (k) => [[261.63, 329.63, 392.0], [220.0, 261.63, 329.63], [174.61, 220.0, 261.63], [196.0, 246.94, 293.66]][k];
  const f = (j) => `if(eq(floor(mod(t,16)/4),0),${chord(0)[j]},if(eq(floor(mod(t,16)/4),1),${chord(1)[j]},if(eq(floor(mod(t,16)/4),2),${chord(2)[j]},${chord(3)[j]})))`;
  const env = '(0.55+0.45*sin(PI*mod(t,4)/4))';
  const expr = `0.06*${env}*(sin(2*PI*${f(0)}*t)+0.8*sin(2*PI*${f(1)}*t)+0.6*sin(2*PI*${f(2)}*t)+0.3*sin(PI*${f(0)}*t))`;
  await ffmpeg(['-f', 'lavfi', '-i', `aevalsrc='${expr}|${expr}':s=48000:d=${Math.ceil(duration)}`,
    '-af', 'lowpass=f=1800,aecho=0.8:0.7:60:0.25,afade=t=in:d=1.5', '-c:a', 'aac', '-b:a', '160k', out]);
  return out;
}

export async function renderCover({ title, subtitle, out, brand = config.brand, handle = '', background = null }) {
  const dir = path.dirname(out);
  const t = filterPath(writeText(dir, 'capa-titulo.txt', wrap(title, 14)));
  const s = filterPath(writeText(dir, 'capa-sub.txt', wrap(subtitle ?? '', 24)));
  const hnd = filterPath(writeText(dir, 'capa-handle.txt', handle));
  const font = filterPath(config.media.fontFile); const fontR = filterPath(config.media.fontFileRegular);
  const input = background ? ['-i', background] : ['-f', 'lavfi', '-i', `gradients=s=${W}x${H}:c0=${hex(brand.primary)}:c1=${hex(brand.dark)}:n=2:seed=3:d=0.1`];
  const vf = [
    background ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},drawbox=x=0:y=0:w=iw:h=ih:color=black@0.4:t=fill` : 'null',
    `drawbox=x=90:y=ih*0.36-30:w=14:h=380:color=${hex(brand.accent)}@1:t=fill`,
    `drawtext=fontfile='${font}':textfile='${t}':fontsize=112:fontcolor=white:line_spacing=10:x=140:y=h*0.36`,
    `drawtext=fontfile='${fontR}':textfile='${s}':fontsize=54:fontcolor=white@0.92:x=140:y=h*0.36+300`,
    `drawbox=x=0:y=ih-110:w=iw:h=110:color=${hex(brand.primary)}@1:t=fill`,
    `drawtext=fontfile='${fontR}':textfile='${hnd}':fontsize=38:fontcolor=white:x=(w-text_w)/2:y=h-75`,
  ].join(',');
  await ffmpeg([...input, '-frames:v', '1', '-vf', vf, '-q:v', '2', out]);
  return out;
}

export async function renderSlide({ title, body, index, total, out, brand = config.brand, handle = '' }) {
  const dir = path.dirname(out);
  const t = filterPath(writeText(dir, `slide-${index}-t.txt`, wrap(title, 18)));
  const b = filterPath(writeText(dir, `slide-${index}-b.txt`, wrap(body, 34)));
  const c = filterPath(writeText(dir, `slide-${index}-c.txt`, `${index}/${total}   ${handle}`));
  const font = filterPath(config.media.fontFile); const fontR = filterPath(config.media.fontFileRegular);
  const first = index === 1;
  const bg = first ? hex(brand.primary) : 'white';
  const fg = first ? 'white' : hex(brand.dark);
  await ffmpeg(['-f', 'lavfi', '-i', `color=c=${bg}:s=1080x1350:d=0.1`, '-frames:v', '1', '-vf', [
    `drawbox=x=80:y=170:w=120:h=12:color=${hex(brand.accent)}@1:t=fill`,
    `drawtext=fontfile='${font}':textfile='${t}':fontsize=${first ? 96 : 72}:fontcolor=${fg}:line_spacing=10:x=80:y=230`,
    `drawtext=fontfile='${fontR}':textfile='${b}':fontsize=44:fontcolor=${fg}:line_spacing=16:x=80:y=${first ? 640 : 560}`,
    `drawtext=fontfile='${fontR}':textfile='${c}':fontsize=32:fontcolor=${first ? 'white' : hex(brand.primary)}:x=80:y=h-110`,
  ].join(','), '-q:v', '2', out]);
  return out;
}

/**
 * Renderiza o Reel final.
 * @param {object} p
 * @param {object} p.script roteiro aprovado
 * @param {Array<string|null>} p.clips arquivo de B-roll por segmento (gancho + cenas) ou null
 * @param {{file:string|null, words:Array}} p.narration
 */
export async function renderReel({ script, visual = {}, editPlan = {}, clips = [], narration = { file: null, words: [] }, outDir, brand = config.brand, handle = '' }) {
  fs.mkdirSync(outDir, { recursive: true });
  const work = path.join(outDir, 'tmp'); fs.mkdirSync(work, { recursive: true });
  const narrDur = narration.file ? (await probe(narration.file)).duration : null;
  const timeline = buildTimeline(script, { narrationDuration: narrDur, words: narration.words ?? [] });
  const total = timeline[timeline.length - 1].end;

  // 1) Cenas
  const sceneFiles = [];
  for (const [i, seg] of timeline.entries()) {
    sceneFiles.push(await renderScene(seg, i, timeline.length, { clip: clips[i] ?? null, dir: work, brand, handle }));
  }

  // 2) Legendas
  const words = narration.words?.length ? narration.words : estimateWords(timeline);
  const assFile = path.join(outDir, 'legendas.ass');
  fs.writeFileSync(assFile, buildAss(words, { emphasis: editPlan.emphasis_words ?? [], accent: brand.accent }));

  // 3) Trilha
  fs.mkdirSync(path.join(config.storageDir, 'cache'), { recursive: true });
  const music = config.media.musicFile && fs.existsSync(config.media.musicFile)
    ? config.media.musicFile
    : await generateLocalMusic(path.join(config.storageDir, 'cache', `trilha-local-${Math.ceil(total)}.m4a`), total + 2);

  // 4) Composição final: transições + legendas + áudio
  const inputs = sceneFiles.flatMap((f) => ['-i', f]);
  const transitions = editPlan.transitions ?? [];
  const parts = [];
  let last = '[0:v]';
  for (let i = 1; i < sceneFiles.length; i++) {
    const tr = transitions[i - 1] ?? 'fade';
    const label = i === sceneFiles.length - 1 ? '[vx]' : `[v${i}]`;
    parts.push(`${last}[${i}:v]xfade=transition=${tr}:duration=${XF}:offset=${timeline[i].start.toFixed(3)}${label}`);
    last = label;
  }
  if (sceneFiles.length === 1) parts.push('[0:v]null[vx]');
  parts.push(`[vx]ass='${filterPath(assFile)}':fontsdir='${filterPath(config.media.fontsDir)}',format=yuv420p[vout]`);

  const musicIdx = sceneFiles.length;
  const audioInputs = ['-stream_loop', '-1', '-i', music];
  const mv = narration.file ? (editPlan.music_volume ?? 0.12) : 0.35;
  if (narration.file) {
    audioInputs.push('-i', narration.file);
    const ni = musicIdx + 1;
    parts.push(`[${ni}:a]aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=0:${total.toFixed(3)},asplit=2[narr][sc]`);
    parts.push(`[${musicIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${mv},atrim=0:${total.toFixed(3)}[mus]`);
    parts.push('[mus][sc]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[duck]');
    parts.push(`[narr][duck]amix=inputs=2:duration=first:normalize=0,afade=t=out:st=${Math.max(0, total - 1.2).toFixed(3)}:d=1.2[aout]`);
  } else {
    parts.push(`[${musicIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${mv},atrim=0:${total.toFixed(3)},afade=t=out:st=${Math.max(0, total - 1.5).toFixed(3)}:d=1.5[aout]`);
  }

  const video = path.join(outDir, 'reel.mp4');
  await ffmpeg([...inputs, ...audioInputs, '-filter_complex', parts.join(';'), '-map', '[vout]', '-map', '[aout]',
    '-t', total.toFixed(3), '-r', String(FPS), '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'medium', '-crf', '21', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-movflags', '+faststart', video]);

  // 5) Capa
  const cover = await renderCover({ title: visual.cover?.title ?? script.hook.on_screen_text, subtitle: visual.cover?.subtitle ?? '', out: path.join(outDir, 'capa.jpg'), brand, handle });

  fs.rmSync(work, { recursive: true, force: true });
  const info = await probe(video);
  return { video, cover, subtitles: assFile, music, timeline, info };
}

// Requisitos de Reels da Content Publishing API (validação antes de publicar).
export function checkReelSpecs(info) {
  const errs = [];
  if (info.video?.codec !== 'h264') errs.push('Vídeo precisa ser H.264');
  if (info.video?.width !== 1080 || info.video?.height !== 1920) errs.push('Resolução precisa ser 1080×1920');
  if (info.audio && info.audio.codec !== 'aac') errs.push('Áudio precisa ser AAC');
  if (info.audio && info.audio.sample_rate > 48000) errs.push('Áudio no máximo 48 kHz');
  if (info.duration < 3 || info.duration > 900) errs.push('Duração precisa estar entre 3 s e 15 min');
  if (info.size > 300 * 1024 * 1024) errs.push('Arquivo acima de 300 MB');
  return errs;
}
