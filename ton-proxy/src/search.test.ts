import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNewsQuery, limitVerdict, normalizeQuery, parseSearchRequest, quotaSeconds, SEARCH_PER_DEVICE_PER_DAY, tavilyBody, trimTavily } from './search.ts';

test('même question, même clé de cache (ordre, accents, ponctuation, mots vides)', () => {
  assert.equal(normalizeQuery('Pourquoi le Bitcoin baisse ?'), normalizeQuery('bitcoin BAISSE, pourquoi'));
  assert.equal(normalizeQuery('Qu’est-ce que le halving ?'), normalizeQuery('halving'));
  assert.notEqual(normalizeQuery('prix solana'), normalizeQuery('prix ethereum'));
});

test('requête valide, bornée, langue par défaut', () => {
  assert.deepEqual(parseSearchRequest({ q: '  halving  bitcoin ', lang: 'fr' }), { q: 'halving bitcoin', lang: 'fr' });
  assert.equal(parseSearchRequest({ q: 'a' }), null);
  assert.equal(parseSearchRequest({ q: '???' }), null);
  assert.equal(parseSearchRequest({ q: 'x'.repeat(500) })?.q.length, 200);
  assert.equal(parseSearchRequest({ q: 'halving', lang: 'FRA' })?.lang, 'en');
});

test('actualité : sujet news sur la semaine ; sinon recherche générale', () => {
  assert.ok(isNewsQuery('pourquoi le BTC baisse'));
  assert.equal(tavilyBody({ q: 'pourquoi le BTC baisse', lang: 'fr' }).topic, 'news');
  assert.equal(tavilyBody({ q: 'définition du staking', lang: 'fr' }).topic, 'general');
});

test('limites : quota, appareil, puis global', () => {
  assert.equal(limitVerdict(0, 0, 30, true), 'quota');
  assert.equal(limitVerdict(SEARCH_PER_DEVICE_PER_DAY, 0, 30, false), 'device_limit');
  assert.equal(limitVerdict(1, 30, 30, false), 'daily_limit');
  assert.equal(limitVerdict(1, 1, 30, false), null);
});

test('codes Tavily de quota', () => {
  assert.equal(quotaSeconds(432, null), 6 * 3600);
  assert.equal(quotaSeconds(429, '120'), 120);
  assert.equal(quotaSeconds(200, null), 0);
});

test('réponse Tavily réduite au nécessaire', () => {
  const r = trimTavily({ answer: 'ok', results: [{ title: 'T', url: 'https://x.y', content: 'c'.repeat(900), published_date: '2026-12-01' }, { title: 'bad', url: 'javascript:1' }] });
  assert.equal(r?.results.length, 1);
  assert.equal(r?.results[0].content.length, 600);
  assert.equal(r?.answer, 'ok');
  assert.equal(trimTavily({}), null);
});

test('formulations différentes, même recherche', async () => {
  const { queryWords, similarity, closestCached } = await import('./search.ts');
  assert.deepEqual(queryWords('Pourquoi le BTC chute en décembre 2026 ?'), ['baisse', 'bitcoin']);
  assert.deepEqual(queryWords('bitcoin baisse aujourd’hui'), ['baisse', 'bitcoin']);
  assert.equal(similarity(queryWords('bitcoin baisse'), queryWords('bitcoin hausse')), 1 / 3);
  const rows = [{ words: 'baisse bitcoin quantum', news: 1, body: 'A' }, { words: 'baisse ethereum', news: 1, body: 'B' }];
  assert.equal(closestCached(queryWords('chute du bitcoin'), true, rows)?.body, 'A');
  assert.equal(closestCached(queryWords('ethereum hausse'), true, rows), null);
  assert.equal(closestCached(queryWords('bitcoin baisse quantique'), false, rows), null);
});
