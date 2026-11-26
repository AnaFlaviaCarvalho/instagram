# Criar a sua própria voz

O sistema aceita três formas de narração. Escolha em `TTS_PROVIDER` no `.env`.

| Opção | Custo | Qualidade | Trabalho por Reel |
|---|---|---|---|
| `gravacao`: você grava cada narração | grátis | a mais autêntica | ~2 min |
| `elevenlabs`: voz sintética clonada da sua | US$ 5 a 22/mês | muito boa | nenhum |
| `none`: sem narração, só texto e legenda | grátis | — | nenhum |

## Opção 1 — Gravar (recomendado para começar)

1. No dashboard, abra o conteúdo e copie a narração do roteiro.
2. Grave no celular, em lugar silencioso, com o microfone a um palmo da boca.
3. Salve como `<id-do-conteúdo>.mp3` na pasta `RECORDINGS_DIR` (padrão `storage/gravacoes`).
4. O vídeo é montado no ritmo da sua gravação e as legendas são ajustadas à duração dela.

## Opção 2 — Clonar a sua voz no ElevenLabs

Só use a sua própria voz e com o seu consentimento registrado. O sistema se recusa a gerar narração sintética sem ele.

1. Crie a conta em elevenlabs.io (plano Starter para clonagem instantânea; Creator para clonagem profissional).
2. Grave de 1 a 3 minutos lendo o texto abaixo, em ambiente silencioso, no seu ritmo natural de vídeo.
3. Em **Voices → Add a new voice → Instant Voice Clone**, envie a gravação e confirme que a voz é sua.
4. Copie o **Voice ID** e a **API key**.
5. No `.env`:
   ```
   TTS_PROVIDER=elevenlabs
   ELEVENLABS_API_KEY=...
   ELEVENLABS_VOICE_ID=...
   VOICE_CONSENT_CONFIRMED=true
   VOICE_CONSENT_REF=Termo assinado por <seu nome> em <data>, arquivo docs/consentimento-voz.pdf
   ```
6. Gere um Reel de teste e ouça antes de aprovar.

### Texto para gravar a amostra

> Oi, tudo bem? Eu sou consultora de consórcios aqui em Petrópolis e hoje quero te explicar uma coisa que quase ninguém conta. O consórcio é uma forma de planejar a compra do seu imóvel, do seu carro ou de um serviço. Funciona assim: um grupo de pessoas se reúne com o mesmo objetivo, e todo mês cada uma paga a sua parcela. Todo mês também acontecem as contemplações, por sorteio ou por lance. Quem é contemplado recebe a carta de crédito e pode usar para comprar a casa, o apartamento ou o terreno. Não existe data certa para ser contemplado, e por isso o consórcio combina com quem planeja com calma. Ficou com alguma dúvida? Me chama no WhatsApp que eu te explico tudo, sem compromisso. Até o próximo vídeo!

### Modelo de termo de consentimento

> Eu, [nome completo], CPF [número], autorizo o uso da minha voz, gravada por mim, para criar uma voz sintética no serviço ElevenLabs, a ser usada exclusivamente na narração de conteúdos do meu perfil profissional no Instagram ([@perfil]). Posso revogar esta autorização a qualquer momento, e nesse caso a voz sintética será excluída. [Cidade], [data]. Assinatura.

Guarde o termo assinado e cite-o em `VOICE_CONSENT_REF`.
