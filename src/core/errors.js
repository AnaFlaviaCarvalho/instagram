export class AutopilotError extends Error {
  constructor(message, code, extra = {}) { super(message); this.code = code; Object.assign(this, extra); }
}
// Integração sem credencial/indisponível: a etapa é interrompida e marcada como bloqueada.
export class IntegrationUnavailableError extends AutopilotError {
  constructor(integration, message) { super(message ?? `Integração indisponível: ${integration}`, 'INTEGRATION_UNAVAILABLE', { integration }); }
}
export class KillSwitchError extends AutopilotError {
  constructor(reason) { super(`Botão de interrupção geral ativo${reason ? `: ${reason}` : ''}`, 'KILL_SWITCH'); }
}
export class BudgetExceededError extends AutopilotError {
  constructor(detail) { super(`Limite de gastos com APIs atingido (${detail})`, 'BUDGET_EXCEEDED'); }
}
export class PolicyError extends AutopilotError {
  constructor(message, details) { super(message, 'POLICY', { details }); }
}
export class InvalidTransitionError extends AutopilotError {
  constructor(from, to) { super(`Transição de status inválida: ${from} → ${to}`, 'INVALID_TRANSITION'); }
}
export function isBlocking(err) {
  return ['INTEGRATION_UNAVAILABLE', 'KILL_SWITCH', 'BUDGET_EXCEEDED', 'POLICY'].includes(err?.code);
}
