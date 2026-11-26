import { one, query } from '../db/index.js';
import { audit } from './audit.js';
import { KillSwitchError } from './errors.js';

export const MODES = ['rascunho', 'aprovacao', 'automatico'];

export async function getSetting(key, fallback = null) {
  const r = await one('SELECT value FROM settings WHERE key=$1', [key]);
  return r ? r.value : fallback;
}
export async function setSetting(key, value, actor = 'sistema') {
  await query(
    `INSERT INTO settings(key, value, updated_by, updated_at) VALUES ($1,$2,$3, now())
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`,
    [key, JSON.stringify(value), actor],
  );
  await audit(actor, 'setting.update', 'settings', key, { value });
}

export async function getMode() { return (await getSetting('mode', 'rascunho')) ?? 'rascunho'; }
export async function setMode(mode, actor) {
  if (!MODES.includes(mode)) throw new Error(`Modo inválido: ${mode}. Use ${MODES.join(', ')}`);
  await setSetting('mode', mode, actor);
}

export async function getKillSwitch() { return (await getSetting('kill_switch')) ?? { active: false }; }
export async function setKillSwitch(active, reason, actor) {
  await setSetting('kill_switch', { active: !!active, reason: reason ?? null, at: new Date().toISOString(), by: actor }, actor);
}
export async function assertNotKilled() {
  const ks = await getKillSwitch();
  if (ks.active) throw new KillSwitchError(ks.reason);
}
