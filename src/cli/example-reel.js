// Exemplo completo: Reel educativo sobre consórcio imobiliário, da pauta à publicação.
// Executa o fluxo real do orquestrador (fila, agentes, FFmpeg, validação, aprovação).
// Com LLM_PROVIDER=mock, os agentes usam as respostas determinísticas de src/agents/mocks.js.
// A publicação só acontece com --publicar, credenciais da Meta válidas e modo ≠ rascunho.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { migrate } from '../db/migrate.js';
import { one, many, query } from '../db/index.js';
import { enqueue } from '../queue/queue.js';
import { drain } from '../orchestrator/worker.js';
import { approve } from '../orchestrator/handlers.js';
import { TRIGGERS } from '../orchestrator/triggers.js';
import { getMode, setMode } from '../core/settings.js';

export async function runExampleReel(flags = {}) {
  await migrate();
  const log = [];
  const say = (m) => { console.log(m); log.push(m); };
  const outDir = path.join(config.root, 'examples', 'reel-consorcio-imobiliario');
  fs.mkdirSync(outDir, { recursive: true });

  say(`# Execução do exemplo — ${new Date().toLocaleString('pt-BR', { timeZone: config.timezone })}`);
  say(`Provedor de LLM: ${config.llm.provider} · Modo: ${await getMode()} · B-roll: ${config.media.stockProvider} · Voz: ${config.media.ttsProvider}`);

  say('\n## 1. Pesquisa (Agente 2)');
  await TRIGGERS.research({ sources: [] });
  await drain({ types: ['research'] });
  const topics = await many(`SELECT title, recommended_format, priority FROM research_topics ORDER BY research_date DESC, priority DESC LIMIT 5`);
  topics.forEach((t) => say(`- [${t.priority}] ${t.title} (${t.recommended_format})`));

  say('\n## 2. Planejamento: pauta escolhida para o exemplo');
  const topic = await one(`SELECT * FROM research_topics WHERE title ILIKE '%consórcio de imóvel%' ORDER BY created_at DESC LIMIT 1`);
  const c = await one(`INSERT INTO content_items(topic_id, theme, objective, pillar, format, status, scheduled_at)
    VALUES ($1,'Como funciona o consórcio de imóvel em 30 segundos','alcance','educativo','reel','planejado', now() + interval '1 day') RETURNING id`, [topic?.id ?? null]);
  await query(`INSERT INTO content_status_history(content_id, to_status, actor, note) VALUES ($1,'planejado','exemplo','Pauta do exemplo')`, [c.id]);
  say(`Conteúdo ${c.id} criado como "planejado".`);
  await enqueue('script', { contentId: c.id, dedupeKey: `script:${c.id}` });

  say('\n## 3 a 6. Roteiro → Criação visual → Vídeo → Validação');
  const t0 = Date.now();
  const steps = await drain({ max: 10 });
  steps.forEach((s) => say(`- ${s.type}: ${s.ok ? 'ok' : `${s.outcome} — ${s.error}`}`));
  say(`Tempo de produção: ${((Date.now() - t0) / 1000).toFixed(0)} s`);

  let content = await one('SELECT * FROM content_items WHERE id=$1', [c.id]);
  say(`Status: **${content.status}** · Exige aprovação humana: ${content.requires_human_approval ? 'sim' : 'não'} (${content.sensitivity_flags.join(', ') || 'sem sinalizações'})`);
  if (content.status !== 'aguardando_aprovacao') { say(`Parou antes da aprovação: ${content.last_error ?? ''}`); return writeOut(); }

  say('\n## 7. Aprovação humana');
  if (flags.publicar && (await getMode()) === 'rascunho') { await setMode('aprovacao', 'exemplo'); say('Modo alterado para "aprovação" para permitir a publicação de teste.'); }
  const r = await approve(c.id, flags.by ?? 'titular@exemplo (demonstração)', 'Aprovado no exemplo');
  say(r.scheduled ? `Aprovado e agendado para ${new Date(r.runAfter).toLocaleString('pt-BR', { timeZone: config.timezone })}.` : `Aprovado. ${r.reason}.`);

  if (flags.publicar && r.scheduled) {
    say('\n## 8. Publicação (Agente 6)');
    await query(`UPDATE jobs SET run_after=now() WHERE content_id=$1 AND type='publish'`, [c.id]);
    const p = await drain({ types: ['publish'], max: 1 });
    p.forEach((s) => say(`- publish: ${s.ok ? 'ok' : `${s.outcome} — ${s.error}`}`));
    content = await one('SELECT * FROM content_items WHERE id=$1', [c.id]);
    say(content.ig_permalink ? `Publicado e confirmado pela API: ${content.ig_permalink}` : `Não publicado. Status: ${content.status}. Motivo: ${content.last_error ?? 'aguardando'}`);
  } else {
    say('\nPublicação não executada neste exemplo (use --publicar com credenciais da Meta configuradas).');
  }
  return writeOut();

  async function writeOut() {
    content = await one('SELECT * FROM content_items WHERE id=$1', [c.id]);
    const f = content.files ?? {};
    if (f.video) fs.copyFileSync(f.video, path.join(outDir, 'reel.mp4'));
    if (f.cover) fs.copyFileSync(f.cover, path.join(outDir, 'capa.jpg'));
    if (f.subtitles) fs.copyFileSync(f.subtitles, path.join(outDir, 'legendas.ass'));
    fs.writeFileSync(path.join(outDir, 'roteiro.json'), JSON.stringify({ script: content.script, visual: content.visual, edit_plan: f.edit_plan, validation: content.validation }, null, 2));
    fs.writeFileSync(path.join(outDir, 'legenda.txt'), `${content.caption}\n\n${content.hashtags.map((h) => `#${h}`).join(' ')}\n`);
    const hist = await many('SELECT from_status, to_status, actor, note FROM content_status_history WHERE content_id=$1 ORDER BY id', [c.id]);
    const assets = await many('SELECT kind, provider, license FROM media_assets WHERE content_id=$1 ORDER BY created_at', [c.id]);
    log.push('\n## Histórico de status', ...hist.map((h) => `- ${h.from_status ?? '∅'} → ${h.to_status} (${h.actor})${h.note ? ` — ${h.note}` : ''}`));
    log.push('\n## Mídias e licenças', ...assets.map((a) => `- ${a.kind}: ${a.provider} — ${a.license}`));
    fs.writeFileSync(path.join(outDir, 'execucao.md'), log.join('\n') + '\n');
    console.log(`\nArquivos em ${outDir}`);
  }
}
