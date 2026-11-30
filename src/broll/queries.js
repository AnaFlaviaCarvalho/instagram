// Termos de busca. Pode pesquisar em português: os termos conhecidos são
// traduzidos para inglês (os bancos respondem melhor em inglês).

export const THEMES = {
  carros: ['sports car driving', 'luxury car driving road', 'car driving close up', 'supercar road', 'car driving highway'],
  motos: ['motorcycle rider road', 'motorbike riding', 'motorcycle riding highway', 'biker motorcycle road'],
  estradas: ['mountain road', 'road aerial', 'highway aerial', 'empty road sunset'],
  cidades: ['city aerial', 'city skyline night', 'city traffic night', 'downtown aerial'],
  imoveis: ['modern house exterior', 'luxury apartment', 'luxury house pool', 'apartment building exterior', 'house aerial'],
  paisagens: ['mountain landscape aerial', 'sea coast aerial', 'forest aerial', 'sunset clouds timelapse'],
};

const PT_EN = [
  [/\bcarros?\b/g, 'car'], [/\bmotos?\b|\bmotocicletas?\b/g, 'motorcycle'], [/\bestradas?\b|\brodovias?\b/g, 'road'],
  [/\bcidades?\b/g, 'city'], [/\bcasas?\b/g, 'house'], [/\bapartamentos?\b|\bap[eê]s?\b/g, 'apartment'],
  [/\bim[oó]veis\b|\bim[oó]vel\b/g, 'real estate'], [/\bpr[eé]dios?\b|\bedif[ií]cios?\b/g, 'building'],
  [/\bmontanhas?\b|\bserras?\b/g, 'mountain'], [/\bpraias?\b/g, 'beach'], [/\bmar\b/g, 'sea'], [/\bpaisagens?\b/g, 'landscape'],
  [/\bnoite\b|\bnoturn[oa]\b/g, 'night'], [/\bp[oô]r do sol\b/g, 'sunset'], [/\ba[eé]re[oa]\b|\bdrone\b/g, 'aerial'],
  [/\bdirigindo\b|\bandando\b/g, 'driving'], [/\bluxo\b|\bluxuos[oa]s?\b/g, 'luxury'], [/\bmoderna?o?s?\b/g, 'modern'],
  [/\bfachada\b|\bexterior\b/g, 'exterior'], [/\bpiscina\b/g, 'pool'], [/\btr[aâ]nsito\b/g, 'traffic'], [/\bchuva\b/g, 'rain'],
];

export function toEnglish(term) {
  let s = String(term).toLowerCase().trim();
  for (const [re, en] of PT_EN) s = s.replace(re, en);
  return s.replace(/\b(de|da|do|das|dos|na|no|em|com|a|o|e)\b/g, ' ').replace(/\s+/g, ' ').trim();
}

// Aceita um tema ("carros"), um termo em português ("casa moderna") ou em inglês.
export function queriesFor(input) {
  if (!input) return Object.values(THEMES).flat();
  const k = String(input).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (THEMES[k]) return THEMES[k];
  return [toEnglish(input)];
}
