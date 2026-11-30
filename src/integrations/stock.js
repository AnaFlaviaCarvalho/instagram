// B-roll com direitos de uso: Pexels e Pixabay (APIs oficiais, licenças gratuitas
// que permitem uso comercial sem atribuição obrigatória). A licença e o autor de
// cada clipe são registrados em media_assets. Fallback: fundo animado gerado
// localmente com FFmpeg (sem direitos de terceiros).
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { IntegrationUnavailableError } from '../core/errors.js';
import { recordUsage } from '../core/spend.js';
import { textHintsIn, pexelsSlugWords } from '../broll/providers.js';

export const LICENSES = {
  pexels: 'Pexels License (https://www.pexels.com/license/) — uso comercial permitido, sem atribuição obrigatória',
  pixabay: 'Pixabay Content License (https://pixabay.com/service/license-summary/) — uso comercial permitido',
  local_ffmpeg: 'Gerado localmente pelo sistema (sem direitos de terceiros)',
};

function pickPexelsFile(video) {
  const files = (video.video_files ?? []).filter((f) => f.file_type === 'video/mp4');
  const portrait = files.filter((f) => f.height >= f.width);
  const pool = portrait.length ? portrait : files;
  return pool.sort((a, b) => Math.abs((a.height ?? 0) - 1920) - Math.abs((b.height ?? 0) - 1920))[0];
}

export async function searchPexels(query, { fetchImpl = fetch } = {}) {
  if (!config.media.pexelsKey) throw new IntegrationUnavailableError('pexels', 'Configure PEXELS_API_KEY no .env');
  const u = new URL('https://api.pexels.com/videos/search');
  u.searchParams.set('query', query); u.searchParams.set('orientation', 'portrait'); u.searchParams.set('per_page', '5');
  const res = await fetchImpl(u, { headers: { Authorization: config.media.pexelsKey } });
  if (!res.ok) throw new Error(`Pexels respondeu ${res.status}`);
  const body = await res.json();
  await recordUsage('pexels', 'videos.search', { query }, 0);
  return (body.videos ?? []).map((v) => {
    const f = pickPexelsFile(v);
    return f && { provider: 'pexels', url: f.link, page: v.url, textHints: textHintsIn(pexelsSlugWords(v.url)), author: v.user?.name, duration: v.duration, width: f.width, height: f.height, license: LICENSES.pexels };
  }).filter(Boolean);
}

export async function searchPixabay(query, { fetchImpl = fetch } = {}) {
  if (!config.media.pixabayKey) throw new IntegrationUnavailableError('pixabay', 'Configure PIXABAY_API_KEY no .env');
  const u = new URL('https://pixabay.com/api/videos/');
  u.searchParams.set('key', config.media.pixabayKey); u.searchParams.set('q', query); u.searchParams.set('per_page', '5'); u.searchParams.set('safesearch', 'true');
  const res = await fetchImpl(u);
  if (!res.ok) throw new Error(`Pixabay respondeu ${res.status}`);
  const body = await res.json();
  await recordUsage('pixabay', 'videos.search', { query }, 0);
  return (body.hits ?? []).map((h) => {
    const f = h.videos?.large?.url ? h.videos.large : h.videos?.medium;
    return f?.url && { provider: 'pixabay', url: f.url, page: h.pageURL, textHints: textHintsIn(h.tags), author: h.user, duration: h.duration, width: f.width, height: f.height, license: LICENSES.pixabay };
  }).filter(Boolean);
}

export async function download(url, dest, { fetchImpl = fetch } = {}) {
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`Download falhou (${res.status}): ${url}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  return dest;
}

// Busca no provedor configurado. Retorna null quando não há provedor (o pipeline usa fundo local).
export async function findBroll(query, opts = {}) {
  const provider = opts.provider ?? config.media.stockProvider;
  if (provider === 'local') return null;
  const search = provider === 'pixabay' ? searchPixabay : searchPexels;
  const results = await search(query, opts);
  // Prefere clipes sem indício de texto queimado nos metadados (o modo autônomo também roda OCR).
  return results.find((r) => !r.textHints?.length) ?? null;
}
