// Máquina de estados do conteúdo. Fluxo obrigatório:
// Pesquisa → Planejamento → Roteiro → Criação visual → Edição de vídeo → Validação →
// Aprovação → Agendamento → Publicação → Monitoramento → Relatório → Otimização.
import { getPool, one } from '../db/index.js';
import { InvalidTransitionError } from './errors.js';

const RESUME = ['planejado', 'roteirizado', 'visual_pronto', 'video_pronto', 'validado', 'aprovado', 'agendado', 'publicando', 'cancelado'];

export const TRANSITIONS = {
  pauta: ['planejado', 'cancelado'],
  planejado: ['roteirizado', 'erro', 'bloqueado', 'cancelado'],
  roteirizado: ['visual_pronto', 'erro', 'bloqueado', 'cancelado'],
  visual_pronto: ['video_pronto', 'validado', 'erro', 'bloqueado', 'cancelado'], // carrossel e imagem pulam o vídeo
  video_pronto: ['validado', 'erro', 'bloqueado', 'cancelado'],
  validado: ['aguardando_aprovacao', 'aprovado', 'bloqueado', 'cancelado'],
  aguardando_aprovacao: ['aprovado', 'reprovado', 'planejado', 'cancelado'],
  aprovado: ['agendado', 'publicando', 'planejado', 'cancelado'],
  agendado: ['publicando', 'aprovado', 'planejado', 'cancelado'],
  publicando: ['publicado', 'erro', 'bloqueado', 'agendado'],
  publicado: ['monitorando'],
  monitorando: ['concluido'],
  concluido: [],
  reprovado: ['planejado', 'cancelado'],
  bloqueado: RESUME,
  erro: RESUME,
  cancelado: [],
};

export function canTransition(from, to) { return (TRANSITIONS[from] ?? []).includes(to); }

// Transição atômica (SELECT ... FOR UPDATE) com histórico.
export async function transition(contentId, to, actor, note = null, extra = {}) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const cur = await client.query('SELECT status FROM content_items WHERE id=$1 FOR UPDATE', [contentId]);
    const from = cur.rows[0]?.status;
    if (!from) throw new Error(`Conteúdo ${contentId} não encontrado`);
    if (from === to) { await client.query('COMMIT'); return { from, to, unchanged: true }; }
    if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
    const sets = ['status=$2', 'updated_at=now()'];
    const vals = [contentId, to];
    for (const [k, v] of Object.entries(extra)) {
      if (!/^[a-z_]+$/.test(k)) throw new Error(`Campo inválido: ${k}`);
      vals.push(v); sets.push(`${k}=$${vals.length}`);
    }
    await client.query(`UPDATE content_items SET ${sets.join(', ')} WHERE id=$1`, vals);
    await client.query('INSERT INTO content_status_history(content_id, from_status, to_status, actor, note) VALUES ($1,$2,$3,$4,$5)',
      [contentId, from, to, actor, note]);
    await client.query('COMMIT');
    return { from, to };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function getContent(id) { return one('SELECT * FROM content_items WHERE id=$1', [id]); }
