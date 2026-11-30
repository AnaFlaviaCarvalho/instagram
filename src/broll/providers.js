// Provedores de vídeos gratuitos com APIs oficiais e licença que permite uso comercial.
// Não depende do banco: funciona no modo autônomo (npm run reel:fundo) e no pipeline.
// Só retorna arquivos que o próprio provedor oferece para download.

export const LICENSES = {
  pexels: 'Pexels License (https://www.pexels.com/license/) — uso comercial permitido, sem atribuição obrigatória',
  pixabay: 'Pixabay Content License (https://pixabay.com/service/license-summary/) — uso comercial permitido',
  mixkit: 'Mixkit Stock Video Free License (https://mixkit.co/license/#videoFree) — uso comercial permitido, sem atribuição obrigatória',
  local: 'Arquivo local fornecido pela titular (modo demonstração)',
};

// Palavras que indicam texto, logotipo ou letreiro queimado no vídeo.
const TEXT_HINTS = [
  'text', 'title', 'titles', 'typography', 'letter', 'letters', 'word', 'words', 'logo', 'logos', 'sign', 'signs',
  'signage', 'banner', 'poster', 'billboard', 'neon sign', 'countdown', 'intro', 'outro', 'subscribe', 'lower third',
  'caption', 'quote', 'message', 'font', 'alphabet', 'number', 'numbers', 'watermark', 'infographic', 'chart',
  'graph', 'screen', 'monitor', 'smartphone screen', 'phone screen', 'laptop screen', 'advertisement', 'ad',
  'menu', 'calendar', 'map', 'newspaper', 'book', 'document', 'green screen', 'chroma', 'animation', 'animated',
  'cartoon', 'motion graphics', 'render', '3d', 'cgi', 'abstract', 'loop background', 'background loop',
];

export function textHintsIn(words) {
  const s = ` ${String(words ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  return TEXT_HINTS.filter((h) => s.includes(` ${h} `));
}

// Palavras do "slug" da página do Pexels (a busca de vídeos não devolve tags).
export function pexelsSlugWords(pageUrl) {
  const m = String(pageUrl ?? '').match(/\/video\/([^/]+?)(?:-\d+)?\/?$/);
  return m ? m[1].replace(/-/g, ' ') : '';
}

// Quanto o recorte 9:16 precisa ser ampliado para preencher 1080×1920.
// 1 ou menos = nitidez total. Vídeo horizontal em 1080p dá 1,78 (fica borrado);
// horizontal precisa ser 4K (2160 de altura) para não ampliar.
export const MAX_UPSCALE = Number(process.env.MAX_UPSCALE ?? 1.2);
export function upscaleFactor(width, height, W = 1080, H = 1920) {
  if (!width || !height) return Infinity;
  return Math.max(W / width, H / height);
}

// Escolhe o MP4 que preenche 1080×1920 sem ampliar; entre esses, o menor arquivo.
// Se nenhum chega lá, o que menos amplia.
export function pickBestFile(files) {
  const mp4 = files.filter((f) => f.url && (f.type ?? 'video/mp4') === 'video/mp4' && f.width && f.height);
  if (!mp4.length) return null;
  const score = (f) => {
    const up = upscaleFactor(f.width, f.height);
    return up <= 1 ? f.width * f.height : 1e12 * up;
  };
  return [...mp4].sort((a, b) => score(a) - score(b))[0];
}

export async function searchPexels(query, { key, perPage = 15, page = 1, orientation = 'portrait', fetchImpl = fetch } = {}) {
  if (!key) throw new Error('Configure PEXELS_API_KEY no .env (chave gratuita em https://www.pexels.com/api/)');
  const u = new URL('https://api.pexels.com/videos/search');
  u.searchParams.set('query', query);
  u.searchParams.set('per_page', String(perPage));
  u.searchParams.set('page', String(page));
  if (orientation) u.searchParams.set('orientation', orientation);
  u.searchParams.set('size', 'medium'); // ao menos Full HD
  const res = await fetchImpl(u, { headers: { Authorization: key } });
  if (!res.ok) throw new Error(`Pexels respondeu ${res.status}${res.status === 401 ? ' (chave inválida)' : ''}`);
  const body = await res.json();
  return (body.videos ?? []).map((v) => {
    const file = pickBestFile((v.video_files ?? []).map((f) => ({ url: f.link, type: f.file_type, width: f.width, height: f.height })));
    const words = pexelsSlugWords(v.url);
    return file && {
      provider: 'pexels', providerId: String(v.id), page: v.url, author: v.user?.name ?? '', authorUrl: v.user?.url ?? '',
      duration: v.duration, width: file.width, height: file.height, url: file.url, license: LICENSES.pexels,
      keywords: words, query, textHints: textHintsIn(words),
    };
  }).filter(Boolean);
}

export async function searchPixabay(query, { key, perPage = 20, page = 1, id = null, fetchImpl = fetch } = {}) {
  if (!key) throw new Error('Configure PIXABAY_API_KEY no .env (chave gratuita em https://pixabay.com/api/docs/)');
  const u = new URL('https://pixabay.com/api/videos/');
  u.searchParams.set('key', key);
  if (id) u.searchParams.set('id', String(id)); else u.searchParams.set('q', query);
  u.searchParams.set('per_page', String(Math.max(3, perPage)));
  u.searchParams.set('page', String(page));
  u.searchParams.set('safesearch', 'true');
  u.searchParams.set('video_type', 'film'); // filmagem real, não animação
  const res = await fetchImpl(u);
  if (res.status === 400 && page > 1) return []; // passou da última página
  if (!res.ok) throw new Error(`Pixabay respondeu ${res.status}${res.status === 400 ? ' (chave inválida?)' : ''}`);
  const body = await res.json();
  return (body.hits ?? []).map((h) => {
    const files = Object.values(h.videos ?? {}).map((f) => ({ url: f.url, width: f.width, height: f.height }));
    const file = pickBestFile(files);
    return file && {
      provider: 'pixabay', providerId: String(h.id), page: h.pageURL, author: h.user ?? '', authorUrl: h.user_id ? `https://pixabay.com/users/${h.user}-${h.user_id}/` : '',
      duration: h.duration, width: file.width, height: file.height, url: file.url, license: LICENSES.pixabay,
      keywords: h.tags ?? '', query, textHints: textHintsIn(h.tags),
    };
  }).filter(Boolean);
}

// Mixkit não tem API: lê a página pública de busca/categoria e só aceita vídeos
// marcados com a licença gratuita ("Free License"); os de licença restrita ficam de fora.
// O arquivo baixado é o mesmo MP4 que o botão de download do site entrega.
const MIXKIT = 'https://mixkit.co';
export function parseMixkitList(html) {
  const out = new Map();
  // Links das páginas dos vídeos: /free-stock-video/<slug>-<id>/
  for (const m of String(html).matchAll(/href="(?:https:\/\/mixkit\.co)?\/free-stock-video\/([a-z0-9-]+?)-(\d{2,7})\/"/g)) {
    if (!out.has(m[2])) out.set(m[2], { id: m[2], slug: m[1] });
  }
  return [...out.values()];
}
export function parseMixkitItem(html, id) {
  const h = String(html);
  // data-license="videoFree" / "videoRestricted" é o sinal confiável (o JSON-LD aponta
  // para #videoFree até nos restritos). Sem o atributo, cai para o texto da página.
  const attr = (h.match(/data-license="([^"]+)"/) ?? [])[1];
  const restricted = attr ? attr !== 'videoFree' : (/restricted license/i.test(h) || !/free license/i.test(h));
  const urls = [...h.matchAll(/https:\/\/assets\.mixkit\.co\/[^"'\s]+?\.mp4/g)].map((m) => m[0]);
  const best = (re) => urls.find((u) => re.test(u));
  const url = best(new RegExp(`/${id}-1080\\.mp4$`)) ?? best(new RegExp(`/${id}-720\\.mp4$`)) ?? best(/-large\.mp4$/) ?? urls[0] ?? null;
  const author = (h.match(/"author"\s*:\s*\{[^}]*"name"\s*:\s*"([^"]+)"/) ?? [])[1] ?? 'Mixkit';
  const keywords = [...h.matchAll(/href="\/free-stock-video\/([a-z0-9-]+)\/"/g)].map((m) => m[1].replace(/-/g, ' ')).slice(0, 15).join(', ');
  return { restricted, url, author, keywords };
}
// O Mixkit devolve 429 quando recebe muitas páginas seguidas: espaça os pedidos
// e, depois de um 429, deixa a fonte descansar 15 min antes de tentar de novo.
let mixkitLastAt = 0;
let mixkitPausedUntil = 0;
async function mixkitGet(url, fetchImpl, gapMs) {
  const wait = mixkitLastAt + gapMs - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  mixkitLastAt = Date.now();
  const res = await fetchImpl(url, { headers: { 'User-Agent': 'Mozilla/5.0 (reels-bot)' } });
  if (res.status === 429) mixkitPausedUntil = Date.now() + 15 * 60 * 1000;
  return res;
}
export async function searchMixkit(query, { page = 1, fetchImpl = fetch, maxItems = 12, gapMs = fetchImpl === fetch ? 2000 : 0 } = {}) {
  if (Date.now() < mixkitPausedUntil) return [];
  const slug = String(query).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
  const listUrl = `${MIXKIT}/free-stock-video/${slug}/${page > 1 ? `?page=${page}` : ''}`;
  const res = await mixkitGet(listUrl, fetchImpl, gapMs);
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Mixkit respondeu ${res.status}${res.status === 429 ? ' (pausa de 15 min)' : ''}`);
  const items = parseMixkitList(await res.text()).slice(0, maxItems);
  const out = [];
  for (const it of items) {
    const pageUrl = `${MIXKIT}/free-stock-video/${it.slug}-${it.id}/`;
    try {
      const r = await mixkitGet(pageUrl, fetchImpl, gapMs);
      if (r.status === 429) break;
      if (!r.ok) continue;
      const d = parseMixkitItem(await r.text(), it.id);
      if (d.restricted || !d.url) continue;
      const words = `${it.slug.replace(/-/g, ' ')}, ${d.keywords}`;
      // Resolução e duração reais são conferidas depois do download (ffprobe).
      out.push({
        provider: 'mixkit', providerId: it.id, page: pageUrl, author: d.author, authorUrl: '', duration: 10, width: 1920, height: 1080,
        url: d.url, license: LICENSES.mixkit, keywords: words, query, textHints: textHintsIn(it.slug.replace(/-/g, ' ')),
      });
    } catch { /* item indisponível: segue */ }
  }
  return out;
}

// Filtra candidatos: duração mínima, resolução suficiente para 1080×1920 sem ampliar demais e ausência de indícios de texto nos metadados.
export function filterCandidates(list, { minDuration = 6, exclude = new Set() } = {}) {
  return list.filter((c) => c.duration >= minDuration && upscaleFactor(c.width, c.height) <= MAX_UPSCALE
    && c.textHints.length === 0 && !exclude.has(`${c.provider}:${c.providerId}`));
}

export async function searchAll(query, { pexelsKey, pixabayKey, providers = ['pexels', 'pixabay', 'mixkit'], page = 1, fetchImpl = fetch, log = () => {} } = {}) {
  const out = [];
  for (const p of providers) {
    try {
      if (p === 'pexels' && pexelsKey) out.push(...await searchPexels(query, { key: pexelsKey, page, fetchImpl }));
      else if (p === 'pixabay' && pixabayKey) out.push(...await searchPixabay(query, { key: pixabayKey, page, fetchImpl }));
      else if (p === 'mixkit') out.push(...await searchMixkit(query, { page, fetchImpl }));
    } catch (e) { log(`  ${p}: ${e.message}`); }
  }
  return out;
}
