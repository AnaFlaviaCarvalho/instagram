// Termos de busca. Pode pesquisar em português: os termos conhecidos são
// traduzidos para inglês (os bancos respondem melhor em inglês).

export const THEMES = {
  carros: ['luxury car', 'luxury car driving', 'supercar', 'sports car driving', 'lamborghini', 'ferrari', 'porsche', 'mercedes car', 'bmw car', 'audi car', 'rolls royce', 'luxury car interior', 'convertible car driving'],
  motos: ['motorcycle rider road', 'motorbike riding', 'sport motorcycle', 'superbike', 'harley davidson', 'biker motorcycle', 'motorcycle close up', 'motorcycle sunset'],
  estradas: ['mountain road', 'road aerial', 'highway aerial', 'empty road sunset'],
  cidades: ['city aerial', 'city skyline night', 'city traffic night', 'downtown aerial'],
  imoveis: ['modern house exterior', 'luxury apartment', 'luxury house pool', 'apartment building exterior', 'house aerial'],
  paisagens: ['mountain landscape aerial', 'sea coast aerial', 'forest aerial', 'sunset clouds timelapse'],
};

// Para carros e motos, o veículo precisa estar nas palavras-chave do clipe e
// vistas aéreas (veículos minúsculos) são evitadas.
export const THEME_RULES = {
  carros: { must: /\b(car|cars|supercar|sportscar|automobile|vehicle|lamborghini|ferrari|porsche|mercedes|bmw|audi|rolls|bentley|maserati|mclaren)\b/i, avoid: /\b(aerial|drone|timelapse|time lapse|traffic)\b/i },
  motos: { must: /\b(motorcycle|motorcycles|motorbike|motorbikes|biker|bikers|moto)\b/i, avoid: /\b(aerial|drone|timelapse|time lapse|traffic)\b/i },
};
export function matchesTheme(theme, keywords) {
  const r = THEME_RULES[theme];
  if (!r) return true;
  const k = String(keywords ?? '');
  return r.must.test(k) && !r.avoid.test(k);
}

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
