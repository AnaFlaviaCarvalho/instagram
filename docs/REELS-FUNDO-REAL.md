# Reels "texto sobre fundo real"

Gera Reels verticais de 6 a 15 s com vídeo real de banco gratuito (carros, motos, estradas, cidades, imóveis, paisagens), texto branco centralizado em blocos com contorno e sombra, legenda completa com CTA **EU QUERO** e metadados. Não precisa de banco de dados nem do orquestrador.

## Como funciona

1. **Busca** nas APIs oficiais do Pexels e do Pixabay (em inglês; termos em português são traduzidos).
2. **Filtro por metadados:** descarta clipes cujo título/tags indicam texto, logotipo, letreiro, tela, animação ou motion graphics, e clipes com menos de 6 s ou abaixo de 720p.
3. **Download** do arquivo oferecido pelo próprio provedor (menor lado próximo de 1080, sem baixar 4K).
4. **Checagem de texto queimado por OCR:** 5 quadros ao longo do clipe passam pelo Tesseract. Duas ou mais palavras legíveis → o vídeo é descartado e marcado como `rejeitado` no catálogo (não é baixado de novo).
5. **Catálogo local** em `assets/videos/catalogo.json`: provedor, ID, URL original, página, autor, licença, data do download, resolução, duração, palavras-chave, hash SHA-256, resultado do OCR e quantas vezes foi usado. Duplicados (mesmo hash) são descartados; fundos menos usados têm prioridade.
6. **Título e legenda** inéditos (o histórico em `output/metadata/historico-titulos.json` evita repetir os 10 últimos), com ressalvas obrigatórias e checagem de conformidade.
7. **Renderização** em 1080×1920, H.264, 30 fps, AAC quando houver áudio: recorte sem deformar, trecho de 6–15 s, zoom progressivo de 7%, fundo escurecido, texto dentro da área segura do Instagram.

Saída em `output/reels/<data-hora>/`: `video.mp4`, `legenda.txt`, `metadata.json` e `previa.jpg`.

## Comandos

```bash
npm run reel:fundo                                  # 1 Reel, tema conforme o título
npm run reel:fundo -- --quantidade=5                # lote de 1, 5, 10 ou 20
npm run reel:fundo -- --modelo=B --tema=carros      # A = texto estático, B = blocos em sequência
npm run reel:fundo -- --busca="casa moderna"        # busca livre (PT ou EN)
npm run reel:fundo -- --provedor=pixabay --duracao=12
npm run reel:fundo -- --arquivo=meu-video.mp4       # modo demonstração, sem chave
```

Temas: `carros`, `motos`, `estradas`, `cidades`, `imoveis`, `paisagens` (termos em [src/broll/queries.js](../src/broll/queries.js)).

## Instalação extra

- **FFmpeg com drawtext** — no Mac, o `ffmpeg` padrão do Homebrew vem sem o filtro de texto. Instale `brew install ffmpeg-full`; o sistema encontra sozinho. Em outros casos, aponte `FFMPEG_PATH` no `.env`.

- **Tesseract (OCR)** — recomendado, é o que garante fundo sem texto.
  - macOS: `brew install tesseract`
  - Windows: instalador em https://github.com/UB-Mannheim/tesseract/wiki (marque "Add to PATH")
  - Linux: `sudo apt install tesseract-ocr`
  Sem Tesseract o sistema avisa, filtra só pelos metadados e você confere a `previa.jpg`.
- **Chaves gratuitas** no `.env`: `PEXELS_API_KEY` (https://www.pexels.com/api/) e/ou `PIXABAY_API_KEY` (https://pixabay.com/api/docs/).

## Personalizar

| O quê | Onde |
|---|---|
| Títulos, blocos de texto e tema de fundo de cada título | `PACKS` em [src/reels/content.js](../src/reels/content.js) |
| Frases da legenda, ressalvas, CTA, hashtags | mesmo arquivo |
| Valores em reais (só aprovados pela administradora) | [config/dados-comerciais.json](../config/dados-comerciais.json) |
| Fonte, tamanhos, cores, contorno, sombra, margens, escurecimento, zoom, intervalo do modelo B | `DEFAULT_STYLE` em [src/video/overlay.js](../src/video/overlay.js); fonte padrão via `FONT_FILE` no `.env` |
| Assinatura no vídeo | `REEL_SIGNATURE` no `.env` |
| Trilha | coloque arquivos com licença em `assets/music/` (um é sorteado por Reel) |

Se o texto não couber, a fonte diminui até o mínimo (`minSize`); se ainda assim não couber, os blocos são divididos em cenas. Nada fica fora da área segura nem sobreposto.

## Licenças

Pexels e Pixabay permitem uso comercial sem atribuição obrigatória; mesmo assim, autor e página de origem ficam no `metadata.json`. O sistema não baixa de Instagram, TikTok ou YouTube e não remove marcas-d'água: vídeo com texto ou marca é descartado.

## Roteiro fixo e entrega de hora em hora (Mac)

`config/roteiro-fixo.json` guarda o texto do vídeo e a legenda do post exatamente como a Ana definiu. Cada execução escolhe um vídeo novo de carros ou motos (alternando), sem repetir fundo.

```bash
npm run reel:fundo -- --roteiro=config/roteiro-fixo.json   # 1 vídeo agora
bash scripts/agendar-mac.sh                                 # 1 vídeo por hora, na pasta "Reels Instagram" do iCloud Drive
bash scripts/agendar-mac.sh remover                         # desliga o agendamento
```

No iPhone: app Arquivos → iCloud Drive → Reels Instagram → toque no vídeo → Compartilhar → Salvar Vídeo. Com o roteiro fixo só o vídeo vai para a pasta, porque a legenda é sempre a mesma (está em `config/roteiro-fixo.json`). O Mac precisa estar ligado (o macOS roda o atraso quando acorda).

## Acervo de fundos

```bash
npm run acervo -- --total=100     # baixa e confere até ter 100 fundos aprovados de carros de luxo e motos
```

Os fundos ficam em `assets/videos/` (no Mac, não no Drive), com o catálogo em `assets/videos/catalogo.json`. Cada Reel usa primeiro um fundo do acervo que ainda não foi usado, então nenhum se repete até o acervo acabar. Para carros e motos, o veículo precisa estar entre as 3 primeiras palavras-chave do clipe (para carros, uma marca ou termo de luxo/esportivo), e paisagens, vistas aéreas e drone são descartadas. Fundos reprovados na conferência visual vão para `config/fundos-bloqueados.json`: cada execução do acervo apaga esses e qualquer fundo fora das regras, e nunca os baixa de novo. `npm run acervo -- --so-limpar` faz só a limpeza.

Fontes: Pixabay (API, chave no .env), Mixkit (sem chave; só vídeos com a Mixkit Free License, os de licença restrita são ignorados) e Pexels (opcional). Use `--provedor=pixabay,mixkit` para escolher. A prioridade é a visão do motorista/piloto (volante, painel, guidão), como nos modelos da Ana, ou o carro/moto de luxo em close. No roteiro fixo o fundo é escurecido só 12% e o zoom é de 3%, para o veículo ficar em evidência.
