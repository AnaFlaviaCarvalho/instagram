// Narração. Três caminhos, nesta ordem de preferência:
// 1. Gravação fornecida pela titular (RECORDINGS_DIR/<content_id>.mp3|wav|m4a).
// 2. Voz sintética da própria titular no ElevenLabs — SOMENTE com consentimento
//    expresso registrado (VOICE_CONSENT_CONFIRMED=true e VOICE_CONSENT_REF).
// 3. Sem narração: o vídeo sai só com texto na tela e legenda.
// Nunca clonamos a voz de ninguém sem consentimento.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { IntegrationUnavailableError, PolicyError } from '../core/errors.js';
import { assertBudget, recordUsage } from '../core/spend.js';

export function findRecording(contentId, dir = config.media.recordingsDir) {
  for (const ext of ['mp3', 'wav', 'm4a']) {
    const p = path.join(dir, `${contentId}.${ext}`);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

// ElevenLabs Starter: ~US$ 5 por 30 mil caracteres → ~US$ 0,00017 por caractere
const ELEVEN_USD_PER_CHAR = 5 / 30000;

export async function synthesizeElevenLabs(text, outFile, { fetchImpl = fetch, contentId = null } = {}) {
  const m = config.media;
  if (!m.voiceConsent || !m.voiceConsentRef) {
    throw new PolicyError('Uso de voz sintética bloqueado: registre o consentimento expresso da titular (VOICE_CONSENT_CONFIRMED=true e VOICE_CONSENT_REF)');
  }
  if (!m.elevenKey || !m.elevenVoiceId) throw new IntegrationUnavailableError('elevenlabs', 'Configure ELEVENLABS_API_KEY e ELEVENLABS_VOICE_ID no .env');
  const cost = text.length * ELEVEN_USD_PER_CHAR;
  await assertBudget(cost);
  const res = await fetchImpl(`https://api.elevenlabs.io/v1/text-to-speech/${m.elevenVoiceId}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': m.elevenKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: m.elevenModel, voice_settings: { stability: 0.5, similarity_boost: 0.8 } }),
  });
  if (res.status === 401) throw new IntegrationUnavailableError('elevenlabs', 'ElevenLabs recusou a chave de API');
  if (!res.ok) throw new Error(`ElevenLabs respondeu ${res.status}`);
  const body = await res.json();
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, Buffer.from(body.audio_base64, 'base64'));
  await recordUsage('elevenlabs', 'tts', { characters: text.length }, cost, contentId);
  return { file: outFile, alignment: body.alignment ?? null };
}

// Converte o alinhamento por caractere do ElevenLabs em tempos por palavra.
export function alignmentToWords(alignment) {
  if (!alignment?.characters) return [];
  const words = []; let cur = null;
  alignment.characters.forEach((ch, i) => {
    if (/\s/.test(ch)) { if (cur) { words.push(cur); cur = null; } return; }
    if (!cur) cur = { text: '', start: alignment.character_start_times_seconds[i], end: 0 };
    cur.text += ch; cur.end = alignment.character_end_times_seconds[i];
  });
  if (cur) words.push(cur);
  return words;
}

export async function getNarration(content, outDir, opts = {}) {
  const narrationText = [content.script?.hook?.text, ...(content.script?.scenes ?? []).map((s) => s.narration)].filter(Boolean).join(' ');
  const rec = findRecording(content.id, opts.recordingsDir);
  if (rec) return { kind: 'gravacao_titular', file: rec, words: [], text: narrationText, license: 'Gravação fornecida pela titular do perfil' };
  const provider = opts.provider ?? config.media.ttsProvider;
  if (provider === 'elevenlabs') {
    const r = await synthesizeElevenLabs(narrationText, path.join(outDir, 'narracao.mp3'), { ...opts, contentId: content.id });
    return { kind: 'voz_sintetica_autorizada', file: r.file, words: alignmentToWords(r.alignment), text: narrationText, license: `Voz da titular com consentimento: ${config.media.voiceConsentRef}` };
  }
  if (provider === 'gravacao') throw new IntegrationUnavailableError('gravacao', `Envie a gravação da narração em ${path.join(config.media.recordingsDir, `${content.id}.mp3`)}`);
  return { kind: 'sem_narracao', file: null, words: [], text: narrationText, license: null };
}
