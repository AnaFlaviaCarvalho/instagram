# Credenciais e permissões

## Checklist

| Item | Para quê | Variável |
|---|---|---|
| Conta profissional do Instagram (Empresa ou Criador) vinculada a uma Página do Facebook | publicar e ler métricas | — |
| App na Meta for Developers (tipo Business) com o produto Instagram | acesso à API | `META_APP_SECRET` |
| Token de acesso de longa duração (de preferência de **usuário do sistema** do Business Manager) | autenticação | `META_ACCESS_TOKEN` |
| ID da conta do Instagram (`instagram_business_account`) | endereço da conta na API | `META_IG_USER_ID` |
| Webhook de comentários (opcional) | comentários em tempo real | `META_WEBHOOK_VERIFY_TOKEN` |
| Chave da Anthropic | agentes de IA | `ANTHROPIC_API_KEY` |
| Chave do Pexels ou Pixabay (grátis) | B-roll com licença | `PEXELS_API_KEY` / `PIXABAY_API_KEY` |
| ElevenLabs + consentimento (opcional) | narração com a sua voz | `ELEVENLABS_*`, `VOICE_CONSENT_*` |
| Webhook do CRM (opcional) | receber leads com consentimento | `CRM_WEBHOOK_URL`, `CRM_WEBHOOK_SECRET` |

## Permissões do App da Meta

- `instagram_basic`
- `instagram_content_publish`
- `instagram_manage_comments`
- `instagram_manage_insights`
- `pages_show_list`
- `pages_read_engagement`
- `business_management` (para token de usuário do sistema)

Como o app vai operar a sua própria conta, e você é administradora do app, o acesso padrão costuma bastar, sem revisão do app. Se outra pessoa for usar, a Meta pede App Review.

## Token que não expira sozinho

1. No Business Manager: **Configurações do negócio → Usuários → Usuários do sistema → Adicionar** (papel Admin).
2. Atribua a Página e a conta do Instagram a esse usuário.
3. **Gerar novo token**, escolha o app e marque as permissões acima.
4. Cole em `META_ACCESS_TOKEN`.

Se o token vencer ou perder permissão, o sistema **bloqueia** a etapa e mostra o aviso no dashboard. Depois de trocar o token, clique em **Liberar jobs bloqueados** na aba Fila.

## Descobrir o `META_IG_USER_ID`

```bash
curl "https://graph.facebook.com/v23.0/me/accounts?fields=name,instagram_business_account&access_token=SEU_TOKEN"
```

Use o `id` dentro de `instagram_business_account`.

## Webhook de comentários

1. No app: **Webhooks → Instagram → Assinar** o campo `comments`.
2. URL de retorno: `https://SEU_DOMINIO/webhooks/meta`.
3. Token de verificação: o mesmo valor de `META_WEBHOOK_VERIFY_TOKEN`.
4. O sistema confere a assinatura `X-Hub-Signature-256` com o `META_APP_SECRET`.

Sem webhook, o fluxo do n8n busca comentários a cada 15 minutos.

## Limites da API

- Publicações: o sistema consulta `content_publishing_limit` antes de cada post e respeita a cota de 24 h.
- Reels: MP4 H.264 + AAC até 48 kHz, 9:16, de 3 s a 15 min. O pipeline gera 1080 × 1920, 30 fps.
- Stories não são publicados pela API neste sistema: o Agente 3 gera o roteiro e a titular publica pelo app.
- Mensagens diretas: a resposta é sugerida no dashboard e enviada pelo app do Instagram.
