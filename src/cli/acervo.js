#!/usr/bin/env node
// Monta um acervo local de fundos aprovados (sem texto queimado), priorizando
// carros de luxo e motos. Os Reels de hora em hora usam primeiro os fundos
// ainda não usados do acervo, então nenhum fundo se repete até o acervo acabar.
//
// Antes de buscar, faz uma limpeza: tira do acervo os fundos listados em
// config/fundos-bloqueados.json e os que não passam nas regras atuais do tema.
//
// Uso: node src/cli/acervo.js [--total=100] [--temas=carros,motos] [--provedor=pixabay] [--so-limpar]
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { VideoLibrary } from '../broll/library.js';
import { matchesTheme } from '../broll/queries.js';
import { searchPixabay, upscaleFactor, MAX_UPSCALE } from '../broll/providers.js';
import { downloadFile, sha256 } from '../broll/library.js';
import { probe, motionScore, MIN_MOTION } from '../video/ffmpeg.js';
import { findCleanBackground } from './reel-fundo.js';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const [k, ...v] = a.slice(2).split('='); return [k, v.join('=') || true]; }));
const total = Number(flags.total ?? 100);
const themes = String(flags.temas ?? 'carros,motos').split(',');
const providers = flags.provedor ? String(flags.provedor).split(',') : ['pexels', 'pixabay', 'mixkit'];
const lib = new VideoLibrary(path.resolve(config.root, process.env.VIDEOS_DIR ?? 'assets/videos'));

const inThemes = () => lib.approved().filter((i) => themes.includes(i.theme) && matchesTheme(i.theme, i.keywords));

// Limpeza: bloqueados pela conferência visual e fundos fora das regras do tema.
const blockFile = path.join(config.root, 'config', 'fundos-bloqueados.json');
const blocked = fs.existsSync(blockFile) ? JSON.parse(fs.readFileSync(blockFile, 'utf8')) : {};
const isBlocked = (i) => (blocked[i.provider] ?? []).map(String).includes(String(i.providerId));
let removed = 0;
for (const i of lib.items.filter((x) => x.status === 'aprovado' && themes.includes(x.theme))) {
  const why = isBlocked(i) ? 'reprovado na conferência visual' : (!matchesTheme(i.theme, i.keywords) ? 'veículo não aparece em destaque nas palavras-chave' : null);
  if (!why) continue;
  fs.rmSync(lib.pathOf(i), { force: true });
  lib.upsert({ ...i, status: 'rejeitado', motivo: why });
  removed++;
  console.log(`  Removido ${lib.key(i)} (${i.theme}): ${why}`);
}
// Bloqueados que ainda não estão no catálogo também não serão baixados.
for (const [provider, ids] of Object.entries(blocked)) {
  if (!Array.isArray(ids)) continue;
  for (const providerId of ids.map(String)) if (!lib.get({ provider, providerId })) lib.upsert({ provider, providerId, status: 'rejeitado', motivo: 'reprovado na conferência visual' });
}
// Nitidez: fundos que precisariam ser ampliados (ex.: horizontal em 1080p) são
// trocados pela versão de maior resolução do mesmo vídeo (4K no Pixabay) ou removidos.
for (const i of lib.items.filter((x) => x.status === 'aprovado' && themes.includes(x.theme))) {
  if (upscaleFactor(i.width, i.height) <= MAX_UPSCALE) continue;
  let fixed = false;
  if (i.provider === 'pixabay' && process.env.PIXABAY_API_KEY) {
    try {
      const [hit] = await searchPixabay('', { key: process.env.PIXABAY_API_KEY, id: i.providerId });
      if (hit && upscaleFactor(hit.width, hit.height) <= MAX_UPSCALE) {
        const dest = lib.pathOf(i);
        await downloadFile(hit.url, dest);
        const info = await probe(dest);
        if (upscaleFactor(info.video?.width, info.video?.height) <= MAX_UPSCALE) {
          lib.upsert({ ...i, url: hit.url, width: info.video.width, height: info.video.height, hash: sha256(dest) });
          console.log(`  Trocado por versão nítida ${lib.key(i)}: ${info.video.width}×${info.video.height}`);
          fixed = true;
        }
      }
    } catch (e) { console.log(`  ${lib.key(i)}: ${e.message}`); }
  }
  if (fixed) continue;
  fs.rmSync(lib.pathOf(i), { force: true });
  lib.upsert({ ...i, status: 'rejeitado', motivo: `resolução ${i.width}×${i.height} amplia ${upscaleFactor(i.width, i.height).toFixed(2)}× em 1080×1920` });
  removed++;
  console.log(`  Removido ${lib.key(i)}: resolução baixa (${i.width}×${i.height})`);
}
// Movimento: o carro/moto precisa estar andando, como nos modelos.
for (const i of lib.items.filter((x) => x.status === 'aprovado' && themes.includes(x.theme))) {
  const motion = i.motion ?? await motionScore(lib.pathOf(i)).catch(() => null);
  if (motion === null) continue;
  if (motion >= MIN_MOTION) { if (i.motion === undefined) lib.upsert({ ...i, motion }); continue; }
  fs.rmSync(lib.pathOf(i), { force: true });
  lib.upsert({ ...i, motion, status: 'rejeitado', motivo: `veículo parado ou pouco movimento (${motion})` });
  removed++;
  console.log(`  Removido ${lib.key(i)}: pouco movimento (${motion} < ${MIN_MOTION})`);
}
if (removed) console.log(`Limpeza: ${removed} fundos removidos.`);
if (flags['so-limpar']) { console.log(`Acervo: ${inThemes().length} fundos aprovados.`); process.exit(0); }
console.log(`Acervo atual: ${inThemes().length} fundos aprovados de ${themes.join(' e ')}. Meta: ${total}.`);

let misses = 0; let t = 0;
while (inThemes().length < total && misses < themes.length * 2) {
  const theme = themes[t++ % themes.length];
  // Considera "usados" todos os já aprovados, para forçar a busca de fundos novos.
  const used = new Set(lib.items.filter((i) => i.status === 'aprovado').map((i) => lib.key(i)));
  try {
    const bg = await findCleanBackground({ lib, theme, search: null, providers, usedInBatch: used, maxDownloads: 4, pages: [1, 2, 3, 4, 5] });
    if (used.has(lib.key(bg))) { misses++; continue; }
    misses = 0;
    console.log(`  [${inThemes().length}/${total}] ${theme}: ${bg.provider} #${bg.providerId} (${bg.author})`);
  } catch (e) {
    misses++;
    console.log(`  ${theme}: ${e.message}`);
  }
}
const n = inThemes().length;
const byTheme = themes.map((th) => `${th}: ${inThemes().filter((i) => i.theme === th).length}`).join(', ');
console.log(`\nAcervo: ${n} fundos aprovados (${byTheme}). Pasta: ${lib.dir}`);
if (n < total) console.log('As buscas não renderam mais fundos novos agora. Rode de novo mais tarde ou adicione termos em src/broll/queries.js.');
