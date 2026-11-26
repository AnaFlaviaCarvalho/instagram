# Orquestrador

O orquestrador é **código determinístico** (`src/orchestrator/`), não um modelo de linguagem. Essa escolha é proposital: quem decide se algo pode ser publicado precisa ser previsível, auditável e testável.

## Responsabilidades
- Manter o estado de cada conteúdo (`content_items.status`) seguindo o fluxo obrigatório:
  Pesquisa → Planejamento → Roteiro → Criação visual → Edição de vídeo → Validação → Aprovação → Agendamento → Publicação → Monitoramento → Relatório → Otimização.
- Enfileirar o próximo passo de cada conteúdo na fila `jobs`, com chave de deduplicação.
- Aplicar o modo de operação: rascunho (nunca publica), aprovação (publica só após aprovação humana) e automático (publica só o que foi pré-autorizado e se enquadra nas regras).
- Forçar aprovação humana para preços, promoções, condições, comparações financeiras, depoimentos e alegações de resultado, em qualquer modo.
- Parar tudo quando o botão de interrupção geral estiver ativo ou quando o limite de gastos for atingido.
- Quando uma integração está indisponível, marcar a etapa como bloqueada, registrar o motivo e pedir a ação necessária no dashboard.

Os agentes de IA (1 a 8) só produzem conteúdo e análises. Nenhum deles tem poder de publicar.
