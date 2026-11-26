# Instalação

## Opção A — Docker (recomendado para produção)

1. Instale Docker e Docker Compose no servidor.
2. Clone o repositório e crie o `.env`:
   ```bash
   git clone https://github.com/AnaFlaviaCarvalho/instagram.git && cd instagram
   cp .env.example .env
   openssl rand -hex 32   # use para INTERNAL_API_TOKEN
   openssl rand -hex 32   # use para N8N_ENCRYPTION_KEY
   ```
   Preencha `POSTGRES_PASSWORD`, `INTERNAL_API_TOKEN`, `N8N_ENCRYPTION_KEY`, `ANTHROPIC_API_KEY`, as variáveis `META_*` e, se quiser, `PEXELS_API_KEY`.
3. Suba os serviços:
   ```bash
   docker compose up -d --build
   docker compose exec app node src/cli/index.js migrate
   docker compose exec -e NEW_USER_PASSWORD='senha-forte-aqui' app node src/cli/index.js user:add voce@email.com "Seu Nome" admin
   ```
4. Abra o dashboard em `http://SEU_SERVIDOR:3000` e o n8n em `http://SEU_SERVIDOR:5678`.
5. No n8n: **Workflows → Import from File** e importe cada arquivo de `n8n/workflows/`. Ative todos.

Serviços do `docker-compose.yml`:

| Serviço | Papel |
|---|---|
| `postgres` | banco do sistema e do n8n |
| `app` | dashboard, API, webhooks da Meta e arquivos de mídia |
| `worker` | orquestrador: executa a fila (pode ter mais de um) |
| `n8n` | agendamentos |

## Opção B — Local, sem Docker

Requisitos: Node.js 22+, PostgreSQL 14+, FFmpeg (com libass e libfreetype).

```bash
npm install
cp .env.example .env       # ajuste DATABASE_URL
createdb autopilot && createdb autopilot_test
npm run migrate
npm test
npm start                  # terminal 1: dashboard
npm run worker             # terminal 2: orquestrador
```

Sem o n8n, ligue o agendador interno com `INTERNAL_SCHEDULER=true` no `.env`.

## Hospedagem

O sistema precisa ficar ligado 24 h (worker, webhooks e agendamentos). Opções:

| Opção | Custo aproximado | Observação |
|---|---|---|
| VPS 2 vCPU / 4 GB (Hetzner, DigitalOcean, Contabo, Magalu Cloud, Locaweb) | US$ 5 a 24/mês | Recomendado. Renderização de um Reel de 30 s leva cerca de 40 s nessa máquina. |
| Computador próprio sempre ligado | energia | Funciona, mas depende de internet estável e não pode desligar. |

**URL pública HTTPS:** necessária para o webhook de comentários e para publicar imagens e carrosséis (a Meta baixa os arquivos de uma URL). Caminhos simples: um domínio com proxy reverso (Caddy faz o HTTPS sozinho) ou um túnel gratuito como o Cloudflare Tunnel. Configure em `PUBLIC_BASE_URL`. Reels funcionam sem ela, por upload direto.

## Backup

- Banco: `docker compose exec postgres pg_dump -U autopilot autopilot > backup.sql` (agende diariamente).
- Mídias: volume `storage` (vídeos aprovados e publicados).

## Atualização

```bash
git pull
docker compose up -d --build
docker compose exec app node src/cli/index.js migrate
```
