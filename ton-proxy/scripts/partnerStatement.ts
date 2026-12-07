// Relevé de l'accord partenaire, à partir de lignes lues dans D1 (voir src/partnerDeal.ts).
//   node --experimental-strip-types scripts/partnerStatement.ts données.json
// données.json : { "deal": { partner, startMs, endMs, shareBps?, minCommissionCents?, capCents?, maxSwapUsd? }, "links": [...], "swaps": [...], "partnerDevices": [...] }
import { readFileSync } from 'node:fs';
import { DEFAULT_DEAL, dollars, statement } from '../src/partnerDeal.ts';

const path = process.argv[2];
if (!path) {
  console.error('usage : partnerStatement.ts données.json');
  process.exit(2);
}
const d = JSON.parse(readFileSync(path, 'utf8'));
const s = statement({ ...DEFAULT_DEAL, ...d.deal }, d.links ?? [], d.swaps ?? [], d.partnerDevices ?? []);
const day = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
console.log(`Filleuls retenus : ${s.eligibleReferees.length}`);
for (const r of s.refusedReferees) console.log(`  refusé  ${r.address} : ${r.reason}`);
console.log(`Échanges retenus : ${s.counted.length}`);
for (const c of s.counted) console.log(`  ${day(c.at)}  ${c.tx}  ${c.usd} $ à ${c.appliedBps / 100} %  commission ${dollars(c.commissionCents)}  part ${dollars(c.shareCents)}`);
console.log(`Échanges écartés : ${s.excluded.length}`);
for (const e of s.excluded) console.log(`  ${e.tx} : ${e.reason}`);
console.log(`Commission des échanges retenus : ${dollars(s.commissionCents)}`);
console.log(`À verser au partenaire : ${dollars(s.payoutCents)}${s.capReached ? ' (plafond atteint)' : ''}`);
for (const w of s.warnings) console.log(`ATTENTION : ${w}`);
