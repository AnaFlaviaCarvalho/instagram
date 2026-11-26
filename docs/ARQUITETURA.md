# Arquitetura

## Visão geral

```mermaid
flowchart LR
  subgraph Agendamento
    N8N[n8n<br/>gatilhos cron]
  end
  subgraph App[App Node.js]
    API[API + Dashboard]
    ORQ[Orquestrador<br/>código determinístico]
    Q[(Fila jobs)]
  end
  subgraph Agentes[Agentes de IA - Claude]
    A1[1 Estrategista]
    A2[2 Pesquisa]
    A3[3 Copywriter]
    A4[4 Diretor de criação]
    A5[5 Produtor de vídeo]
    A6[6 Publicação]
    A7[7 Relacionamento]
    A8[8 Analista]
  end
  DB[(PostgreSQL)]
  FF[FFmpeg]
  META[Meta Graph API<br/>Instagram]
  STOCK[Pexels / Pixabay]
  TTS[ElevenLabs ou<br/>gravação da titular]
  CRM[CRM / WhatsApp]
  HUM((Titular<br/>aprovação))

  N8N -->|POST /api/triggers| API
  API --> Q
  ORQ <--> Q
  ORQ <--> DB
  ORQ --> A1 & A2 & A3 & A4 & A5 & A6 & A7 & A8
  A5 --> FF
  ORQ --> STOCK
  ORQ --> TTS
  ORQ -->|publica só se aprovado| META
  META -->|webhook comentários| API
  API <--> HUM
  ORQ --> CRM
```

## Fluxo de cada conteúdo

```mermaid
stateDiagram-v2
  [*] --> planejado: Pesquisa + Planejamento
  planejado --> roteirizado: Copywriter
  roteirizado --> visual_pronto: Diretor de criação
  visual_pronto --> video_pronto: Produtor de vídeo (Reels)
  visual_pronto --> validado: carrossel / imagem
  video_pronto --> validado: Validação
  validado --> bloqueado: promessa proibida / erro estrutural
  validado --> aguardando_aprovacao
  validado --> aprovado: modo automático + pré-autorizado + não sensível
  aguardando_aprovacao --> aprovado: titular aprova
  aguardando_aprovacao --> planejado: pede ajustes
  aguardando_aprovacao --> reprovado
  aprovado --> agendado: modo ≠ rascunho
  agendado --> publicando
  publicando --> publicado: API confirmou ID + permalink
  publicado --> monitorando
  monitorando --> concluido: métricas 1h, 24h, 72h, 7d
```

Etapas que falham repetem com espera crescente. Etapas que dependem de algo que só a titular resolve (credencial ausente, botão de interrupção, limite de gastos, regra de política) ficam **bloqueadas**, aparecem em "Precisa da sua ação" no dashboard e não gastam tentativas.

## Decisões principais

| Decisão | Motivo |
|---|---|
| Orquestrador em código, não em IA | Quem decide publicar precisa ser previsível, auditável e testável. Os agentes só produzem conteúdo e análises. |
| Fila no PostgreSQL (`FOR UPDATE SKIP LOCKED`) | Um serviço a menos para manter. Recupera etapas interrompidas e impede passos duplicados com `dedupe_key`. |
| n8n só agenda | Os fluxos ficam simples (gatilho → chamada HTTP). Toda regra de negócio fica no código, com testes. Há um agendador interno opcional para quem não quiser o n8n. |
| Saída estruturada (JSON Schema) | Cada agente devolve um objeto validado pela API, sem parsing frágil. |
| Publicação idempotente | O ID do container é salvo antes de publicar. Numa nova tentativa, um container já publicado é recuperado, não recriado. Após falha de rede no `media_publish`, o sistema procura o post antes de tentar de novo. |
| Confirmação obrigatória | Só vira "publicado" depois de `GET /{media-id}` devolver ID e permalink. |
| B-roll de bancos com licença | Pexels e Pixabay permitem uso comercial. Cada clipe guarda licença, autor e link de origem. Sem chave, o sistema usa fundo animado da marca. |
| Voz só com consentimento | Voz sintética da titular só roda com `VOICE_CONSENT_CONFIRMED=true` e referência do consentimento. |

## Agentes

| # | Agente | Entrada | Saída | Prompt |
|---|---|---|---|---|
| — | Orquestrador | estado do conteúdo | próxima etapa | [00-orquestrador.md](../src/agents/prompts/00-orquestrador.md) |
| 1 | Estrategista | relatório anterior, pautas | posicionamento, pilares, calendário | [01-estrategista.md](../src/agents/prompts/01-estrategista.md) |
| 2 | Pesquisa | fontes autorizadas, dúvidas reais | pautas priorizadas com justificativa | [02-pesquisa.md](../src/agents/prompts/02-pesquisa.md) |
| 3 | Copywriter | tema, formato, dados confirmados | roteiro, legenda, CTA, hashtags | [03-copywriter.md](../src/agents/prompts/03-copywriter.md) |
| 4 | Diretor de criação | roteiro | capa, paleta, buscas de B-roll, prompts de imagem | [04-diretor-criacao.md](../src/agents/prompts/04-diretor-criacao.md) |
| 5 | Produtor de vídeo | roteiro, clipes, narração | plano de edição → FFmpeg | [05-produtor-video.md](../src/agents/prompts/05-produtor-video.md) |
| 6 | Publicação | conteúdo validado | revisão final; publicação por código | [06-publicacao.md](../src/agents/prompts/06-publicacao.md) |
| 7 | Relacionamento | comentário | classificação, resposta sugerida, lead | [07-relacionamento.md](../src/agents/prompts/07-relacionamento.md) |
| 8 | Analista | métricas reais da API | relatório semanal e experimentos | [08-analista.md](../src/agents/prompts/08-analista.md) |

Todos os prompts recebem o bloco fixo [_base.md](../src/agents/prompts/_base.md) com o contexto do perfil e as regras invioláveis.

## Segurança

- **Modos:** rascunho (padrão, nunca publica), aprovação (só com aprovação humana) e automático (só o pré-autorizado, dentro das regras de formato, pilar e limite diário).
- **Aprovação humana obrigatória** para temas sensíveis, em qualquer modo, detectada por regras (`src/core/compliance.js`) e pela revisão do Agente 6.
- **Bloqueio** de promessas proibidas: contemplação garantida, lucro, crédito aprovado, "sem juros" sem citar a taxa de administração.
- **Botão de interrupção geral:** para tudo na hora (fila, agentes e publicação). Aprovadoras podem acionar; só admin desliga.
- **Controle de acesso:** papéis admin, approver e viewer; senhas com scrypt; token separado para o n8n.
- **Credenciais** só no `.env`. Nada de senha do Instagram: apenas tokens oficiais da Meta.
- **Limites de gasto** diário e mensal: chamadas pagas são bloqueadas ao atingir o limite.
- **Histórico de ações** (`audit_log`) e histórico de status de cada conteúdo.
- **LGPD:** lead só é encaminhado depois de registrado o consentimento; comentários públicos nunca pedem dados pessoais.
