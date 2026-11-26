# Operação do dia a dia

## 1. Iniciar o sistema

```bash
docker compose up -d          # ou: npm start + npm run worker
```

O dashboard abre pedindo e-mail e senha. Papéis:

| Papel | Pode |
|---|---|
| `viewer` | ver tudo |
| `approver` | aprovar, reprovar, pedir ajustes, responder comentários, registrar consentimento de leads, **acionar** o botão de interrupção |
| `admin` | tudo, inclusive mudar o modo, limites, regras, liberar a fila e **desligar** o botão de interrupção |

## 2. Configurar o perfil

1. No `.env`: `PROFILE_NAME`, `PROFILE_HANDLE`, `PROFILE_CITY`, `PROFILE_WHATSAPP`. Reinicie o app e o worker.
2. No dashboard, aba **Controles**:
   - **Dados confirmados:** números que o roteirista pode usar (prazos, faixas de carta, regras de grupo). Sem dado confirmado, ele escreve `[DADO A CONFIRMAR]` e a validação bloqueia.
   - **Histórias de clientes autorizadas:** só com autorização por escrito.
   - **Limites de gasto:** diário e mensal em dólar.
   - **Regras do modo automático:** formatos, pilares e máximo de posts por dia.
3. Se tiver o logo oficial autorizado, configure `BRAND_LOGO_FILE`. Sem ele, as peças usam só as cores e o nome.

## 3. Ciclo semanal automático (n8n)

| Quando | O que acontece |
|---|---|
| Todo dia 07:00 | Pesquisa gera pautas priorizadas |
| Segunda 08:00 | Analista gera o relatório da semana anterior |
| Segunda 09:00 | Estrategista monta o calendário da semana e cria os conteúdos |
| Contínuo | Worker escreve, cria visual, monta o vídeo e valida |
| A cada hora (8h–20h) | Alerta se houver aprovação pendente ou etapa bloqueada |
| A cada 15 min | Comentários novos são classificados |
| Horário agendado | Publicação (se aprovada e o modo permitir) |
| 1 h, 24 h, 72 h e 7 dias depois | Coleta de métricas |

Também dá para criar um conteúdo na hora, na aba **Conteúdos → Novo conteúdo**.

## 4. Aprovar um conteúdo

1. Aba **Aprovações** → clique no conteúdo.
2. Assista ao vídeo ou veja os slides, leia roteiro, legenda e hashtags.
3. Veja as **sinalizações** (ex.: `condicoes`, `comparacao_financeira`) e as licenças das mídias.
4. Escolha:
   - **Aprovar:** no modo aprovação, agenda para a data prevista. No modo rascunho, fica aprovado mas não é publicado.
   - **Pedir ajustes:** escreva o que mudar; volta ao roteirista com as suas observações.
   - **Reprovar:** encerra.

## 5. Publicação de teste

Faça depois do plano de validação (ver [VALIDACAO.md](VALIDACAO.md)):

1. **Controles → Modo → Aprovação.**
2. Crie um conteúdo neutro (ex.: "Bastidores: minha mesa de trabalho"), aprove e clique em **Publicar agora**.
3. Acompanhe na página do conteúdo a tabela **Chamadas à API de publicação**: container → upload → status → publish → verify.
4. O conteúdo só aparece como **Publicado** com o link do Instagram retornado pela API. Abra o link para conferir.
5. Se algo falhar, a mensagem aparece em vermelho e na aba Fila. Falhas temporárias são repetidas sem duplicar o post.

Pela linha de comando: `node src/cli/index.js example-reel --publicar` gera o Reel de exemplo e tenta publicá-lo depois da aprovação.

## 6. Acompanhar resultados

- **Visão geral:** pendências, publicações confirmadas e métricas principais.
- **Relatórios:** relatório semanal com melhores e piores conteúdos, recomendações e experimentos.
- **Comentários e leads:** responda com um clique (a resposta sugerida pode ser editada). Registre o consentimento antes de levar um lead para o WhatsApp; o sistema abre a conversa com o link `wa.me` e, se configurado, envia o lead ao CRM.

## 7. Emergência

- **⏻ Interromper tudo** no topo do dashboard: para a fila, os agentes e a publicação imediatamente.
- Pela linha de comando: `node src/cli/index.js kill` (e `kill off` para retomar).
- Para voltar a só gerar rascunhos: `node src/cli/index.js mode rascunho`.

## 8. Comandos úteis

```bash
node src/cli/index.js status                  # estados, fila e gastos
node src/cli/index.js trigger research        # disparar a pesquisa agora
node src/cli/index.js trigger plan            # planejar a semana agora
node src/cli/index.js unblock                 # liberar etapas bloqueadas depois de corrigir a causa
node src/cli/index.js approve <id> --by=voce@email.com
```
