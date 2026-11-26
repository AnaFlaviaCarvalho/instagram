# Testes e plano de validação

## Testes automatizados

```bash
createdb autopilot_test     # uma vez
npm test
```

Os testes rodam com IA simulada, sem B-roll externo e sem nenhuma chamada real à Meta (o endereço da API aponta para uma porta local fechada). Cobrem:

| Arquivo | O que garante |
|---|---|
| `compliance.test.js` | temas sensíveis exigem humano; promessas proibidas bloqueiam; limites do Instagram |
| `units.test.js` | máquina de estados não pula etapas; legendas; linha do tempo; especificação de Reels; backoff |
| `meta.test.js` | parâmetros oficiais da Graph API; token inválido bloqueia; erros transitórios repetem; token nunca aparece em mensagens |
| `queue.test.js` | sem passos duplicados; dois workers não pegam o mesmo job; recuperação após queda; bloqueio sem gastar tentativa |
| `publisher.test.js` | rascunho nunca publica; kill switch; aprovação humana; pré-autorização; sem post duplicado após falha de rede; confirmação obrigatória por permalink; limite diário |
| `pipeline.test.js` | fluxo completo até a aprovação com **vídeo real** (1080×1920, H.264/AAC); pedidos de ajuste; bloqueio por promessa; modo automático; pesquisa e planejamento; leads sem consentimento; limite de gastos |
| `api.test.js` | login obrigatório; papéis; token do n8n; assinatura do webhook da Meta |

## Plano de validação antes da publicação automática

### Fase 1 — Instalação (1 dia)
- [ ] `npm test` passa no servidor.
- [ ] `node src/cli/index.js example-reel` gera o Reel de exemplo.
- [ ] Dashboard abre com login; usuário admin e usuário aprovador criados.
- [ ] Botão de interrupção testado: liga, a fila para; desliga, a fila volta.

### Fase 2 — Integrações sem publicar (2 a 3 dias, modo **rascunho**)
- [ ] `node src/cli/index.js trigger account` registra o número real de seguidores (testa token e permissões).
- [ ] Um Reel com B-roll do Pexels/Pixabay é gerado e as licenças aparecem na página do conteúdo.
- [ ] Se usar voz: uma narração é gerada e a legenda acompanha a fala.
- [ ] Um comentário real aparece em **Comentários e leads** com a classificação certa.
- [ ] Os custos aparecem no topo do dashboard e batem com o painel da Anthropic.

### Fase 3 — Qualidade do conteúdo (2 semanas, modo **rascunho**)
- [ ] Pelo menos 10 conteúdos revisados.
- [ ] Nenhum número, condição ou depoimento inventado (todos marcados como `[DADO A CONFIRMAR]` ou vindos dos dados confirmados).
- [ ] Todo conteúdo com preço, condição, comparação ou depoimento chegou marcado como "exige aprovação humana".
- [ ] Tom de voz aprovado pela titular. Ajustes de estilo foram para os prompts em `src/agents/prompts/`.

### Fase 4 — Publicação de teste (1 dia, modo **aprovação**)
- [ ] Um conteúdo neutro aprovado e publicado com **Publicar agora**.
- [ ] O link do Instagram retornado pela API abre o post certo.
- [ ] A capa, a legenda e as hashtags saíram como esperado.
- [ ] Depois de 1 h, as primeiras métricas aparecem na página do conteúdo.

### Fase 5 — Operação assistida (4 semanas, modo **aprovação**)
- [ ] 3 ou mais publicações por semana, todas aprovadas pela titular.
- [ ] Nenhuma publicação duplicada nem perdida (conferir a aba Fila e o perfil).
- [ ] Dois relatórios semanais gerados com métricas reais e recomendações aproveitáveis.
- [ ] Leads registrados com consentimento antes de ir para o WhatsApp.

### Critérios para ligar o modo **automático**
Só quando **todos** forem verdadeiros:
- [ ] 20 ou mais conteúdos educativos/institucionais aprovados sem precisar de ajuste de conformidade.
- [ ] Nenhum alerta de conformidade não detectado pelas regras nas fases 3 a 5.
- [ ] Zero falhas de publicação sem recuperação.
- [ ] Regras do automático revisadas em **Controles** (formatos, pilares, até 1 ou 2 posts por dia).
- [ ] Rotina definida: a titular revisa o dashboard pelo menos uma vez por dia.

Mesmo no automático, só são publicados conteúdos **pré-autorizados** pela titular e **sem** temas sensíveis. Os demais continuam esperando aprovação.
