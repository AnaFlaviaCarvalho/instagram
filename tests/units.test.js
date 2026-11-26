import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canTransition } from '../src/core/status.js';
import { chunkWords, estimateWords, buildAss, assColor } from '../src/video/subtitles.js';
import { buildTimeline, checkReelSpecs } from '../src/video/render.js';
import { alignmentToWords } from '../src/integrations/tts.js';
import { backoffSeconds } from '../src/queue/queue.js';
import { whatsappLink, signPayload } from '../src/integrations/crm.js';
import { EXAMPLE_REEL_SCRIPT } from '../src/agents/mocks.js';

test('máquina de estados segue o fluxo obrigatório', () => {
  assert.ok(canTransition('planejado', 'roteirizado'));
  assert.ok(canTransition('validado', 'aguardando_aprovacao'));
  assert.ok(!canTransition('roteirizado', 'publicando'), 'não pode pular para publicação');
  assert.ok(!canTransition('aguardando_aprovacao', 'publicando'), 'não publica sem aprovação');
  assert.ok(!canTransition('publicado', 'publicando'), 'não republica');
  assert.ok(!canTransition('cancelado', 'aprovado'));
});

test('legendas: estimativa, blocos e cores', () => {
  const words = estimateWords([{ text: 'Um grupo de pessoas se une com o mesmo objetivo.', start: 0, end: 4 }]);
  assert.equal(words.length, 10);
  assert.ok(Math.abs(words.at(-1).end - 4) < 1e-9);
  const chunks = chunkWords(words);
  assert.ok(chunks.every((c) => !/\b(o|de|com)$/.test(c.text)), 'bloco não termina em palavra de ligação');
  assert.equal(assColor('#C8102E'), '&H002E10C8');
  assert.match(buildAss(words, { emphasis: ['objetivo'], accent: '#C8102E' }), /\\c&H002E10C8&?\}objetivo/);
});

test('linha do tempo: soma das durações e ajuste à narração', () => {
  const tl = buildTimeline(EXAMPLE_REEL_SCRIPT);
  assert.equal(tl.length, EXAMPLE_REEL_SCRIPT.scenes.length + 1);
  assert.equal(tl.at(-1).end, 36);
  const scaled = buildTimeline(EXAMPLE_REEL_SCRIPT, { narrationDuration: 30 });
  assert.ok(Math.abs(scaled.at(-1).end - 30.8) < 1e-6);
});

test('alinhamento do ElevenLabs vira palavras com tempo', () => {
  const w = alignmentToWords({ characters: [...'Oi mundo'], character_start_times_seconds: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7], character_end_times_seconds: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8] });
  assert.deepEqual(w.map((x) => x.text), ['Oi', 'mundo']);
  assert.equal(w[1].end, 0.8);
});

test('especificação de Reels', () => {
  assert.deepEqual(checkReelSpecs({ duration: 30, size: 1e7, video: { codec: 'h264', width: 1080, height: 1920 }, audio: { codec: 'aac', sample_rate: 48000 } }), []);
  assert.equal(checkReelSpecs({ duration: 2, size: 1e7, video: { codec: 'hevc', width: 720, height: 1280 } }).length, 3);
});

test('backoff exponencial com teto de 1 hora', () => {
  assert.equal(backoffSeconds(1), 30);
  assert.equal(backoffSeconds(3), 120);
  assert.equal(backoffSeconds(20), 3600);
});

test('link do WhatsApp e assinatura do webhook de CRM', () => {
  assert.equal(whatsappLink('(24) 99999-0000', 'Olá'), 'https://wa.me/24999990000?text=Ol%C3%A1');
  assert.equal(whatsappLink('', 'x'), null);
  assert.equal(signPayload('{}', 's').length, 64);
});
