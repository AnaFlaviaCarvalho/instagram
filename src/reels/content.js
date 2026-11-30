// Títulos, blocos de texto e legendas no estilo da Ana Guingo (consultora Ademicon Petrópolis).
// Regras: nada de valores de parcela/condições inventadas, nenhuma promessa de
// contemplação, lucro ou rentabilidade; cessão de cota nunca é garantida.
// Valores monetários só entram se estiverem em config/dados-comerciais.json.
import fs from 'node:fs';
import path from 'node:path';

// Cada pacote: título (até 75 caracteres), blocos curtos que aparecem no vídeo e tema do fundo.
export const PACKS = [
  { title: 'O POBRE GUARDA DINHEIRO', blocks: ['O RICO APRENDE A', 'MULTIPLICAR CRÉDITO'], theme: 'carros' },
  { title: 'Seu dinheiro parado não constrói patrimônio', blocks: ['Patrimônio se constrói', 'com estratégia', 'e constância'], theme: 'imoveis' },
  { title: 'Você não precisa começar com R$1 milhão', blocks: ['Precisa começar', 'com planejamento'], theme: 'cidades', mentionsMoney: true },
  { title: 'Quem constrói patrimônio pensa diferente', blocks: ['Enquanto uns gastam', 'outros planejam', 'o próximo passo'], theme: 'estradas' },
  { title: 'Consórcio é planejamento, não dinheiro fácil', blocks: ['Sem juros de financiamento', 'mas com taxa de administração', 'e regras claras'], theme: 'imoveis' },
  { title: 'Crédito bem usado vira patrimônio', blocks: ['Crédito contratado', 'não é contemplação', 'entenda a diferença'], theme: 'carros' },
  { title: 'Ninguém te ensinou isso na escola', blocks: ['Usar crédito', 'para construir patrimônio', 'é estratégia'], theme: 'cidades' },
  { title: 'Trabalhar só para pagar contas cansa', blocks: ['Planejamento muda', 'a direção do seu dinheiro'], theme: 'estradas' },
  { title: 'Patrimônio não nasce do dia para a noite', blocks: ['Nasce de decisões', 'repetidas todo mês'], theme: 'paisagens' },
  { title: 'O primeiro passo é o mais importante', blocks: ['Comece com uma carta', 'compatível com seu bolso'], theme: 'motos' },
  { title: 'Sua casa própria começa no planejamento', blocks: ['Consórcio é para', 'quem planeja com antecedência'], theme: 'imoveis' },
  { title: 'Rico pensa em patrimônio, não em parcela', blocks: ['A pergunta certa', 'é: o que isso constrói?'], theme: 'carros' },
  { title: 'Seu próximo carro pode ser planejado', blocks: ['Sem pressa', 'com estratégia', 'e planejamento de verdade'], theme: 'carros' },
  { title: 'Liberdade financeira é construída', blocks: ['Uma decisão', 'de cada vez'], theme: 'motos' },
];

const OPENINGS = [
  'Você acha que precisa ter muito dinheiro guardado para começar a construir patrimônio?',
  'Você acredita que só quem já tem dinheiro consegue construir patrimônio?',
  'Você já pensou por que algumas pessoas constroem patrimônio e outras trabalham a vida inteira só para pagar contas?',
  'E se o problema não fosse quanto você ganha, mas como você usa o crédito?',
];
const HOOK2 = [
  'É exatamente por pensar assim que muita gente trabalha a vida inteira e nunca constrói patrimônio.',
  'Esse pensamento faz muita gente adiar, ano após ano, o primeiro passo.',
  'É por isso que tanta gente trabalha muito e continua no mesmo lugar.',
];
const CONTRAST = [
  'Enquanto uns gastam todo mês com coisas que nem lembram, outros estudam estratégias para transformar esse mesmo valor em planejamento de patrimônio.',
  'Enquanto uns deixam o dinheiro escapar em pequenos gastos, outros usam esse mesmo valor para planejar a conquista de bens.',
];
const STRATEGY = [
  [
    'Começa com uma carta de crédito compatível com o seu orçamento.',
    'Aguarda a contemplação, que acontece por sorteio ou lance e não tem data garantida.',
    'Depois de contemplado, pode avaliar usar o crédito ou, se fizer sentido, a cessão de direitos da cota, que depende de haver interessado e das regras da administradora.',
    'Organiza novos aportes com disciplina.',
    'E repete o processo.',
  ],
  [
    'Escolhe uma carta de crédito que cabe no planejamento.',
    'Paga em dia e participa das assembleias: a contemplação pode vir por sorteio ou por lance, sem prazo garantido.',
    'Contemplado, decide com calma: usar o crédito no bem ou avaliar uma eventual cessão da cota, que não é garantida.',
    'Mantém a disciplina e planeja o próximo passo.',
  ],
];
const HONESTY = [
  'Não é mágica.\nNão é dinheiro fácil.\nE não existe garantia de contemplação, lucro ou rentabilidade.',
  'Não é atalho.\nNão é enriquecimento rápido.\nE não há garantia de contemplação, de lucro ou de rentabilidade.',
];
const CLOSE = [
  'É estratégia financeira para quem cansou de apenas trabalhar para pagar contas.',
  'É planejamento para quem quer que o próprio dinheiro trabalhe a favor de um objetivo.',
];
const QUESTION = [
  'Agora me responde:\nSe existisse uma estratégia para você começar a construir patrimônio com uma parcela que cabe no seu orçamento, você gostaria de entender como funciona?',
  'Agora me conta:\nVocê gostaria de entender como essa estratégia funciona na prática, com uma simulação feita para a sua realidade?',
];
const DISCLAIMER = 'Importante: crédito contratado não é crédito liberado. O crédito só fica disponível após a contemplação, por sorteio ou lance, conforme as regras do grupo. As parcelas têm taxa de administração e fundo de reserva e podem ser reajustadas pelo índice previsto em contrato. Valores e condições dependem de simulação oficial da Ademicon.';
const CTA = 'COMENTE EU QUERO que eu te explico melhor como funciona!';
const FOLLOW = [
  'E me segue porque ninguém ensina na escola como usar o dinheiro para construir patrimônio.',
  'E me segue para aprender a usar o dinheiro para construir patrimônio, coisa que ninguém ensina na escola.',
];
export const HASHTAGS = ['consorcio', 'consorcioimobiliario', 'patrimonio', 'educacaofinanceira', 'planejamentofinanceiro',
  'ademicon', 'petropolis', 'casapropria', 'investimentoimobiliario', 'cartadecredito', 'liberdadefinanceira'];

export function loadCommercialData(root) {
  const f = path.join(root, 'config', 'dados-comerciais.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { valores_aprovados: [] };
}

const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length) % arr.length];

export function buildCaption({ signature, rnd = Math.random }) {
  const parts = [
    `${pick(OPENINGS, rnd)}\n\n${pick(HOOK2, rnd)}`,
    pick(CONTRAST, rnd),
    pick(STRATEGY, rnd).join('\n'),
    pick(HONESTY, rnd),
    pick(CLOSE, rnd),
    pick(QUESTION, rnd),
    CTA,
    pick(FOLLOW, rnd),
    DISCLAIMER,
    signature,
  ];
  return parts.filter(Boolean).join('\n\n');
}

// Histórico de títulos usados (evita repetir os recentes).
export class TitleHistory {
  constructor(file) { this.file = file; this.items = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []; }
  recent(n = 10) { return new Set(this.items.slice(-n).map((i) => i.title)); }
  add(title, reelId) { this.items.push({ title, reelId, at: new Date().toISOString() }); fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.items, null, 2)); }
}

export function choosePack({ history, theme = null, rnd = Math.random, commercial = { valores_aprovados: [] } }) {
  const recent = history.recent(Math.min(10, PACKS.length - 1));
  // Títulos com valores monetários só se houver valores aprovados no arquivo comercial.
  const allowed = PACKS.filter((p) => !p.mentionsMoney || (commercial.valores_aprovados ?? []).length > 0);
  let pool = allowed.filter((p) => !recent.has(p.title) && (!theme || p.theme === theme));
  if (!pool.length) pool = allowed.filter((p) => !recent.has(p.title));
  if (!pool.length) pool = allowed;
  return pick(pool, rnd);
}
