// Provedores de vídeos gratuitos com APIs oficiais e licença que permite uso comercial.
// Não depende do banco: funciona no modo autônomo (npm run reel:fundo) e no pipeline.
// Só retorna arquivos que o próprio provedor oferece para download.

export const LICENSES = {
  pexels: 'Pexels License (https://www.pexels.com/license/) — uso comercial permitido, sem atribuição obrigatória',
  pixabay: 'Pixabay Content License (https://pixabay.com/service/license-summary/) — uso comercial permitido',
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

// Escolhe o arquivo MP4 mais adequado: menor lado próximo de 1080 (nem 4K nem SD).
export function pickBestFile(files) {
  const mp4 = files.filter((f) => f.url && (f.type ?? 'video/mp4') === 'video/mp4' && f.width && f.height);
  if (!mp4.length) return null;
  const score = (f) => {
    const short = Math.min(f.width, f.height);
    const portrait = f.height >= f.width;
    let s = Math.abs(short - 1080);
    if (short < 720) s += 5000;           // abaixo de 720p fica borrado em 1080×1920
    if (!portrait) s += 150;              // vertical evita corte forte
    return s;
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

export async function searchPixabay(query, { key, perPage = 20, page = 1, fetchImpl = fetch } = {}) {
  if (!key) throw new Error('Configure PIXABAY_API_KEY no .env (chave gratuita em https://pixabay.com/api/docs/)');
  const u = new URL('https://pixabay.com/api/videos/');
  u.searchParams.set('key', key);
  u.searchParams.set('q', query);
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

// Filtra candidatos: duração mínima, resolução e ausência de indícios de texto nos metadados.
export function filterCandidates(list, { minDuration = 6, exclude = new Set() } = {}) {
  return list.filter((c) => c.duration >= minDuration && Math.min(c.width, c.height) >= 720
    && c.textHints.length === 0 && !exclude.has(`${c.provider}:${c.providerId}`));
}

export async function searchAll(query, { pexelsKey, pixabayKey, providers = ['pexels', 'pixabay'], page = 1, fetchImpl = fetch, log = () => {} } = {}) {
  const out = [];
  for (const p of providers) {
    try {
      if (p === 'pexels' && pexelsKey) out.push(...await searchPexels(query, { key: pexelsKey, page, fetchImpl }));
      else if (p === 'pixabay' && pixabayKey) out.push(...await searchPixabay(query, { key: pixabayKey, page, fetchImpl }));
    } catch (e) { log(`  ${p}: ${e.message}`); }
  }
  return out;
}
