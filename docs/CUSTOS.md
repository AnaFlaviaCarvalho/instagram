# Custos mensais estimados

Premissas: 12 Reels e 4 carrosséis por mês, pesquisa diária, 300 comentários por mês. Preços de referência de novembro de 2026; confira os valores atuais nos sites dos fornecedores. Câmbio de referência: R$ 5,50 por US$.

## Cenário recomendado

| Item | Serviço | Uso | US$/mês |
|---|---|---|---|
| Agentes de IA | Claude Opus 5.5 (US$ 4 entrada / US$ 20 saída por milhão de tokens) | roteiros, revisões, pesquisa, plano, relatório, comentários | 10 a 15 |
| B-roll | Pexels ou Pixabay | ilimitado | 0 |
| Narração | Gravação própria **ou** ElevenLabs Starter (~30 mil caracteres) | ~6 mil caracteres por mês | 0 a 5 |
| Trilha | Gerada pelo sistema ou biblioteca licenciada | — | 0 |
| Publicação e métricas | API oficial da Meta | — | 0 |
| Agendamento | n8n auto-hospedado | — | 0 |
| Servidor | VPS 2 vCPU / 4 GB | 24 h | 5 a 24 |
| HTTPS | Cloudflare Tunnel ou Caddy + domínio | — | 0 a 1 |
| **Total** | | | **≈ US$ 15 a 45 (≈ R$ 85 a 250)** |

### De onde vem o custo de IA

| Etapa | Por execução (aprox.) | Vezes no mês | US$/mês |
|---|---|---|---|
| Roteiro + direção visual + plano de edição + revisão (por conteúdo) | 0,20 a 0,30 | 16 | 3,2 a 4,8 |
| Pesquisa diária | 0,05 a 0,08 | 30 | 1,5 a 2,4 |
| Planejamento semanal | 0,10 a 0,20 | 4 | 0,4 a 0,8 |
| Relatório semanal | 0,10 a 0,20 | 4 | 0,4 a 0,8 |
| Classificação de comentários | ~0,015 | 300 | 4,5 |

O custo real de cada chamada fica registrado na tabela `api_usage` e aparece no topo do dashboard. Os limites diário e mensal bloqueiam novas chamadas ao serem atingidos (padrão: US$ 5/dia e US$ 40/mês).

## Como reduzir

1. **Esforço menor nas tarefas simples.** Classificação de comentários e plano de edição já usam `effort: low`. Pode baixar o padrão em `ANTHROPIC_EFFORT`.
2. **Modelo mais barato só onde a qualidade se mantém.** Definir `ANTHROPIC_MODEL_LIGHT=claude-haiku-5-5` (US$ 0,10 / US$ 0,50) usa esse modelo só na classificação de comentários e reduz essa linha para centavos. Teste com comentários reais antes.
3. **Cache de prompt** já está ligado nos prompts fixos dos agentes.
4. **Narração gravada por você** custa zero e soa mais autêntica.
5. **VPS menor** (2 GB) funciona se os vídeos forem renderizados um por vez; só fica mais lento.
6. **Menos pesquisa:** rodar a pesquisa 3 vezes por semana em vez de todo dia.

## Opções que aumentam o custo (não incluídas)

| Opção | Custo típico | Quando vale |
|---|---|---|
| Clonagem profissional de voz (ElevenLabs Creator) | ~US$ 22/mês | se quiser narração sintética com qualidade de estúdio |
| Geração de imagens por IA | US$ 0,02 a 0,08 por imagem | carrosséis com fotos geradas em vez de layout tipográfico |
| Banco de vídeo pago (Storyblocks, Envato) | US$ 15 a 30/mês | mais variedade de B-roll local |
| Avatar em vídeo | US$ 30+/mês | só com autorização expressa da titular |
