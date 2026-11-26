// Legendas sincronizadas em ASS (estilo da marca), queimadas no vídeo pelo libass.
// Se houver tempos por palavra (ElevenLabs), a sincronia é exata; senão, os tempos
// são distribuídos pela duração de cada cena, proporcionalmente ao número de palavras.

const toAssTime = (s) => {
  const cs = Math.max(0, Math.round(s * 100));
  const h = Math.floor(cs / 360000); const m = Math.floor((cs % 360000) / 6000);
  const sec = Math.floor((cs % 6000) / 100); const c = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
};
// ASS usa &HBBGGRR
export const assColor = (hex) => { const h = hex.replace('#', ''); return `&H00${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase(); };
const escapeAss = (t) => t.replace(/\\/g, '').replace(/[{}]/g, '').replace(/\n/g, ' ');

// Estima tempos de palavras a partir de segmentos {text, start, end}.
export function estimateWords(segments) {
  const words = [];
  for (const seg of segments) {
    const ws = seg.text.split(/\s+/).filter(Boolean);
    if (!ws.length) continue;
    const weight = ws.map((w) => Math.max(2, w.length));
    const total = weight.reduce((a, b) => a + b, 0);
    let t = seg.start;
    ws.forEach((w, i) => {
      const d = ((seg.end - seg.start) * weight[i]) / total;
      words.push({ text: w, start: t, end: t + d });
      t += d;
    });
  }
  return words;
}

// Agrupa palavras em blocos curtos (máx. 4 palavras ou pausa de pontuação).
export function chunkWords(words, maxWords = 4) {
  const chunks = []; let cur = [];
  for (const w of words) {
    cur.push(w);
    const punct = /[.,!?;:]$/.test(w.text);
    // não termina bloco em palavra curta de ligação ("o", "de", "com"), exceto com pontuação
    const weakEnd = !punct && w.text.replace(/[^\p{L}]/gu, '').length <= 3;
    if (punct || (cur.length >= maxWords && !weakEnd) || cur.length >= maxWords + 2) { chunks.push(cur); cur = []; }
  }
  if (cur.length) chunks.push(cur);
  return chunks.map((c) => ({ text: c.map((w) => w.text).join(' '), start: c[0].start, end: c[c.length - 1].end }));
}

// Legenda em caixa preta semitransparente (legível sobre qualquer fundo); palavras de destaque em vermelho claro.
export function buildAss(words, { width = 1080, height = 1920, font = 'Montserrat ExtraBold', emphasis = [], accent = '#FF4D61', marginV = 560 } = {}) {
  const emph = new Set(emphasis.map((e) => e.toLowerCase()));
  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Legenda,${font},64,&H00FFFFFF,&H00FFFFFF,&H26111111,&H26111111,-1,0,0,0,100,100,0,0,3,16,0,2,90,90,${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const lines = chunkWords(words).map((c) => {
    const text = c.text.split(' ').map((w) => (emph.has(w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')) ? `{\\c${assColor(accent)}}${escapeAss(w)}{\\c&H00FFFFFF&}` : escapeAss(w))).join(' ');
    return `Dialogue: 0,${toAssTime(c.start)},${toAssTime(c.end + 0.05)},Legenda,,0,0,0,,{\\fad(80,40)}${text}`;
  });
  return header + lines.join('\n') + '\n';
}
