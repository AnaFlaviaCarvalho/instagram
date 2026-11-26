# Exemplo completo: Reel educativo sobre consórcio imobiliário

Arquivos gerados: [examples/reel-consorcio-imobiliario/](../examples/reel-consorcio-imobiliario)
(`reel.mp4`, `capa.jpg`, `legendas.ass`, `roteiro.json`, `legenda.txt`, `execucao.md`).

Para reproduzir:

```bash
LLM_PROVIDER=mock STOCK_PROVIDER=local npm run example:reel     # sem custo
npm run example:reel                                              # com Claude, Pexels e voz, se configurados
```

![Quadros do Reel](../examples/reel-consorcio-imobiliario/quadros.jpg)

> Esta execução usou o modo simulado dos agentes (roteiro escrito à mão seguindo os mesmos prompts), fundo animado da marca no lugar de B-roll e nenhuma narração, porque o ambiente de desenvolvimento não tinha chaves nem acesso de rede aos provedores. A montagem, as legendas, a trilha, a capa, a validação e a aprovação foram executadas de verdade pelo pipeline.

## 1. Pesquisa (Agente 2)

Pautas priorizadas do dia:

| Prioridade | Pauta | Formato |
|---|---|---|
| 90 | Como funciona o consórcio de imóvel em 30 segundos | Reel |
| 80 | Consórcio ou financiamento: qual combina com você? | Carrossel |
| 60 | Bastidores: um dia de consultora em Petrópolis | Reel |

## 2. Planejamento (Agente 1)

Escolhida a pauta de prioridade 90. Objetivo: alcance. Pilar: educativo. Formato: Reel. Agendado para o dia seguinte, 19:00.

## 3. Roteiro (Agente 3)

| Tempo | Enquadramento | Texto na tela | Narração |
|---|---|---|---|
| 0–3 s (gancho) | — | Consórcio de imóvel em 30s | Quer comprar seu imóvel com planejamento? Entenda o consórcio em 30 segundos. |
| 3–9 s | Plano médio (B-roll) | Um grupo, um objetivo | No consórcio, um grupo de pessoas se une com o mesmo objetivo. Todo mês, cada participante paga a sua parcela. |
| 9–15 s | Close no detalhe | Sorteio ou lance | Todo mês acontecem contemplações, por sorteio ou por lance. Quem é contemplado recebe a carta de crédito. |
| 15–20 s | Plano aberto | Casa, apê, terreno ou obra | Com a carta, você pode comprar casa, apartamento, terreno ou até construir. |
| 20–26 s | Plano médio | Planejamento, não pressa | Não existe data garantida para ser contemplado. Por isso o consórcio combina com quem planeja com antecedência. |
| 26–31 s | Detalhe | Taxa de administração | No lugar dos juros do financiamento, existe a taxa de administração, diluída nas parcelas. |
| 31–36 s | Close (titular) | Comente CASA | Quer saber se o consórcio combina com o seu plano? Comente CASA ou me chame no WhatsApp. |

Legenda e hashtags: [legenda.txt](../examples/reel-consorcio-imobiliario/legenda.txt).

## 4. Criação visual (Agente 4)

- Capa: "Consórcio de imóvel" / "Entenda em 30 segundos".
- Paleta: bordô #7A0019, vermelho #C8102E, branco, preto.
- Texto na tela em caixa bordô; legenda em caixa preta; faixa bordô com o nome do perfil.
- Buscas de B-roll (Pexels/Pixabay): `people planning meeting table`, `house keys hand`, `modern house exterior`, `woman planning notebook`, `calculator desk documents`, `happy family new home`.

## 5. Edição de vídeo (Agente 5 + FFmpeg)

- 7 cenas com transições (fade, dissolve, slideup).
- Legendas sincronizadas com destaque em "sorteio", "lance", "planejamento" e "CASA".
- Trilha original gerada pelo sistema; com narração, a trilha baixa sozinha quando há fala.
- Saída: MP4 H.264 + AAC 48 kHz, 1080 × 1920, 30 fps, 36 s, ~7,5 MB, `+faststart`. Capa JPEG 1080 × 1920.

## 6. Validação

- Estrutura: gancho ≤ 3 s, cenas com fala/enquadramento/texto, CTA, legenda ≤ 2.200 caracteres, ≤ 30 hashtags. **OK.**
- Promessas proibidas: nenhuma. O texto diz que não há data garantida e cita a taxa de administração. **OK.**
- Sinalizações: `condicoes` (lance, parcela, taxa de administração) e `comparacao_financeira` (juros, financiamento). **Exige aprovação humana.**

## 7. Aprovação

O conteúdo chega na aba **Aprovações** com as sinalizações em destaque. A titular assiste, lê e aprova (ou pede ajustes). No exemplo foi aprovado no modo rascunho, então ficou "aprovado" sem ir para publicação.

## 8. Agendamento

No modo **aprovação**, a aprovação agenda a publicação para a data prevista (job `publish` com chave única `publish:<id>`).

## 9. Publicação (Agente 6)

Sequência real de chamadas da Content Publishing API, registrada na tabela `publish_attempts`:

1. `GET /{ig-user-id}/content_publishing_limit` — confere a cota de 24 h.
2. `POST /{ig-user-id}/media` com `media_type=REELS`, `caption`, `share_to_feed=true` e `video_url` + `cover_url` (com URL pública) **ou** `upload_type=resumable` + `POST rupload.facebook.com/ig-api-upload/...` (sem URL pública).
3. `GET /{container-id}?fields=status_code` até `FINISHED`.
4. `POST /{ig-user-id}/media_publish` com `creation_id`.
5. `GET /{media-id}?fields=id,permalink,timestamp` — **só aqui** o conteúdo vira "publicado", com o link salvo.

Se a etapa 4 cair por falha de rede, o sistema procura o post entre os recentes antes de tentar de novo, para não duplicar.

## 10. Monitoramento

Métricas de `GET /{media-id}/insights` (alcance, visualizações, curtidas, comentários, salvamentos, compartilhamentos, interações e, em Reels, tempo médio assistido) coletadas 1 h, 24 h, 72 h e 7 dias depois. Comentários são classificados pelo Agente 7; quem comentar "CASA" vira lead "novo", e a resposta sugerida espera aprovação.

## 11. Relatório e 12. Otimização

Na segunda-feira, o Agente 8 compara o Reel com os demais da semana usando só os números da API e sugere experimentos (ex.: "gancho em forma de pergunta aumenta a retenção? medir o tempo médio assistido por 2 semanas"). O relatório entra no planejamento da semana seguinte do Agente 1.
