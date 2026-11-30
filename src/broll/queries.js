// Termos de busca. Pode pesquisar em português: os termos conhecidos são
// traduzidos para inglês (os bancos respondem melhor em inglês).

export const THEMES = {
  carros: ['driving pov supercar', 'ferrari driving', 'porsche driving', 'lamborghini driving', 'supercar interior', 'luxury car interior driving', 'steering wheel luxury car', 'sports car pov', 'driving sports car', 'luxury car driving', 'supercar', 'porsche', 'ferrari', 'lamborghini', 'mercedes amg', 'bmw m', 'rolls royce', 'bentley', 'convertible car driving', 'sports car close up'],
  motos: ['motorcycle pov', 'motorcycle first person', 'riding motorcycle pov', 'sport bike riding', 'motorcycle handlebar', 'motorcycle dashboard', 'superbike riding', 'ducati', 'harley davidson riding', 'motorcyclist road', 'motorcycle rider road', 'motorbike riding', 'motorcycle close up'],
  estradas: ['mountain road', 'road aerial', 'highway aerial', 'empty road sunset'],
  cidades: ['city aerial', 'city skyline night', 'city traffic night', 'downtown aerial'],
  imoveis: ['modern house exterior', 'luxury apartment', 'luxury house pool', 'apartment building exterior', 'house aerial'],
  paisagens: ['mountain landscape aerial', 'sea coast aerial', 'forest aerial', 'sunset clouds timelapse'],
};

// Para carros e motos, o veículo precisa estar entre as 3 primeiras palavras-chave
// do clipe (o Pixabay ordena as tags por relevância), então clipes em que o carro
// é só um detalhe (paisagem, estrada de drone, comida...) ficam de fora. Para
// carros, a tag precisa indicar luxo ou esportivo, não qualquer carro.
const LANDSCAPE = 'aerial|drone|timelapse|time lapse|traffic|landscape|scenery|nature|desert|bridge|valley|field|grass|sky|clouds|beach|sea|ocean|forest|food|sushi|meat|ski|cable car|rain|raindrops|protest|demonstration|flag|flags|bicycle|cycling|museum|truck|village';
export const THEME_RULES = {
  carros: {
    // Visão do motorista (como o modelo da Ana): volante, painel, cockpit.
    pov: /\b(pov|first person|point of view|steering wheel|steering|cockpit|dashboard|driver view)\b/i,
    must: /\b(luxury|supercar|supercars|sports ?car|sports ?cars|sportscar|convertible|roadster|lamborghini|ferrari|porsche|mercedes|benz|bmw|audi|rolls royce|rolls-royce|bentley|maserati|mclaren|aston martin|jaguar|cabriolet)\b/i,
    avoid: new RegExp(`\\b(${LANDSCAPE})\\b`, 'i'),
  },
  motos: {
    pov: /\b(pov|first person|point of view|handlebar|handlebars|gopro|rider view)\b/i,
    must: /\b(motorcycle|motorcycles|motorbike|motorbikes|biker|bikers|moto|motocross|superbike|harley)\b/i,
    avoid: new RegExp(`\\b(${LANDSCAPE.replace('|field|grass', '')})\\b`, 'i'),
  },
};
export function matchesTheme(theme, keywords) {
  const r = THEME_RULES[theme];
  if (!r) return true;
  const k = String(keywords ?? '');
  const tags = k.split(',').map((t) => t.trim()).filter(Boolean);
  const head = tags.length > 1 ? tags.slice(0, 3).join(', ') : k;
  if (r.avoid.test(k)) return false;
  if (r.must.test(head)) return true;
  // Visão do motorista/piloto: aceita se o veículo de luxo/moto estiver em qualquer tag.
  return Boolean(r.pov?.test(k) && r.must.test(k));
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
