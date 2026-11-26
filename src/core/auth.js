// Controle de acesso: usuários com senha (scrypt) e papéis; token interno para o n8n.
import crypto from 'node:crypto';
import { one, query } from '../db/index.js';
import { config } from '../config.js';

export const ROLES = { viewer: 1, approver: 2, admin: 3 };

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const hash = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}
const safeEq = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export async function createUser({ email, name, role, password }) {
  if (!ROLES[role]) throw new Error(`Papel inválido: ${role}`);
  if (!password || password.length < 10) throw new Error('A senha precisa ter ao menos 10 caracteres');
  return one(`INSERT INTO users(email, name, role, password_hash) VALUES ($1,$2,$3,$4)
    ON CONFLICT (email) DO UPDATE SET name=EXCLUDED.name, role=EXCLUDED.role, password_hash=EXCLUDED.password_hash RETURNING id, email, role`,
  [email.toLowerCase(), name, role, hashPassword(password)]);
}

export async function authenticate(req) {
  const h = req.headers.authorization ?? '';
  if (h.startsWith('Bearer ') && config.internalApiToken && safeEq(h.slice(7), config.internalApiToken)) {
    return { email: 'n8n@interno', name: 'n8n', role: 'admin', internal: true };
  }
  if (h.startsWith('Basic ')) {
    const [email, ...rest] = Buffer.from(h.slice(6), 'base64').toString().split(':');
    const u = await one('SELECT * FROM users WHERE email=$1 AND active', [email.toLowerCase()]);
    if (u && verifyPassword(rest.join(':'), u.password_hash)) return { id: u.id, email: u.email, name: u.name, role: u.role };
  }
  return null;
}

export function requireRole(min) {
  return async (req, res, next) => {
    try {
      const user = req.user ?? await authenticate(req);
      if (!user) { res.set('WWW-Authenticate', 'Basic realm="Instagram Autopilot", charset="UTF-8"'); return res.status(401).json({ error: 'Autenticação necessária' }); }
      if (ROLES[user.role] < ROLES[min]) return res.status(403).json({ error: `Requer papel ${min}` });
      req.user = user; next();
    } catch (e) { next(e); }
  };
}

export async function countUsers() { return (await query('SELECT COUNT(*)::int AS n FROM users')).rows[0].n; }
