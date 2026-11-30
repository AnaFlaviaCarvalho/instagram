// Testes sem rede e sem banco: provedores, filtros, OCR, layout e legenda.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickBestFile, textHintsIn, pexelsSlugWords, searchPexels, searchPixabay, filterCandidates } from '../src/broll/providers.js';
import { parseTesseractTsv } from '../src/broll/textcheck.js';
import { toEnglish, queriesFor } from '../src/broll/queries.js';
import { layoutText, scheduleText, textWidth, W, H, DEFAULT_STYLE } from '../src/video/overlay.js';
import { PACKS, buildCaption, choosePack } from '../src/reels/content.js';
import { analyzeCompliance } from '../src/core/compliance.js';

const fakeFetch = (body) => async () => ({ ok: true, json: async () => body });

test('escolhe o arquivo que preenche 1080×1920 sem ampliar (vertical 1080p ou horizontal 4K)', () => {
  const f = pickBestFile([
    { url: 'a', width: 3840, height: 2160 }, { url: 'b', width: 1920, height: 1080 },
    { url: 'c', width: 640, height: 360 }, { url: 'd', width: 1080, height: 1920 },
  ]);
  assert.equal(f.url, 'd');
  assert.equal(pickBestFile([{ url: 'a', width: 3840, height: 2160 }, { url: 'b', width: 1920, height: 1080 }]).url, 'a');
});

test('metadados com indício de texto são descartados', () => {
  assert.deepEqual(textHintsIn('car, road, night'), []);
  assert.ok(textHintsIn('neon sign city night').includes('neon sign'));
  assert.ok(textHintsIn('Subscribe button animation').includes('subscribe'));
  assert.equal(pexelsSlugWords('https://www.pexels.com/video/a-car-driving-at-night-12345/'), 'a car driving at night');
});

test('Pexels e Pixabay normalizam resultados', async () => {
  const px = await searchPexels('car', { key: 'k', fetchImpl: fakeFetch({ videos: [
    { id: 1, url: 'https://www.pexels.com/video/car-on-road-1/', duration: 12, user: { name: 'Ana' }, video_files: [{ link: 'x', file_type: 'video/mp4', width: 1080, height: 1920 }] },
    { id: 2, url: 'https://www.pexels.com/video/text-animation-2/', duration: 12, user: { name: 'B' }, video_files: [{ link: 'y', file_type: 'video/mp4', width: 1080, height: 1920 }] },
  ] }) });
  assert.equal(px.length, 2);
  assert.equal(filterCandidates(px).length, 1);
  const pb = await searchPixabay('car', { key: 'k', fetchImpl: fakeFetch({ hits: [
    { id: 9, pageURL: 'p', user: 'u', user_id: 3, tags: 'car, road', duration: 4, videos: { medium: { url: 'm', width: 1280, height: 720 } } },
  ] }) });
  assert.equal(pb[0].provider, 'pixabay');
  assert.equal(filterCandidates(pb).length, 0, 'menos de 6 s é descartado');
});

test('OCR: só palavras legíveis contam', () => {
  const head = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext';
  const row = (h, conf, t) => `5\t1\t1\t1\t1\t1\t0\t0\t100\t${h}\t${conf}\t${t}`;
  const words = parseTesseractTsv([head, row(40, 95, 'SUBSCRIBE'), row(40, 30, 'ruido'), row(40, 90, '~~'), row(5, 96, 'tiny')].join('\n'));
  assert.deepEqual(words.map((w) => w.text), ['SUBSCRIBE']);
});

test('termos em português viram inglês', () => {
  assert.equal(toEnglish('casa moderna'), 'house modern');
  assert.equal(toEnglish('moto na estrada'), 'motorcycle road');
  assert.ok(queriesFor('imóveis').includes('modern house exterior'));
});

test('layout: todos os títulos cabem na área segura sem sobreposição', () => {
  const s = { ...DEFAULT_STYLE, signature: 'Ana Guingo | Consultora Ademicon Petrópolis' };
  for (const p of PACKS) {
    const lay = layoutText(p, s);
    for (const g of lay.groups) {
      const lines = [...g.titleLines, ...g.blockLines.flat()];
      for (const l of lines) {
        assert.ok(textWidth(l.text, l.size) <= W - 2 * s.marginX, `largura: ${l.text}`);
        assert.ok(l.y >= s.safeTop && l.y + l.size * s.lineHeight <= H - s.safeBottom, `altura: ${l.text}`);
      }
      for (let i = 1; i < lines.length; i++) assert.ok(lines[i].y >= lines[i - 1].y + lines[i - 1].size, 'sem sobreposição');
    }
  }
});

test('texto longo reduz a fonte e, no limite, vira mais cenas', () => {
  const long = { title: 'Um título bem comprido para testar a quebra automática de linhas', blocks: Array.from({ length: 9 }, (_, i) => `Bloco número ${i + 1} com várias palavras para ocupar espaço`) };
  const lay = layoutText(long, DEFAULT_STYLE);
  assert.ok(lay.groups.length > 1);
  const items = scheduleText(lay, { model: 'B', duration: 12 });
  assert.ok(items.every((i) => i.start < i.end && i.end <= 12));
});

test('modelo B: blocos entram em sequência, título desde o início', () => {
  const lay = layoutText(PACKS[3], DEFAULT_STYLE);
  const items = scheduleText(lay, { model: 'B', duration: 10 });
  assert.ok(items.filter((i) => i.kind === 'title').every((i) => i.start === 0));
  const starts = [...new Set(items.filter((i) => i.kind === 'block').map((i) => i.start))];
  assert.equal(starts.length, PACKS[3].blocks.length);
  assert.ok(starts.every((s, i) => i === 0 || s > starts[i - 1]));
});

test('legenda: CTA, ressalvas, sem valores e sem promessas proibidas', () => {
  for (let k = 0; k < 30; k++) {
    let seed = k; const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const c = buildCaption({ signature: '', rnd });
    assert.match(c, /COMENTE EU QUERO/);
    assert.match(c, /taxa de administração/);
    assert.match(c, /não (existe|há) garantia de contemplação/);
    assert.doesNotMatch(c, /R\$\s?\d/);
    assert.equal(analyzeCompliance({ caption: c }).blocked, false);
  }
  for (const p of PACKS) {
    assert.ok(p.title.length <= 75);
    assert.equal(analyzeCompliance({ caption: `${p.title} ${p.blocks.join(' ')}` }).blocked, false, p.title);
  }
});

test('títulos recentes não se repetem e valores só com dados aprovados', () => {
  const used = [];
  const history = { recent: () => new Set(used.slice(-10)) };
  for (let i = 0; i < 10; i++) { const p = choosePack({ history }); assert.ok(!used.slice(-10).includes(p.title)); used.push(p.title); }
  assert.ok(!used.some((t) => /R\$/.test(t)));
});

test('carros e motos: veículo nas palavras-chave e sem vista aérea', async () => {
  const { matchesTheme } = await import('../src/broll/queries.js');
  assert.ok(matchesTheme('motos', 'motorcycle, biker, road'));
  assert.ok(!matchesTheme('motos', 'highway, aerial, cars'));
  assert.ok(!matchesTheme('carros', 'car, drone, highway'));
  assert.ok(matchesTheme('carros', 'sports car driving'));
  assert.ok(matchesTheme('imoveis', 'qualquer coisa'));
  // Veículo precisa estar entre as 3 primeiras tags, e carro precisa ser de luxo/esportivo.
  assert.ok(!matchesTheme('carros', 'road, snow, winter, car'));
  assert.ok(!matchesTheme('carros', 'car, rearview mirror, driver'));
  assert.ok(!matchesTheme('carros', 'sushi, conveyor, restaurant, car'));
  assert.ok(matchesTheme('carros', 'porsche, car, vintage'));
  assert.ok(!matchesTheme('carros', 'cookies, aniseed rolls, christmas'));
  assert.ok(matchesTheme('carros', 'rolls royce, car, luxury'));
  assert.ok(!matchesTheme('motos', 'valley, green, hills, motorcycle'));
  assert.ok(matchesTheme('motos', 'motocross, dirt, jump'));
});

test('mixkit: lê a lista, ignora licença restrita e escolhe o MP4 1080', async () => {
  const { parseMixkitList, parseMixkitItem, searchMixkit } = await import('../src/broll/providers.js');
  const list = '<a href="/free-stock-video/driving-a-sports-car-pov-4321/">x</a><a href="https://mixkit.co/free-stock-video/red-ferrari-on-road-555/">y</a><a href="/free-stock-video/driving-a-sports-car-pov-4321/">dup</a>';
  assert.deepEqual(parseMixkitList(list).map((i) => i.id), ['4321', '555']);
  const free = '<div data-license="videoFree"></div><p>Mixkit Stock Video Free License</p><video src="https://assets.mixkit.co/videos/4321/4321-720.mp4"></video><a href="https://assets.mixkit.co/videos/4321/4321-1080.mp4">d</a><a href="/free-stock-video/supercar/">supercar</a>';
  const it = parseMixkitItem(free, '4321');
  assert.equal(it.url, 'https://assets.mixkit.co/videos/4321/4321-1080.mp4');
  assert.equal(it.restricted, false);
  assert.match(it.keywords, /supercar/);
  assert.equal(parseMixkitItem('<p>Mixkit Restricted License</p><a href="https://assets.mixkit.co/videos/9/9-1080.mp4">', '9').restricted, true);
  assert.equal(parseMixkitItem('<div data-license="videoRestricted"></div>{"license":"https://mixkit.co/license/#videoFree"}<a href="https://assets.mixkit.co/videos/9/9-720.mp4">', '9').restricted, true);
  const pages = { 'https://mixkit.co/free-stock-video/sports-car-pov/': list,
    'https://mixkit.co/free-stock-video/driving-a-sports-car-pov-4321/': free,
    'https://mixkit.co/free-stock-video/red-ferrari-on-road-555/': '<p>Mixkit Restricted License</p><a href="https://assets.mixkit.co/videos/555/555-1080.mp4">' };
  const fetchImpl = async (u) => ({ ok: Boolean(pages[String(u)]), status: pages[String(u)] ? 200 : 404, text: async () => pages[String(u)] });
  const r = await searchMixkit('sports car pov', { fetchImpl });
  assert.equal(r.length, 1);
  assert.equal(r[0].providerId, '4321');
});

test('visão do motorista/piloto entra mesmo sem a marca nas 3 primeiras tags', async () => {
  const { matchesTheme } = await import('../src/broll/queries.js');
  assert.ok(matchesTheme('carros', 'driving, steering wheel, hands, ferrari'));
  assert.ok(matchesTheme('motos', 'road, pov, mountains, motorcycle'));
  assert.ok(!matchesTheme('carros', 'driving, steering wheel, hands, car'));
  assert.ok(!matchesTheme('motos', 'aerial, pov, motorcycle'));
});

test('nitidez e movimento', async () => {
  const { upscaleFactor, pickBestFile, filterCandidates } = await import('../src/broll/providers.js');
  const { parseMotion } = await import('../src/video/ffmpeg.js');
  assert.equal(upscaleFactor(1080, 1920), 1);
  assert.ok(upscaleFactor(1920, 1080) > 1.7);
  assert.ok(upscaleFactor(3840, 2160) <= 1);
  const best = pickBestFile([{ url: 'a', width: 1920, height: 1080 }, { url: 'b', width: 3840, height: 2160 }, { url: 'c', width: 1280, height: 720 }]);
  assert.equal(best.url, 'b');
  const ok = { duration: 10, textHints: [], provider: 'p', providerId: '1' };
  assert.equal(filterCandidates([{ ...ok, width: 1920, height: 1080 }]).length, 0);
  assert.equal(filterCandidates([{ ...ok, width: 1080, height: 1920 }]).length, 1);
  assert.equal(parseMotion('x YAVG=0\n YAVG=6\n YAVG=8'), 7);
});
