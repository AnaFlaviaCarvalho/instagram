#!/usr/bin/env node
// Gera Reels de "texto sobre fundo real" sem depender do banco nem da fila:
//   busca vídeos no Pexels/Pixabay → baixa → descarta os que têm texto queimado →
//   escolhe um fundo → gera título e legenda inéditos → renderiza → exporta.
//
// Uso:
//   node src/cli/reel-fundo.js [--quantidade=1|5|10|20] [--modelo=A|B] [--tema=carros|motos|estradas|cidades|imoveis|paisagens]
//                              [--busca="casa moderna"] [--provedor=pexels|pixabay] [--duracao=10] [--arquivo=meu-video.mp4]
//   --arquivo: modo demonstração com um vídeo local (sem chave de API).
//   --roteiro=config/roteiro-fixo.json: usa exatamente o texto e a legenda do arquivo (sem variações),
//     alternando os temas de fundo do arquivo. Com REELS_DELIVERY_DIR, copia só o vídeo (a legenda é fixa) para
//     essa pasta (ex.: iCloud Drive) para baixar no celular.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { probe, motionScore, MIN_MOTION } from '../video/ffmpeg.js';
import { renderTextReel, snapshot } from '../video/overlay.js';
import { searchAll, filterCandidates, LICENSES, upscaleFactor, MAX_UPSCALE } from '../broll/providers.js';
import { detectBurnedText, hasTesseract } from '../broll/textcheck.js';
import { VideoLibrary, downloadFile, sha256 } from '../broll/library.js';
import { THEMES, queriesFor, matchesTheme } from '../broll/queries.js';
import { buildCaption, choosePack, TitleHistory, HASHTAGS, loadCommercialData } from '../reels/content.js';
import { analyzeCompliance, validateCaption } from '../core/compliance.js';

const ROOT = config.root;
const OUT = path.resolve(ROOT, process.env.REELS_OUTPUT_DIR ?? 'output/reels');
const VIDEOS = path.resolve(ROOT, process.env.VIDEOS_DIR ?? 'assets/videos');
const SIGNATURE = process.env.REEL_SIGNATURE ?? 'Ana Guingo | Consultora Ademicon Petrópolis';
const log = (m) => console.log(m);

function parseFlags(argv) {
  return Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => { const [k, ...v] = a.slice(2).split('='); return [k, v.length ? v.join('=') : true]; }));
}

const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);

// Procura, baixa e aprova um fundo limpo para o tema. Reaproveita vídeos já aprovados no banco local.
export async function findCleanBackground({ lib, theme, search, providers, usedInBatch, maxDownloads = 6, pages = [1] }) {
  const keywords = search ? [search] : (THEMES[theme] ?? []);
  const reuse = lib.approved({ keywords }).filter((i) => !usedInBatch.has(lib.key(i)) && (!theme || i.theme === theme || search) && (search || matchesTheme(theme, i.keywords)));
  const fresh = reuse.find((i) => (i.usos ?? 0) === 0);
  if (fresh) return fresh;

  const pexelsKey = process.env.PEXELS_API_KEY; const pixabayKey = process.env.PIXABAY_API_KEY;
  if (!pexelsKey && !pixabayKey && !providers.includes('mixkit')) {
    if (reuse.length) return reuse[0];
    throw new Error('Nenhuma chave configurada. Coloque PEXELS_API_KEY e/ou PIXABAY_API_KEY no .env, ou use --arquivo=video.mp4 (modo demonstração).');
  }
  const ocr = await hasTesseract();
  if (!ocr) log('  Aviso: Tesseract não instalado, a checagem de texto por OCR será pulada (confira a prévia). Veja o README.');

  let downloads = 0;
  const plan = shuffle(queriesFor(search ?? theme)).flatMap((q) => pages.map((page) => ({ q, page })));
  for (const { q, page } of plan) {
    log(`  Buscando "${q}"${page > 1 ? ` (página ${page})` : ''}...`);
    const all = await searchAll(q, { pexelsKey, pixabayKey, providers, page, log });
    const cands = shuffle(filterCandidates(all, { exclude: lib.rejectedKeys() })).filter((c) => !lib.get(c) || lib.get(c).status !== 'aprovado' || !usedInBatch.has(lib.key(c)))
      .filter((c) => search || matchesTheme(theme, c.keywords))
      // Vertical primeiro: vídeo horizontal recortado para 9:16 perde volante/guidão nas laterais.
      .sort((a, b) => (b.height >= b.width) - (a.height >= a.width));
    log(`    ${all.length} resultados, ${cands.length} sem indício de texto e com o tema em destaque`);
    for (const c of cands) {
      const known = lib.get(c);
      if (known?.status === 'aprovado' && !usedInBatch.has(lib.key(c)) && !(known.usos > 0)) return known;
      if (known) continue; // já usado ou rejeitado: procura um fundo novo
      if (downloads >= maxDownloads) break;
      const file = `${c.provider}-${c.providerId}.mp4`;
      const dest = path.join(lib.dir, file);
      log(`    Baixando ${c.provider} #${c.providerId} (${c.width}×${c.height}, ${c.duration}s, ${c.author})`);
      try { await downloadFile(c.url, dest); } catch (e) { log(`    ${e.message}`); continue; }
      downloads++;
      const info = await probe(dest);
      const up = upscaleFactor(info.video?.width, info.video?.height);
      if (up > MAX_UPSCALE || info.duration < 6) {
        const res = `${info.video?.width}×${info.video?.height}`;
        lib.upsert({ provider: c.provider, providerId: c.providerId, page: c.page, status: 'rejeitado', motivo: `resolução ${res} (ampliação ${up.toFixed(2)}×) ou duração ${info.duration.toFixed(1)}s insuficiente` });
        fs.rmSync(dest, { force: true });
        log(`    Descartado: resolução baixa para 1080×1920 (${res}) ou curto (${info.duration.toFixed(1)}s)`);
        continue;
      }
      const hash = sha256(dest);
      const dup = lib.items.find((i) => i.hash === hash && lib.key(i) !== lib.key(c));
      const check = await detectBurnedText(dest, info.duration);
      const motion = await motionScore(dest).catch(() => null);
      const entry = {
        provider: c.provider, providerId: c.providerId, page: c.page, url: c.url, author: c.author, authorUrl: c.authorUrl,
        license: c.license, downloadedAt: new Date().toISOString(), width: info.video?.width, height: info.video?.height,
        duration: Number(info.duration.toFixed(2)), keywords: c.keywords, query: q, theme, hash, file,
        textCheck: check, motion,
      };
      const still = motion !== null && motion < MIN_MOTION;
      if (dup || check.hasText || still) {
        const motivo = dup ? `duplicado de ${lib.key(dup)}` : check.hasText ? `texto no vídeo: ${check.words.join(', ')}` : `veículo parado ou pouco movimento (${motion})`;
        lib.upsert({ ...entry, status: 'rejeitado', motivo });
        fs.rmSync(dest, { force: true });
        log(`    Descartado: ${motivo}`);
        continue;
      }
      log(`    Aprovado${check.checked ? ' (OCR sem texto)' : ' (OCR indisponível)'}`);
      return lib.upsert({ ...entry, status: 'aprovado' });
    }
  }
  if (reuse.length) return reuse[0];
  throw new Error(`Não encontrei vídeo limpo para "${search ?? theme}". Tente outro tema ou --busca.`);
}

async function localBackground(lib, file) {
  const src = path.resolve(file);
  if (!fs.existsSync(src)) throw new Error(`Arquivo não encontrado: ${src}`);
  const hash = sha256(src);
  const name = `local-${hash.slice(0, 12)}${path.extname(src) || '.mp4'}`;
  const dest = path.join(lib.dir, name);
  if (!fs.existsSync(dest)) fs.copyFileSync(src, dest);
  const info = await probe(dest);
  return lib.upsert({ width: info.video?.width, height: info.video?.height, duration: Number(info.duration.toFixed(2)), provider: 'local', providerId: hash.slice(0, 12), page: '', url: src, author: 'arquivo local', license: LICENSES.local,
    downloadedAt: new Date().toISOString(), hash, file: name, status: 'aprovado', keywords: path.basename(src), theme: null });
}

function pickMusic() {
  const dir = path.join(ROOT, 'assets', 'music');
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter((f) => /\.(mp3|m4a|aac|wav)$/i.test(f));
  return files.length ? path.join(dir, files[Math.floor(Math.random() * files.length)]) : null;
}

function loadScript(file) {
  const r = JSON.parse(fs.readFileSync(path.resolve(ROOT, file), 'utf8'));
  return { title: r.titulo, blocks: r.blocos, caption: r.legenda, themes: r.temas ?? ['carros', 'motos'], model: r.modelo, duration: r.duracao, fixed: true };
}

export async function generateReel({ lib, history, flags, usedInBatch, index }) {
  const commercial = loadCommercialData(ROOT);
  const theme = flags.tema && THEMES[flags.tema] ? flags.tema : null;
  const script = flags.roteiro ? loadScript(flags.roteiro) : null;
  // Roteiro fixo: alterna os temas (carros, motos, ...) a cada vídeo gerado.
  const pack = script ? { ...script, theme: script.themes[(history.items.length) % script.themes.length] } : choosePack({ history, theme, commercial });
  const bgTheme = flags.busca ? null : (theme ?? pack.theme);
  log(`\n[${index}] "${pack.title}" — fundo: ${flags.busca ?? bgTheme}`);

  const providers = flags.provedor ? String(flags.provedor).split(',') : ['pexels', 'pixabay', 'mixkit'];
  const bg = flags.arquivo ? await localBackground(lib, flags.arquivo)
    : await findCleanBackground({ lib, theme: bgTheme, search: flags.busca ?? null, providers, usedInBatch });
  usedInBatch.add(lib.key(bg));

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
  const id = `${stamp}-${String(index).padStart(2, '0')}`;
  const dir = path.join(OUT, id); fs.mkdirSync(dir, { recursive: true });
  const model = String(flags.modelo ?? pack.model ?? (index % 2 ? 'A' : 'B')).toUpperCase() === 'B' ? 'B' : 'A';
  const duration = Number(flags.duracao ?? pack.duration ?? 10);

  const fonts = { title: config.media.fontFile, body: config.media.fontFile, signature: config.media.fontFileRegular };
  const r = await renderTextReel({ clip: lib.pathOf(bg), title: pack.title, blocks: pack.blocks, model, duration, out: path.join(dir, 'video.mp4'),
    music: pickMusic(), style: script ? { signature: '', uppercaseTitle: false, titleSize: 74, blockSize: 58, blockGap: 30, titleGap: 50, darken: 0.12, zoom: 0.03 } : { signature: SIGNATURE }, fonts });
  await snapshot(r.out, Math.min(duration - 0.5, duration * 0.8).toFixed(2), path.join(dir, 'previa.jpg'));

  const caption = script ? script.caption : buildCaption({ signature: '' });
  const hashtags = script ? [] : HASHTAGS;
  const legenda = hashtags.length ? `${caption}\n\n${hashtags.map((h) => `#${h}`).join(' ')}\n` : `${caption}\n`;
  const compliance = analyzeCompliance({ caption, script: { hook: { on_screen_text: `${pack.title} ${pack.blocks.join(' ')}` } } });
  const captionErrors = validateCaption(legenda);
  if (compliance.blocked && !script) throw new Error(`Conteúdo bloqueado pela conformidade: ${compliance.violations.join('; ')}`);

  fs.writeFileSync(path.join(dir, 'legenda.txt'), legenda);
  const metadata = {
    id, titulo: pack.title, blocos: pack.blocks, modelo: model, legenda: caption, hashtags,
    fonte_video: { provedor: bg.provider, id: bg.providerId, pagina: bg.page, autor: bg.author, autor_url: bg.authorUrl ?? '',
      licenca: bg.license, arquivo: bg.file, hash: bg.hash, resolucao: `${bg.width}x${bg.height}`, trecho_inicio_s: Number(r.startAt.toFixed(2)),
      checagem_texto: bg.textCheck ?? { checked: false } },
    licenca: bg.license,
    video: { arquivo: 'video.mp4', resolucao: `${r.info.video.width}x${r.info.video.height}`, codec: r.info.video.codec, fps: 30,
      duracao_s: Number(r.info.duration.toFixed(2)), audio: r.info.audio ? r.info.audio.codec : 'sem áudio' },
    conformidade: { sinalizacoes: compliance.flags, exige_revisao_humana: compliance.requiresHumanApproval, erros_legenda: captionErrors },
    identidade: SIGNATURE,
    criado_em: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify(metadata, null, 2));
  lib.markUsed(lib.get(bg), id);
  history.add(pack.title, id);
  const delivery = process.env.REELS_DELIVERY_DIR;
  if (delivery) {
    // Pasta sincronizada com o celular (ex.: iCloud Drive): vídeo e legenda com nome por data e hora.
    const name = `Reel ${new Date().toLocaleString('sv-SE', { timeZone: config.timezone }).slice(0, 16).replace(' ', ' ').replace(':', 'h')}`;
    fs.mkdirSync(delivery, { recursive: true });
    fs.copyFileSync(r.out, path.join(delivery, `${name}.mp4`));
    // Roteiro fixo: a legenda é sempre a mesma, então só o vídeo vai para a pasta
    // (e as legendas .txt antigas saem dela).
    if (script) {
      for (const f of fs.readdirSync(delivery)) if (/^Reel .* - legenda\.txt$/.test(f)) fs.rmSync(path.join(delivery, f), { force: true });
    } else fs.writeFileSync(path.join(delivery, `${name} - legenda.txt`), legenda);
    log(`    Entregue em: ${path.join(delivery, `${name}.mp4`)}`);
    // Guarda só os N vídeos mais recentes na pasta de entrega (padrão 10), para não lotar a nuvem.
    const keep = Number(process.env.REELS_DELIVERY_KEEP ?? 10);
    const vids = fs.readdirSync(delivery).filter((f) => /^Reel .*\.mp4$/.test(f)).sort();
    for (const old of vids.slice(0, Math.max(0, vids.length - keep))) {
      fs.rmSync(path.join(delivery, old), { force: true });
      fs.rmSync(path.join(delivery, old.replace(/\.mp4$/, ' - legenda.txt')), { force: true });
    }
  }
  log(`    Pronto: ${dir}`);
  return { dir, metadata };
}

export async function runBatch(flags = {}) {
  const n = Number(flags.quantidade ?? 1);
  if (![1, 5, 10, 20].includes(n)) throw new Error('Use --quantidade=1, 5, 10 ou 20');
  const lib = new VideoLibrary(VIDEOS);
  const history = new TitleHistory(path.join(ROOT, 'output', 'metadata', 'historico-titulos.json'));
  const usedInBatch = new Set(); const done = []; const failed = [];
  for (let i = 1; i <= n; i++) {
    try { done.push(await generateReel({ lib, history, flags, usedInBatch, index: i })); } catch (e) { failed.push(e.message); log(`    Erro: ${e.message}`); }
  }
  log(`\n${done.length} de ${n} Reels gerados em ${OUT}${failed.length ? ` · ${failed.length} falharam` : ''}`);
  return { done, failed };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('reel-fundo.js')) {
  runBatch(parseFlags(process.argv.slice(2))).then((r) => { if (!r.done.length) process.exitCode = 1; })
    .catch((e) => { console.error('Erro:', e.message); process.exitCode = 1; });
}
