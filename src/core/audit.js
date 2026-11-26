import { query } from '../db/index.js';

export async function audit(actor, action, entity = null, entityId = null, details = {}) {
  await query(
    'INSERT INTO audit_log(actor, action, entity, entity_id, details) VALUES ($1,$2,$3,$4,$5)',
    [actor, action, entity, entityId ? String(entityId) : null, details],
  );
}
