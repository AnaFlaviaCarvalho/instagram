// Reel de "texto sobre fundo": vídeo real em 1080×1920 com zoom leve, fundo
// escurecido e texto branco centralizado em blocos, com contorno preto e sombra.
//   Modelo A (estático): todo o texto aparece desde o início.
//   Modelo B (dinâmico): o título fica no topo e os blocos entram em sequência.
// O layout é calculado antes de renderizar: nada sai da área segura do Instagram
// nem se sobrepõe. Se não couber, a fonte diminui; no limite, os blocos viram cenas.
import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg, probe, filterPath } from './ffmpeg.js';

export const W = 1080; export const H = 1920; export const FPS = 30;

export const DEFAULT_STYLE = {
  fontTitle: null,            // caminho do TTF do título (padrão: Montserrat 800)
  fontBody: null,             // caminho do TTF dos blocos (padrão: Montserrat 800)
  fontSignature: null,        // assinatura (padrão: Montserrat 500)
  titleSize: 86,
  blockSize: 68,
  minSize: 40,
  color: 'white',
  borderColor: 'black',
  borderWidth: 6,
  shadow: 5,
  shadowColor: 'black@0.55',
  lineHeight: 1.2,            // múltiplo do tamanho da fonte
  blockGap: 34,               // espaço entre blocos (px)
  titleGap: 70,               // espaço entre título e blocos (px)
  marginX: 110,               // margens laterais
  safeTop: 250,               // topo reservado à interface do Instagram
  safeBottom: 430,            // rodapé reservado (legenda, botões)
  position: 'center',         // center | top
  uppercaseTitle: true,
  darken: 0.30,               // opacidade da camada preta sobre o vídeo
  zoom: 0.07,                 // zoom total ao longo do vídeo (7%)
  fit: 'crop',                // crop (preenche cortando) | pad (vídeo inteiro com fundo desfocado)
  signature: '',
  signatureSize: 34,
  blockInterval: 1.8,         // modelo B: segundos entre blocos
  fadeIn: 0.35,
};

// Largura aproximada do texto em Montserrat 800 (conservadora para não cortar).
export function textWidth(s, size) {
  let w = 0;
  for (const ch of s) {
    if (ch === ' ') w += 0.30;
    else if (/[MWÇ@%]/.test(ch)) w += 0.98;
    else if (/[A-ZÁÀÂÃÉÊÍÓÔÕÚ]/.test(ch)) w += 0.78;
    else if (/[mw]/.test(ch)) w += 0.92;
    else if (/[iljI.,:;!'|]/.test(ch)) w += 0.34;
    else if (/[0-9$]/.test(ch)) w += 0.70;
    else w += 0.64;
  }
  return w * size;
}

export function wrapToWidth(text, size, maxW) {
  // Quebras de linha explícitas (\n) são respeitadas; cada parágrafo é quebrado pela largura.
  const lines = [];
  // Valores como "R$ 100 mil" nunca são quebrados no meio.
  const glued = String(text).replace(/R\$\s+\d[\d.,]*(\s+(mil|milhão|milhões))?/g, (m) => m.replace(/\s+/g, '\u0001'));
  for (const para of glued.split(/\n/)) {
    const words = para.split(/[ \t]+/).filter(Boolean);
    let line = '';
    for (const w of words) {
      const cand = line ? `${line} ${w}` : w;
      if (line && textWidth(cand, size) > maxW) { lines.push(line); line = w; } else line = cand;
    }
    if (line) lines.push(line);
    // Evita palavra sozinha na última linha do parágrafo ("viúva").
    const n = lines.length;
    if (n >= 2 && !lines[n - 1].includes(' ')) {
      const prev = lines[n - 2].split(' ');
      if (prev.length > 2) {
        const moved = `${prev.pop()} ${lines[n - 1]}`;
        if (textWidth(moved.replace(/\u0001/g, ' '), size) <= maxW) { lines[n - 2] = prev.join(' '); lines[n - 1] = moved; }
      }
    }
  }
  for (let i = 0; i < lines.length; i++) lines[i] = lines[i].replace(/\u0001/g, ' ');
  const fits = lines.every((l) => textWidth(l, size) <= maxW);
  return { lines, fits };
}

// Calcula linhas, tamanhos e posições. Retorna { groups: [{ title, blocks }] , size }.
export function layoutText({ title, blocks }, style = DEFAULT_STYLE) {
  const s = { ...DEFAULT_STYLE, ...style };
  const maxW = W - 2 * s.marginX;
  const sigH = s.signature ? s.signatureSize * 1.6 : 0;
  const areaTop = s.safeTop; const areaBottom = H - s.safeBottom - sigH;
  const areaH = areaBottom - areaTop;
  const t = s.uppercaseTitle ? String(title).toUpperCase() : String(title);

  const measure = (scale, blockList) => {
    const ts = Math.max(s.minSize, Math.round(s.titleSize * scale));
    const bs = Math.max(s.minSize, Math.round(s.blockSize * scale));
    const tw = wrapToWidth(t, ts, maxW);
    const bw = blockList.map((b) => wrapToWidth(b, bs, maxW));
    const lhT = ts * s.lineHeight; const lhB = bs * s.lineHeight;
    const height = tw.lines.length * lhT + (bw.length ? s.titleGap : 0)
      + bw.reduce((a, b) => a + b.lines.length * lhB, 0) + Math.max(0, bw.length - 1) * s.blockGap;
    const fits = tw.fits && bw.every((b) => b.fits) && height <= areaH && tw.lines.length <= 4;
    return { ts, bs, tw, bw, lhT, lhB, height, fits };
  };

  // 1) Reduz a fonte até caber tudo numa cena.
  const minScale = s.minSize / Math.max(s.titleSize, s.blockSize);
  let m = null;
  for (let scale = 1; scale >= minScale - 1e-9; scale -= 0.04) { m = measure(scale, blocks); if (m.fits) break; }

  // 2) Se ainda não couber, divide os blocos em cenas (o título se repete em cada uma).
  let groups = [blocks];
  if (!m.fits) {
    groups = []; let cur = [];
    for (const b of blocks) {
      const test = measure(0.8, [...cur, b]);
      if (!test.fits && cur.length) { groups.push(cur); cur = [b]; } else cur.push(b);
    }
    if (cur.length) groups.push(cur);
    // mesma escala para todas as cenas: a maior que serve para todas
    for (let scale = 1; scale >= minScale - 1e-9; scale -= 0.04) {
      if (groups.every((g) => measure(scale, g).fits)) { m = { scale }; break; }
    }
    if (!m.scale) throw new Error(`Texto não cabe na área segura mesmo com fonte ${s.minSize}px: encurte "${title}".`);
  }
  const scale = m.scale ?? (m.ts / s.titleSize);

  const out = groups.map((g) => {
    const r = measure(m.scale ?? scale, g);
    let y = s.position === 'top' ? areaTop : areaTop + (areaH - r.height) / 2;
    const titleLines = r.tw.lines.map((text) => { const l = { text, size: r.ts, y: Math.round(y) }; y += r.lhT; return l; });
    if (r.bw.length) y += s.titleGap;
    const blockLines = r.bw.map((b, i) => {
      const lines = b.lines.map((text) => { const l = { text, size: r.bs, y: Math.round(y) }; y += r.lhB; return l; });
      if (i < r.bw.length - 1) y += s.blockGap;
      return lines;
    });
    return { titleLines, blockLines, bottom: Math.round(y) };
  });
  return { groups: out, signatureY: Math.round(areaBottom + sigH * 0.3), areaTop, areaBottom, maxW };
}

// Linha do tempo de cada linha de texto conforme o modelo.
export function scheduleText(layout, { model = 'A', duration, style = DEFAULT_STYLE }) {
  const s = { ...DEFAULT_STYLE, ...style };
  const g = layout.groups; const per = duration / g.length;
  const items = [];
  g.forEach((grp, gi) => {
    const start = gi * per; const end = gi === g.length - 1 ? duration : (gi + 1) * per;
    grp.titleLines.forEach((l) => items.push({ ...l, kind: 'title', start, end }));
    const n = grp.blockLines.length;
    const step = model === 'B' ? Math.min(s.blockInterval, Math.max(0.6, (end - start - 2.5) / Math.max(1, n))) : 0;
    grp.blockLines.forEach((lines, bi) => {
      const st = model === 'B' ? start + 0.6 + bi * step : start;
      lines.forEach((l) => items.push({ ...l, kind: 'block', start: st, end }));
    });
  });
  return items;
}

function drawtextFilter(item, file, font, s, duration) {
  const fade = s.fadeIn;
  const alpha = item.start > 0.01 ? `:alpha='if(lt(t,${item.start.toFixed(2)}),0,min(1,(t-${item.start.toFixed(2)})/${fade}))'` : '';
  const enable = item.start > 0.01 || item.end < duration - 0.01 ? `:enable='between(t,${item.start.toFixed(2)},${item.end.toFixed(2)})'` : '';
  return `drawtext=fontfile='${filterPath(font)}':textfile='${filterPath(file)}':expansion=none:fontsize=${item.size}:fontcolor=${s.color}`
    + `:borderw=${s.borderWidth}:bordercolor=${s.borderColor}:shadowx=${s.shadow}:shadowy=${s.shadow}:shadowcolor=${s.shadowColor}`
    + `:x=(w-text_w)/2:y=${item.y}${enable}${alpha}`;
}

/**
 * Renderiza o Reel.
 * @param {object} p
 * @param {string} p.clip vídeo de fundo
 * @param {string} p.title título
 * @param {string[]} p.blocks blocos de texto
 * @param {'A'|'B'} p.model
 * @param {number} p.duration 6 a 15 s
 * @param {string} p.out caminho do MP4
 * @param {string|null} p.music trilha opcional (com licença)
 */
export async function renderTextReel({ clip, title, blocks, model = 'A', duration = 10, out, music = null, style = {}, fonts }) {
  const s = { ...DEFAULT_STYLE, ...style };
  duration = Math.min(15, Math.max(6, duration));
  const info = await probe(clip);
  const work = `${out}.tmp`; fs.mkdirSync(work, { recursive: true });

  // Trecho: começa depois do início (evita cortes de abertura) se o clipe for longo o bastante.
  const spare = info.duration - duration;
  const startAt = spare > 2 ? Math.min(spare - 0.5, Math.max(0.5, spare * 0.3)) : 0;
  const loop = info.duration < duration + 0.2;

  const layout = layoutText({ title, blocks }, s);
  const items = scheduleText(layout, { model, duration, style: s });
  const fontT = s.fontTitle ?? fonts.title; const fontB = s.fontBody ?? fonts.body; const fontS = s.fontSignature ?? fonts.signature;
  const texts = items.map((it, i) => {
    const f = path.join(work, `linha-${i}.txt`); fs.writeFileSync(f, it.text);
    return drawtextFilter(it, f, it.kind === 'title' ? fontT : fontB, s, duration);
  });
  if (s.signature) {
    const f = path.join(work, 'assinatura.txt'); fs.writeFileSync(f, s.signature);
    texts.push(`drawtext=fontfile='${filterPath(fontS)}':textfile='${filterPath(f)}':expansion=none:fontsize=${s.signatureSize}:fontcolor=white@0.92`
      + `:borderw=3:bordercolor=black@0.8:x=(w-text_w)/2:y=${layout.signatureY}`);
  }

  const frames = Math.round(duration * FPS);
  // Zoom progressivo suave: aumenta a escala quadro a quadro e recorta no centro.
  const zoomExpr = `1+${s.zoom}*n/${frames}`;
  const zoom = `scale=w='trunc(${W}*(${zoomExpr})/2)*2':h='trunc(${H}*(${zoomExpr})/2)*2':eval=frame:flags=lanczos,crop=${W}:${H}`;
  const base = s.fit === 'pad'
    ? `split=2[bg][fg];[bg]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=40[bgb];[fg]scale=${W}:${H}:force_original_aspect_ratio=decrease[fgs];[bgb][fgs]overlay=(W-w)/2:(H-h)/2`
    : `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H}`;
  const vchain = [
    `[0:v]fps=${FPS},${base},setsar=1`,
    zoom,
    `eq=brightness=-0.03:saturation=0.95`,
    `drawbox=x=0:y=0:w=iw:h=ih:color=black@${s.darken}:t=fill`,
    ...texts,
    'format=yuv420p[v]',
  ].join(',');

  const args = [...(loop ? ['-stream_loop', '-1'] : []), '-ss', startAt.toFixed(2), '-i', clip];
  let amap = [];
  if (music) {
    args.push('-stream_loop', '-1', '-i', music);
    amap = ['-filter_complex', `${vchain};[1:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.6,afade=t=in:d=0.5,afade=t=out:st=${(duration - 1.2).toFixed(2)}:d=1.2[a]`, '-map', '[v]', '-map', '[a]', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000'];
  } else if (info.audio) {
    amap = ['-filter_complex', `${vchain};[0:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.5,afade=t=out:st=${(duration - 1).toFixed(2)}:d=1[a]`, '-map', '[v]', '-map', '[a]', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000'];
  } else {
    amap = ['-filter_complex', vchain, '-map', '[v]'];
  }
  await ffmpeg([...args, ...amap, '-t', duration.toFixed(3), '-r', String(FPS), '-c:v', 'libx264', '-profile:v', 'high',
    '-preset', 'slow', '-crf', '16', '-maxrate', '20M', '-bufsize', '40M', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
  fs.rmSync(work, { recursive: true, force: true });
  return { out, layout, items, startAt, source: info, info: await probe(out) };
}

// Quadro de prévia (JPEG) em um instante do Reel.
export async function snapshot(video, t, out) {
  await ffmpeg(['-ss', String(t), '-i', video, '-frames:v', '1', '-q:v', '2', out]);
  return out;
}
