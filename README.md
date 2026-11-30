# Instagram Autopilot

Agência de marketing digital multiagente para o Instagram profissional de uma consultora e supervisora de consórcios Ademicon em Petrópolis/RJ. O sistema pesquisa pautas, planeja o calendário, escreve roteiros, cria a direção visual, monta Reels de verdade com FFmpeg, valida regras comerciais, pede aprovação, publica pela API oficial da Meta, acompanha comentários e leads e gera relatórios semanais com métricas reais.

> **Segurança em primeiro lugar.** O sistema começa no modo **rascunho** (nunca publica). Preços, condições, promoções, comparações financeiras, depoimentos e alegações de resultado **sempre** exigem aprovação humana. Nada é dado como publicado sem confirmação da API.

## O que tem aqui

| Entregável | Onde |
|---|---|
| 1. Arquitetura e diagrama | [docs/ARQUITETURA.md](docs/ARQUITETURA.md) |
| 2. Estrutura de pastas e código | `src/` (abaixo) |
| 3. Prompts de todos os agentes | [src/agents/prompts/](src/agents/prompts) |
| 4. Banco de dados e esquemas | [db/migrations/001_init.sql](db/migrations/001_init.sql) |
| 5. Workflows exportáveis (n8n) | [n8n/workflows/](n8n/workflows) |
| 6. Pipeline de Reels | [src/video/](src/video) |
| 7. Integração com o Instagram | [src/integrations/meta.js](src/integrations/meta.js), [src/orchestrator/publisher.js](src/orchestrator/publisher.js) |
| 8. Dashboard | [src/dashboard/](src/dashboard) |
| 9. Instalação, configuração e operação | [docs/INSTALACAO.md](docs/INSTALACAO.md), [docs/CONFIGURACAO-META.md](docs/CONFIGURACAO-META.md), [docs/OPERACAO.md](docs/OPERACAO.md) |
| 10. Custos mensais e como reduzir | [docs/CUSTOS.md](docs/CUSTOS.md) |
| 11. Testes e plano de validação | [tests/](tests), [docs/VALIDACAO.md](docs/VALIDACAO.md) |
| Exemplo completo de Reel | [docs/EXEMPLO-REEL.md](docs/EXEMPLO-REEL.md) e [examples/reel-consorcio-imobiliario/](examples/reel-consorcio-imobiliario) |
| Criar a sua própria voz | [docs/VOZ.md](docs/VOZ.md) |
| Reels texto sobre fundo real (Pexels/Pixabay, sem texto queimado) | [docs/REELS-FUNDO-REAL.md](docs/REELS-FUNDO-REAL.md) · `npm run reel:fundo` |

## Início rápido (local, sem custo)

Requisitos: Node.js 22+, PostgreSQL 14+, FFmpeg.

```bash
npm install
cp .env.example .env              # deixe LLM_PROVIDER=mock e STOCK_PROVIDER=local para testar sem chaves
createdb autopilot                 # ou use o docker compose
npm run migrate
npm test                           # usa o banco autopilot_test (TEST_DATABASE_URL)
npm run example:reel               # gera o Reel de exemplo, da pauta até a aprovação
NEW_USER_PASSWORD='uma-senha-forte' npm run cli -- user:add voce@email.com "Seu Nome" admin
npm start                          # dashboard em http://localhost:3000
npm run worker                     # em outro terminal: o orquestrador
```

Com Docker: `cp .env.example .env`, preencha, e `docker compose up -d --build`. Detalhes em [docs/INSTALACAO.md](docs/INSTALACAO.md).

## Estrutura

```
db/migrations/        esquema PostgreSQL
n8n/workflows/        agendamentos exportáveis para o n8n
src/
  agents/             8 agentes: prompts, schemas de saída e respostas simuladas
  cli/                comandos de operação e o exemplo de Reel
  core/               conformidade, estados, modos, kill switch, gastos, acesso, auditoria
  dashboard/          API HTTP e painel web
  integrations/       Meta Graph API, Pexels/Pixabay, ElevenLabs, CRM/WhatsApp
  llm/                cliente do Claude (saída estruturada, custos, fallback)
  orchestrator/       handlers da fila, worker, publicação, gatilhos
  queue/              fila recuperável com deduplicação
  video/              FFmpeg: cenas, legendas, trilha, capa, slides
tests/                testes automatizados (node:test)
docs/                 documentação
examples/             saída do exemplo de Reel
```

## Estado atual

- Construído e testado em ambiente de desenvolvimento (49 testes passando, Reel de exemplo renderizado de verdade).
- As chamadas reais à Meta, Pexels e ElevenLabs foram testadas com respostas simuladas: o ambiente de desenvolvimento não tem acesso de rede a esses serviços. A primeira publicação real deve seguir o [plano de validação](docs/VALIDACAO.md).
- Hospedagem 24/7 ainda a definir (ver [docs/INSTALACAO.md](docs/INSTALACAO.md#hospedagem)).
