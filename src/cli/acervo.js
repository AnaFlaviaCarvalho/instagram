#!/usr/bin/env node
// Monta um acervo local de fundos aprovados (sem texto queimado), priorizando
// carros de luxo e motos. Os Reels de hora em hora usam primeiro os fundos
// ainda não usados do acervo, então nenhum fundo se repete até o acervo acabar.
//
// Uso: node src/cli/acervo.js [--total=100] [--temas=carros,motos] [--provedor=pixabay]
import path from 'node:path';
import { config } from '../config.js';
import { VideoLibrary } from '../broll/library.js';
import { matchesTheme } from '../broll/queries.js';
import { findCleanBackground } from './reel-fundo.js';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const [k, ...v] = a.slice(2).split('='); return [k, v.join('=') || true]; }));
const total = Number(flags.total ?? 100);
const themes = String(flags.temas ?? 'carros,motos').split(',');
const providers = flags.provedor ? [flags.provedor] : ['pexels', 'pixabay'];
const lib = new VideoLibrary(path.resolve(config.root, process.env.VIDEOS_DIR ?? 'assets/videos'));

const inThemes = () => lib.approved().filter((i) => themes.includes(i.theme) && matchesTheme(i.theme, `${i.keywords} ${i.query}`));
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
