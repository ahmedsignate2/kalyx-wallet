// node --experimental-strip-types --test src/partnerDeal.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commissionCents, DEFAULT_DEAL, dollars, statement, type Deal, type LinkRow, type SwapRow } from './partnerDeal.ts';

const P = '0x84e90b03e29c28b22c645ad6c0badc9574995eb3';
const A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const START = Date.parse('2026-12-10T00:00:00Z');
const END = Date.parse('2027-01-10T00:00:00Z');
const DEAL: Deal = { partner: P, startMs: START, endMs: END, ...DEFAULT_DEAL };
const day = (n: number) => START + n * 86_400_000;
const link = (address: string, device: string, at = day(1), referrer = P): LinkRow => ({ address, referrer, device, created_at: at });
const swap = (tx: string, address: string, usd: number, bps = 50, at = day(2)): SwapRow => ({ tx, address, usd, applied_bps: bps, created_at: at });
const dev = ['h-partner-device-0000000000000000'];

test('commission en centimes entiers, arrondie vers le bas', () => {
  assert.equal(commissionCents(1000, 50), 500);
  assert.equal(commissionCents(1999.99, 50), 999);
  assert.equal(commissionCents(0.01, 50), 0);
  assert.equal(commissionCents(100, 0), 0);
  assert.equal(dollars(1234), '12.34 $');
});

test('cas simple : 50 % de la commission, swap au-dessus de 5 $', () => {
  const s = statement(DEAL, [link(A, 'dev-a-000000000000000000')], [swap('t1', A, 2000)], dev);
  assert.equal(s.counted.length, 1);
  assert.equal(s.commissionCents, 1000);
  assert.equal(s.payoutCents, 500);
  assert.deepEqual(s.warnings, []);
});

test('minimum : un swap de 4,99 $ ne compte pas, 5,00 $ compte', () => {
  const s = statement(DEAL, [link(A, 'dev-a-000000000000000000')], [swap('t1', A, 4.99), swap('t2', A, 5)], dev);
  assert.equal(s.counted.map((c) => c.tx).join(), 't2');
  assert.match(s.excluded[0].reason, /minimum/);
});

test('plafond : jamais plus de 200 $, la dernière part est rognée', () => {
  const swaps = [swap('t1', A, 60_000, 50, day(2)), swap('t2', A, 60_000, 50, day(3)), swap('t3', A, 60_000, 50, day(4)), swap('t4', A, 60_000, 50, day(5))];
  const s = statement(DEAL, [link(A, 'dev-a-000000000000000000')], swaps, dev);
  // chaque échange : commission 300 $, part 150 $ ; plafond 200 $ => 150 + 50
  assert.equal(s.payoutCents, 20_000);
  assert.deepEqual(s.counted.map((c) => c.shareCents), [15_000, 5_000]);
  assert.equal(s.capReached, true);
  assert.deepEqual(s.excluded.map((e) => e.reason), ['plafond atteint', 'plafond atteint']);
});

test('le partenaire ne peut pas se parrainer : son adresse, ou son appareil', () => {
  const s = statement(DEAL, [link(P, 'dev-x-000000000000000000'), link(A, dev[0]), link(B, 'dev-b-000000000000000000')], [swap('t1', P, 5000), swap('t2', A, 5000), swap('t3', B, 5000)], dev);
  assert.deepEqual(s.eligibleReferees, [B]);
  assert.deepEqual(s.counted.map((c) => c.tx), ['t3']);
  assert.deepEqual(s.refusedReferees.map((r) => r.reason).sort(), ['le partenaire lui-même', 'même appareil que le partenaire']);
});

test('un appareil avec lequel le partenaire a saisi un code est le sien', () => {
  const s = statement(DEAL, [link(P, 'dev-mine-0000000000000000', day(0), '0xcccccccccccccccccccccccccccccccccccccccc'), link(A, 'dev-mine-0000000000000000')], [swap('t1', A, 5000)], []);
  assert.equal(s.counted.length, 0);
  assert.match(s.refusedReferees[0].reason, /même appareil/);
});

test('boucle : celui qui a parrainé le partenaire ne compte pas', () => {
  const s = statement(DEAL, [link(P, 'dev-x-000000000000000000', day(0), A), link(A, 'dev-a-000000000000000000')], [swap('t1', A, 5000)], dev);
  assert.equal(s.counted.length, 0);
  assert.match(s.refusedReferees.find((r) => r.address === A)!.reason, /parrainé le partenaire/);
});

test('période : filleul inscrit avant ou après, échange avant ou après', () => {
  const links = [link(A, 'dev-a-000000000000000000', START - 1), link(B, 'dev-b-000000000000000000', day(1))];
  const swaps = [swap('t1', A, 5000), swap('t2', B, 5000, 50, START - 1), swap('t3', B, 5000, 50, END), swap('t4', B, 5000, 50, START), swap('t5', B, 5000, 50, END - 1)];
  const s = statement(DEAL, links, swaps, dev);
  assert.deepEqual(s.counted.map((c) => c.tx), ['t4', 't5']);
  assert.equal(s.refusedReferees[0].reason, 'inscrit hors de la période');
});

test('deux filleuls sur le même appareil : un seul compte', () => {
  const s = statement(DEAL, [link(A, 'dev-same-00000000000000000'), link(B, 'dev-same-00000000000000000')], [], dev);
  assert.equal(s.eligibleReferees.length, 1);
  assert.equal(s.refusedReferees.length, 1);
});

test('transaction en double, montant suspect, taux invalide, gratuit', () => {
  const swaps = [swap('t1', A, 5000, 50, day(2)), swap('t1', A, 5000, 50, day(3)), swap('t2', A, 5_000_000), swap('t3', A, 5000, 5000), swap('t4', A, 5000, 0), swap('t5', A, -5), swap('t6', A, NaN)];
  const s = statement(DEAL, [link(A, 'dev-a-000000000000000000')], swaps, dev);
  assert.deepEqual(s.counted.map((c) => c.tx), ['t1']);
  const why = Object.fromEntries(s.excluded.map((e) => [e.tx, e.reason]));
  assert.match(why.t2, /suspect/);
  assert.equal(why.t3, 'taux invalide');
  assert.match(why.t4, /aucune commission/);
  assert.equal(why.t5, 'montant invalide');
  assert.equal(why.t6, 'montant invalide');
  assert.equal(s.excluded.filter((e) => e.reason === 'transaction en double').length, 1);
});

test('adresses comparées sans tenir compte de la casse', () => {
  const s = statement({ ...DEAL, partner: P.toUpperCase().replace('0X', '0x') }, [link(A.toUpperCase().replace('0X', '0x'), 'dev-a-000000000000000000')], [swap('t1', A, 5000)], dev);
  assert.equal(s.counted.length, 1);
});

test('sans appareil connu du partenaire : avertissement', () => {
  const s = statement(DEAL, [link(A, 'dev-a-000000000000000000')], [swap('t1', A, 5000)], []);
  assert.equal(s.warnings.length, 1);
});

test('accord invalide : aucun calcul, un avertissement', () => {
  assert.equal(statement({ ...DEAL, endMs: START }, [], [], dev).warnings[0], 'période invalide');
  assert.equal(statement({ ...DEAL, shareBps: 20_000 }, [], [], dev).warnings[0], 'part invalide');
  assert.equal(statement({ ...DEAL, capCents: 1.5 }, [], [], dev).warnings[0], 'plafond invalide');
});

test("l'ordre des lignes en entrée ne change pas le résultat", () => {
  const swaps = [swap('t3', A, 60_000, 50, day(4)), swap('t1', A, 60_000, 50, day(2)), swap('t2', A, 60_000, 50, day(3))];
  const a = statement(DEAL, [link(A, 'dev-a-000000000000000000')], swaps, dev);
  const b = statement(DEAL, [link(A, 'dev-a-000000000000000000')], [...swaps].reverse(), dev);
  assert.deepEqual(a, b);
  assert.deepEqual(a.counted.map((c) => c.tx), ['t1', 't2']);
});

test('filleul écarté pour un lien d\'argent avec le partenaire (vu sur la chaîne)', () => {
  const s = statement(DEAL, [link(A, 'dev-a-000000000000000000'), link(B, 'dev-b-000000000000000000')], [swap('t1', A, 5000), swap('t2', B, 5000)], dev, [{ address: A.toUpperCase().replace('0X', '0x'), reason: "a reçu de l'argent du partenaire" }]);
  assert.deepEqual(s.counted.map((c) => c.tx), ['t2']);
  assert.equal(s.refusedReferees[0].reason, "a reçu de l'argent du partenaire");
});

test('avec preuves : seule la commission lue sur la blockchain compte, jamais le montant déclaré', () => {
  const swaps = [swap('t1', A, 5_000_000, 50, day(2)), swap('t2', A, 3, 50, day(3)), swap('t3', A, 100, 50, day(4))];
  const s = statement(DEAL, [link(A, 'dev-a-000000000000000000')], swaps, dev, [], { t1: 1_000, t2: 600, t3: 1 });
  // t1 déclaré 5 000 000 $ mais prouvé 10,00 $ -> part 5,00 $ ; t2 déclaré 3 $ mais prouvé 6,00 $ -> part 3,00 $ ; t3 prouvé 1 centime à 0,50 % = swap d'environ 2 $, sous le minimum de 5 $
  assert.deepEqual(s.counted.map((c) => [c.tx, c.commissionCents, c.shareCents]), [['t1', 1_000, 500], ['t2', 600, 300]]);
  assert.equal(s.payoutCents, 800);
  assert.match(s.excluded[0].reason, /minimum/);
});

test('avec preuves : un échange sans preuve est écarté, même gros', () => {
  const s = statement(DEAL, [link(A, 'dev-a-000000000000000000')], [swap('t1', A, 90_000), swap('t2', A, 2000)], dev, [], { t2: 1_000 });
  assert.deepEqual(s.counted.map((c) => c.tx), ['t2']);
  assert.equal(s.excluded.find((e) => e.tx === 't1')!.reason, 'commission non prouvée sur la blockchain');
});

test('avec preuves : le plafond de 200 $ tient toujours', () => {
  const swaps = [swap('t1', A, 1, 50, day(2)), swap('t2', A, 1, 50, day(3)), swap('t3', A, 1, 50, day(4))];
  const s = statement(DEAL, [link(A, 'dev-a-000000000000000000')], swaps, dev, [], { t1: 30_000, t2: 30_000, t3: 30_000 });
  assert.equal(s.payoutCents, 20_000);
  assert.deepEqual(s.counted.map((c) => c.shareCents), [15_000, 5_000]);
});

test('avec preuves : preuve invalide (négative, décimale, texte) = pas de preuve', () => {
  const swaps = [swap('t1', A, 5000, 50, day(2)), swap('t2', A, 5000, 50, day(3)), swap('t3', A, 5000, 50, day(4))];
  const s = statement(DEAL, [link(A, 'dev-a-000000000000000000')], swaps, dev, [], { t1: -1000, t2: 1000.5, t3: '1000' as unknown as number });
  assert.equal(s.counted.length, 0);
  assert.equal(s.excluded.length, 3);
});

test('minimum sur le swap : en mode preuves, la valeur vient de la commission lue, pas du montant déclaré', () => {
  // déclaré 1 000 $ mais commission prouvée de 1 centime à 0,50 % : le swap vaut environ 2 $, il ne compte pas
  const s = statement(DEAL, [link(A, 'dev-a-000000000000000000')], [swap('t1', A, 1000), swap('t2', A, 1, 50, day(3))], dev, [], { t1: 1, t2: 2 });
  assert.deepEqual(s.counted.map((c) => c.tx), ['t2']); // 2 centimes à 0,50 % = 4 $ + tolérance d'arrondi d'1 centime -> borne haute 6 $ >= 5 $
  assert.match(s.excluded[0].reason, /minimum/);
});

test('minimum exact avec la valeur au millionième : 5 $ à 0,50 % = 25 000 millionièmes, pile', () => {
  const rows = [swap('t1', A, 1, 50, day(2)), swap('t2', A, 1, 50, day(3)), swap('t3', A, 1, 50, day(4))];
  // t1 : 24 999 (juste sous 5 $) ; t2 : 25 000 (pile 5 $) ; t3 : 25 001
  const s = statement(DEAL, [link(A, 'dev-a-000000000000000000')], rows, dev, [], { t1: 2, t2: 2, t3: 2 }, { t1: 24_990, t2: 25_000, t3: 25_001 });
  assert.deepEqual(s.counted.map((c) => c.tx), ['t2', 't3']);
  assert.match(s.excluded[0].reason, /minimum/);
});
