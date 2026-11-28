// Banco local de vídeos de fundo (JSON em storage/videos/catalogo.json).
// Guarda ID do provedor, URL original, autor, licença, data do download,
// resolução, duração, palavras-chave, hash do arquivo e o resultado da checagem de texto.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export class VideoLibrary {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'catalogo.json');
    fs.mkdirSync(dir, { recursive: true });
    this.items = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : [];
  }

  save() { fs.writeFileSync(this.file, JSON.stringify(this.items, null, 2)); }
  key(c) { return `${c.provider}:${c.providerId}`; }
  get(c) { return this.items.find((i) => this.key(i) === this.key(c)); }
  rejectedKeys() { return new Set(this.items.filter((i) => i.status === 'rejeitado').map((i) => this.key(i))); }

  upsert(entry) {
    const i = this.items.findIndex((x) => this.key(x) === this.key(entry));
    if (i >= 0) this.items[i] = { ...this.items[i], ...entry }; else this.items.push(entry);
    this.save();
    return this.get(entry);
  }

  // Vídeos aprovados, do menos usado para o mais usado (evita repetir fundos).
  approved({ keywords = [] } = {}) {
    const ok = this.items.filter((i) => i.status === 'aprovado' && fs.existsSync(path.join(this.dir, i.file)));
    const match = (i) => keywords.some((k) => `${i.query} ${i.keywords}`.toLowerCase().includes(k.toLowerCase()));
    return ok.sort((a, b) => (match(b) - match(a)) || ((a.usos ?? 0) - (b.usos ?? 0)));
  }

  markUsed(entry, reelId) {
    return this.upsert({ ...entry, usos: (entry.usos ?? 0) + 1, ultimoUso: new Date().toISOString(), reels: [...(entry.reels ?? []), reelId] });
  }

  pathOf(entry) { return path.join(this.dir, entry.file); }
}

export async function downloadFile(url, dest, { fetchImpl = fetch } = {}) {
  const res = await fetchImpl(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`Download falhou (${res.status}): ${url}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.part`;
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  fs.renameSync(tmp, dest);
  return dest;
}

export function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
