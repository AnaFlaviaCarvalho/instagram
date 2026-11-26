import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCompliance, validateReelScript, validateCaption } from '../src/core/compliance.js';
import { EXAMPLE_REEL_SCRIPT } from '../src/agents/mocks.js';

test('conteúdo educativo neutro não exige aprovação humana', () => {
  const r = analyzeCompliance({ theme: 'Bastidores do meu dia', caption: 'Hoje mostro como organizo minha agenda de atendimentos.', pillar: 'institucional' });
  assert.equal(r.requiresHumanApproval, false);
  assert.equal(r.blocked, false);
});

test('preços, condições, comparações e depoimentos exigem aprovação humana', () => {
  const cases = {
    preco: 'Carta de crédito de R$ 300 mil',
    condicoes: 'Parcelas que cabem no bolso e taxa de administração diluída',
    comparacao_financeira: 'Consórcio versus financiamento: veja os juros',
    depoimento: 'Minha cliente realizou o sonho da casa própria',
    alegacao_resultado: 'Imóvel com valorização de 10%',
    promocao: 'Condição especial só nesta semana',
  };
  for (const [flag, caption] of Object.entries(cases)) {
    const r = analyzeCompliance({ theme: 'x', caption });
    assert.ok(r.flags.includes(flag), `${flag} deveria ser detectado em "${caption}"`);
    assert.equal(r.requiresHumanApproval, true);
  }
});

test('pilar comercial sempre exige humano', () => {
  assert.equal(analyzeCompliance({ theme: 'Convite', caption: 'Vem conversar comigo', pillar: 'comercial' }).requiresHumanApproval, true);
});

test('promessas proibidas bloqueiam o conteúdo', () => {
  for (const caption of ['Contemplação garantida em 3 meses!', 'Lucro garantido com consórcio', 'Crédito aprovado na hora', 'Consórcio é sem juros!']) {
    assert.equal(analyzeCompliance({ theme: 'x', caption }).blocked, true, caption);
  }
  assert.equal(analyzeCompliance({ theme: 'x', caption: 'No consórcio não há juros, há taxa de administração.' }).blocked, false);
});

test('roteiro de exemplo passa na validação estrutural', () => {
  assert.deepEqual(validateReelScript(EXAMPLE_REEL_SCRIPT), []);
});

test('validação estrutural detecta gancho longo e cena sem narração', () => {
  const bad = structuredClone(EXAMPLE_REEL_SCRIPT);
  bad.hook.duration_s = 5; bad.scenes[0].narration = ''; bad.hashtags = [];
  const errs = validateReelScript(bad);
  assert.ok(errs.some((e) => e.includes('3 segundos')));
  assert.ok(errs.some((e) => e.includes('Cena 1 sem narração')));
  assert.ok(errs.some((e) => e.includes('Hashtags')));
});

test('legenda: limites do Instagram', () => {
  assert.ok(validateCaption('a'.repeat(2201)).length > 0);
  assert.ok(validateCaption(Array.from({ length: 31 }, (_, i) => `#tag${i}`).join(' ')).length > 0);
  assert.deepEqual(validateCaption('Legenda ok #consorcio'), []);
});
