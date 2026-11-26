// Encaminhamento de leads (LGPD): só com consentimento registrado.
// - WhatsApp: gera link wa.me para a titular iniciar o atendimento manualmente.
//   Disparos automáticos pelo WhatsApp Business exigem modelo aprovado e opt-in,
//   e ficam desligados por padrão.
// - CRM: envia um webhook assinado (HMAC-SHA256) para o CRM configurado.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { PolicyError } from '../core/errors.js';

export function whatsappLink(phoneDigits, message) {
  const digits = String(phoneDigits ?? '').replace(/\D/g, '');
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function signPayload(body, secret) {
  return crypto.createHmac('sha256', secret).update(body).digest('hex');
}

export async function forwardLeadToCrm(lead, { fetchImpl = fetch } = {}) {
  if (!lead.consent_at) throw new PolicyError('Lead sem consentimento registrado: não pode ser encaminhado (LGPD)');
  if (!config.crm.webhookUrl) return { skipped: true, reason: 'CRM_WEBHOOK_URL não configurado' };
  const body = JSON.stringify({
    source: 'instagram-autopilot', lead_id: lead.id, name: lead.name, ig_username: lead.ig_username,
    whatsapp: lead.whatsapp, interest: lead.interest, consent_at: lead.consent_at, consent_text: lead.consent_text,
  });
  const headers = { 'Content-Type': 'application/json' };
  if (config.crm.webhookSecret) headers['X-Signature-256'] = `sha256=${signPayload(body, config.crm.webhookSecret)}`;
  const res = await fetchImpl(config.crm.webhookUrl, { method: 'POST', headers, body });
  if (!res.ok) throw new Error(`CRM respondeu ${res.status}`);
  return { ok: true, status: res.status };
}
