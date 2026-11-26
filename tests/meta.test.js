import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MetaClient } from '../src/integrations/meta.js';

const cfg = { graphHost: 'https://graph.facebook.com', graphVersion: 'v23.0', uploadHost: 'https://rupload.facebook.com', igUserId: '1784', accessToken: 'SEGREDO' };
const fakeFetch = (responses) => {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const r = responses.shift();
    return { ok: r.status < 400, status: r.status, text: async () => JSON.stringify(r.body), json: async () => r.body };
  };
  fn.calls = calls; return fn;
};

test('cria container de Reel com os parâmetros oficiais', async () => {
  const f = fakeFetch([{ status: 200, body: { id: 'C1' } }]);
  const m = new MetaClient({ fetchImpl: f, cfg });
  const r = await m.createReelContainer({ caption: 'Olá', videoUrl: 'https://x/v.mp4', coverUrl: 'https://x/c.jpg' });
  assert.equal(r.id, 'C1');
  const { url, init } = f.calls[0];
  assert.equal(new URL(url).pathname, '/v23.0/1784/media');
  const body = new URLSearchParams(init.body);
  assert.equal(body.get('media_type'), 'REELS');
  assert.equal(body.get('video_url'), 'https://x/v.mp4');
  assert.equal(body.get('cover_url'), 'https://x/c.jpg');
  assert.equal(body.get('share_to_feed'), 'true');
});

test('publica pelo media_publish com creation_id', async () => {
  const f = fakeFetch([{ status: 200, body: { id: 'M1' } }]);
  await new MetaClient({ fetchImpl: f, cfg }).publishContainer('C1');
  assert.equal(new URL(f.calls[0].url).pathname, '/v23.0/1784/media_publish');
  assert.equal(new URLSearchParams(f.calls[0].init.body).get('creation_id'), 'C1');
});

test('token inválido vira "integração indisponível" (bloqueia, não repete)', async () => {
  const f = fakeFetch([{ status: 400, body: { error: { code: 190, message: 'Error validating access token' } } }]);
  await assert.rejects(new MetaClient({ fetchImpl: f, cfg }).getAccount(), (e) => e.code === 'INTEGRATION_UNAVAILABLE');
});

test('erro transitório é marcado como repetível e não vaza o token', async () => {
  const f = fakeFetch([{ status: 500, body: { error: { code: 2, message: 'Service temporarily unavailable' } } }]);
  await assert.rejects(new MetaClient({ fetchImpl: f, cfg }).getMedia('M1'), (e) => e.retryable === true && !e.message.includes('SEGREDO'));
});

test('métricas de Reel incluem tempo médio assistido', async () => {
  const f = fakeFetch([{ status: 200, body: { data: [{ name: 'reach', values: [{ value: 120 }] }, { name: 'ig_reels_avg_watch_time', values: [{ value: 5400 }] }] } }]);
  const r = await new MetaClient({ fetchImpl: f, cfg }).getMediaInsights('M1', true);
  assert.equal(r.metrics.reach, 120);
  assert.equal(r.metrics.ig_reels_avg_watch_time, 5400);
  assert.match(new URL(f.calls[0].url).searchParams.get('metric'), /ig_reels_avg_watch_time/);
});

test('sem credenciais a integração fica indisponível', async () => {
  const m = new MetaClient({ fetchImpl: fakeFetch([]), cfg: { ...cfg, accessToken: undefined } });
  await assert.rejects(m.getAccount(), (e) => e.code === 'INTEGRATION_UNAVAILABLE');
});
