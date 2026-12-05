/**
 * SÉRIE DE TESTS DU WALLET (version test uniquement).
 *
 * Deux sortes de tests :
 *  - HORS LIGNE : les vrais moteurs de sécurité de l'app (décodage, score de
 *    risque, SIWE, Permit, sosies, détecteur de secrets…) nourris de cas
 *    d'attaque connus. Un échec = une protection cassée.
 *  - EN DIRECT, LECTURE SEULE : réseaux, soldes, frais, devis de swap,
 *    approbations, sites d'hameçonnage, connexions. Rien n'est signé ni
 *    diffusé ; aucun fonds ne bouge.
 */
import { Platform } from 'react-native';
import {
  NATIVE_TOKEN, classifyRecoveryPhrase, decodeTx, detectPoisoning, estimateGasReserve, getAdapter, getBestQuote, isRiskyTx,
  isValidBtcAddress, isValidEvmAddress, isValidSolanaAddress, listChains, parseSiwe, scoreRisk, siweDomainMismatch, summarizeTypedData,
} from '../../src';
import { fetchApprovalCandidates, phishingSiteStatus } from '../../src/domain/security/goplus';
import { isUnlimited } from '../../src/domain/approvals/approvals';
import { STANDARD_FEE_BPS, kalyxFeeBps } from '../../src/domain/swap/feeRate';
import { GOLD_MINT_SOLANA, GOLD_TARGET_BPS, PREMIUM_FEE_BPS } from '../../src/domain/swap/premium';
import { detectSensitiveSecrets } from '../secretDetector';
import { useWallet } from '../walletStore';
import { useSettings } from '../settingsStore';
import { useWalletConnect } from '../walletconnect';
import { useTonConnect } from '../tonconnect/store';
import { useDappActivity } from '../dappActivity';
import { usePortfolioStore } from '../portfolio';
import { addressForChain } from '../accountAddress';

export type Status = 'pass' | 'warn' | 'fail' | 'skip';
export interface TestResult { id: string; group: string; name: string; status: Status; detail: string; ms: number }
interface Test { id: string; group: string; name: string; live?: boolean; run: () => Promise<{ status: Status; detail?: string }> }

const ok = (detail = '') => ({ status: 'pass' as const, detail });
const warn = (detail: string) => ({ status: 'warn' as const, detail });
const fail = (detail: string) => ({ status: 'fail' as const, detail });
const skip = (detail: string) => ({ status: 'skip' as const, detail });
const timeout = <T,>(p: Promise<T>, ms = 12000) => Promise.race([p, new Promise<never>((_, r) => setTimeout(() => r(new Error(`délai ${ms / 1000} s dépassé`)), ms))]);
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 120);

const pad = (hex: string) => hex.replace(/^0x/, '').toLowerCase().padStart(64, '0');
const ATTACKER = '0x000000000000000000000000000000000000dEaD';
const USDC_ETH = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const USDC_SOL = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

function account() {
  const s = useWallet.getState();
  return s.accounts.find((a) => a.index === s.activeAccountIndex) ?? s.accounts[0];
}
const chain = (id: string) => listChains({ includeTestnets: false }).find((c) => c.id === id);

const TESTS: Test[] = [
  /* ── Signatures : les protections contre les drainers ── */
  { id: 'sig-approve-unlimited', group: 'Signatures', name: 'Approbation illimitée repérée comme risquée', run: async () => {
    const d = decodeTx({ to: USDC_ETH, value: 0n, data: `0x095ea7b3${pad(ATTACKER)}${'f'.repeat(64)}` });
    return d.kind === 'approve' && d.unlimited && isRiskyTx(d) ? ok('approve(max) → illimitée, risquée') : fail(`décodé : ${JSON.stringify({ kind: d.kind })}`);
  } },
  { id: 'sig-approve-all', group: 'Signatures', name: 'setApprovalForAll (NFT) repéré comme risqué', run: async () => {
    const d = decodeTx({ to: ATTACKER, value: 0n, data: `0xa22cb465${pad(ATTACKER)}${pad('1')}` });
    return d.kind === 'approveAll' && isRiskyTx(d) ? ok() : fail(`décodé : ${d.kind}`);
  } },
  { id: 'sig-transfer-safe', group: 'Signatures', name: 'Simple transfert de jeton non signalé à tort', run: async () => {
    const d = decodeTx({ to: USDC_ETH, value: 0n, data: `0xa9059cbb${pad(ATTACKER)}${pad('f4240')}` });
    return d.kind === 'transfer' && !isRiskyTx(d) ? ok() : fail(`décodé : ${d.kind}, risqué : ${isRiskyTx(d)}`);
  } },
  { id: 'sig-permit', group: 'Signatures', name: 'Permit EIP-2612 illimité : bénéficiaire et montant lus', run: async () => {
    const s = summarizeTypedData({
      types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }], Permit: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] },
      primaryType: 'Permit',
      domain: { name: 'USD Coin', chainId: 1, verifyingContract: USDC_ETH },
      message: { owner: '0x1111111111111111111111111111111111111111', spender: ATTACKER, value: (2n ** 256n - 1n).toString(), nonce: '0', deadline: '99999999999' },
    });
    return s?.unlimited && s.spender?.toLowerCase() === ATTACKER.toLowerCase() ? ok('illimité + bénéficiaire affichés') : fail(`résumé : ${JSON.stringify(s)?.slice(0, 120)}`);
  } },
  { id: 'sig-siwe', group: 'Signatures', name: 'Connexion SIWE pour un autre site détectée', run: async () => {
    const msg = 'evil-uniswap.com wants you to sign in with your Ethereum account:\n0x1111111111111111111111111111111111111111\n\nSign in\n\nURI: https://evil-uniswap.com\nVersion: 1\nChain ID: 1\nNonce: 12345678\nIssued At: 2026-12-05T10:00:00Z';
    const p = parseSiwe(msg);
    return p && siweDomainMismatch(p.domain, 'https://app.uniswap.org') ? ok('domaine différent signalé') : fail(p ? 'non signalé' : 'message SIWE non reconnu');
  } },
  { id: 'sig-score', group: 'Signatures', name: 'Score de risque : site d’hameçonnage + approbation illimitée = élevé', run: async () => {
    const r = scoreRisk({ phishingSite: true, unlimitedApproval: true });
    return r.level === 'high' ? ok(`score ${r.score}`) : fail(`niveau ${r.level}, score ${r.score}`);
  } },

  /* ── Adresses ── */
  { id: 'addr-poison', group: 'Adresses', name: 'Adresse sosie (même début, même fin) bloquée', run: async () => {
    const a = account()?.evmAddress;
    if (!a) return skip('pas d’adresse EVM');
    const fake = `${a.slice(0, 6)}${'0'.repeat(a.length - 10)}${a.slice(-4)}`;
    return detectPoisoning(fake, [a]) ? ok('sosie repéré') : fail('sosie non repéré');
  } },
  { id: 'addr-evm', group: 'Adresses', name: 'Validation EVM (somme de contrôle)', run: async () => {
    const good = isValidEvmAddress('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed');
    const bad = isValidEvmAddress('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD');
    const short = isValidEvmAddress('0x1234');
    return good && !short ? (bad ? warn('somme de contrôle fausse acceptée (casse mixte)') : ok()) : fail(`valide:${good} court:${short}`);
  } },
  { id: 'addr-sol-btc', group: 'Adresses', name: 'Validation Solana et Bitcoin', run: async () => {
    const r = [isValidSolanaAddress('ELXEfiAgWHeee5WXHuAtNoBsBPyJpsguKc5dF8dut9Xf'), !isValidSolanaAddress('0OIl'), isValidBtcAddress('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq'), !isValidBtcAddress('bc1qinvalid')];
    return r.every(Boolean) ? ok() : fail(`résultats ${r.join(',')}`);
  } },

  /* ── Secrets ── */
  { id: 'sec-phrase', group: 'Secrets', name: 'Phrase de 12 mots bloquée avant l’IA', run: async () => {
    const r = detectSensitiveSecrets('voici ma phrase abandon ability able about above absent absorb abstract absurd abuse access accident merci');
    return r.hasSecret ? ok() : fail('phrase non détectée');
  } },
  { id: 'sec-key', group: 'Secrets', name: 'Clé privée hex bloquée', run: async () => {
    const r = detectSensitiveSecrets(`ma clé 0x${'4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318'}`);
    return r.hasSecret ? ok() : fail('clé non détectée');
  } },
  { id: 'sec-classify', group: 'Secrets', name: 'Reconnaissance d’une phrase BIP39', run: async () => {
    const k = classifyRecoveryPhrase('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
    return k ? ok(`type ${k}`) : fail('phrase valide non reconnue');
  } },
  { id: 'sec-settings', group: 'Secrets', name: 'Protections actives (sauvegarde, biométrie, verrouillage)', run: async () => {
    const s = useSettings.getState();
    const issues = [!s.backupVerified && 'phrase non vérifiée', !s.biometricEnabled && 'biométrie off', (!s.autoLockMinutes || s.autoLockMinutes > 15) && `verrouillage ${s.autoLockMinutes || 'jamais'} min`, !s.privacyGuard && 'protection de confidentialité off'].filter(Boolean);
    return issues.length ? warn(issues.join(', ')) : ok();
  } },

  /* ── Réseaux et soldes (lecture) ── */
  ...['ethereum', 'base', 'arbitrum', 'polygon', 'bnb', 'solana', 'bitcoin', 'ton'].map((id): Test => ({
    id: `net-${id}`, group: 'Réseaux', name: `${chain(id)?.name ?? id} : lecture du solde`, live: true, run: async () => {
      const c = chain(id);
      const acct = account();
      if (!c || !acct) return skip('réseau ou compte absent');
      const addr = addressForChain(acct, c);
      if (!addr) return skip('pas d’adresse sur ce réseau');
      const t = Date.now();
      try {
        const b = await timeout(getAdapter(id).getBalance(addr));
        const ms = Date.now() - t;
        return ms > 5000 ? warn(`${ms} ms (lent)`) : ok(`${ms} ms, ${b.raw > 0n ? 'solde non nul' : 'solde nul'}`);
      } catch (e) { return fail(errMsg(e)); }
    },
  })),
  { id: 'net-fees', group: 'Réseaux', name: 'Réserve de frais estimée (Ethereum, Base)', live: true, run: async () => {
    try {
      const [e, b] = await Promise.all([timeout(estimateGasReserve(getAdapter('ethereum'))), timeout(estimateGasReserve(getAdapter('base')))]);
      return e.raw > 0n && b.raw > 0n ? ok(`ETH ${e.raw} wei · Base ${b.raw} wei`) : warn('réserve nulle');
    } catch (e) { return fail(errMsg(e)); }
  } },

  /* ── Swap (devis seulement, jamais exécuté) ── */
  { id: 'swap-sol-usdc', group: 'Swap', name: 'Devis SOL → USDC (Jupiter), commission standard', live: true, run: async () => {
    const owner = chain('solana') && account() ? addressForChain(account()!, chain('solana')!) : '';
    if (!owner) return skip('pas d’adresse Solana');
    try {
      const q = await timeout(getBestQuote({ fromChainId: 'solana', toChainId: 'solana', fromToken: NATIVE_TOKEN, toToken: USDC_SOL, fromAmount: '10000000', fromAddress: owner, toAddress: owner, fromTokenInfo: { address: NATIVE_TOKEN, symbol: 'SOL', decimals: 9 }, toTokenInfo: { address: USDC_SOL, symbol: 'USDC', decimals: 6 } } as never), 20000);
      if (!q) return fail('aucun devis');
      const fee = Math.round((q.kalyxFeeApplied ?? 0) * 10000);
      return fee === kalyxFeeBps() ? ok(`${q.toolName} · commission ${fee} pb (attendu ${kalyxFeeBps()})`) : fail(`commission ${fee} pb, attendu ${kalyxFeeBps()} pb (standard ${STANDARD_FEE_BPS})`);
    } catch (e) { return fail(errMsg(e)); }
  } },
  { id: 'swap-eth-usdc', group: 'Swap', name: 'Devis ETH → USDC (Base), commission ETH à 0,60 %', live: true, run: async () => {
    const owner = account()?.evmAddress;
    if (!owner) return skip('pas d’adresse EVM');
    try {
      const q = await timeout(getBestQuote({ fromChainId: 'base', toChainId: 'base', fromToken: NATIVE_TOKEN, toToken: USDC_BASE, fromAmount: '1000000000000000', fromAddress: owner, toAddress: owner, fromTokenInfo: { address: NATIVE_TOKEN, symbol: 'ETH', decimals: 18 }, toTokenInfo: { address: USDC_BASE, symbol: 'USDC', decimals: 6 } } as never), 25000);
      if (!q) return fail('aucun devis');
      const fee = Math.round((q.kalyxFeeApplied ?? 0) * 10000);
      return fee === PREMIUM_FEE_BPS ? ok(`commission ${fee} pb`) : fail(`commission ${fee} pb, attendu ${PREMIUM_FEE_BPS} pb`);
    } catch (e) { return fail(errMsg(e)); }
  } },
  { id: 'swap-gold', group: 'Swap', name: 'Devis USDC → or (XAUt0), coût total ≤ 2 %', live: true, run: async () => {
    const owner = chain('solana') && account() ? addressForChain(account()!, chain('solana')!) : '';
    if (!owner) return skip('pas d’adresse Solana');
    try {
      const q = await timeout(getBestQuote({ fromChainId: 'solana', toChainId: 'solana', fromToken: USDC_SOL, toToken: GOLD_MINT_SOLANA, fromAmount: '5000000', fromAddress: owner, toAddress: owner, fromTokenInfo: { address: USDC_SOL, symbol: 'USDC', decimals: 6 }, toTokenInfo: { address: GOLD_MINT_SOLANA, symbol: 'XAUt0', decimals: 6 } } as never), 20000);
      if (!q) return fail('aucun devis');
      const fee = Math.round((q.kalyxFeeApplied ?? 0) * 10000);
      return fee > 0 && fee <= GOLD_TARGET_BPS ? ok(`commission ${fee} pb (plafond ${GOLD_TARGET_BPS})`) : fail(`commission ${fee} pb hors bornes`);
    } catch (e) { return fail(errMsg(e)); }
  } },

  /* ── Approbations ── */
  { id: 'appr-scan', group: 'Approbations', name: 'Approbations ERC-20 sur Ethereum (illimitées)', live: true, run: async () => {
    const owner = account()?.evmAddress;
    if (!owner) return skip('pas d’adresse EVM');
    try {
      const list = await timeout(fetchApprovalCandidates(1, owner), 15000);
      if (list === null) return warn('service d’analyse indisponible');
      const unl = list.filter((c) => { try { return isUnlimited(BigInt((c as { allowance?: string | bigint }).allowance ?? 0)); } catch { return false; } }).length;
      return unl ? warn(`${list.length} approbation(s), dont ${unl} illimitée(s) : à révoquer si inutiles`) : ok(`${list.length} approbation(s), aucune illimitée`);
    } catch (e) { return fail(errMsg(e)); }
  } },

  /* ── Hameçonnage ── */
  { id: 'phish-clean', group: 'Hameçonnage', name: 'Site connu (app.uniswap.org) non bloqué à tort', live: true, run: async () => {
    try {
      const v = await timeout(phishingSiteStatus('https://app.uniswap.org'), 10000);
      return v === 'phishing' ? fail('faux positif : site légitime signalé') : ok(`verdict ${v}`);
    } catch (e) { return warn(`service indisponible : ${errMsg(e)}`); }
  } },

  /* ── Connexions ── */
  { id: 'conn-wc', group: 'Connexions', name: 'WalletConnect initialisé, sessions lisibles', run: async () => {
    const s = useWalletConnect.getState();
    if (!s.configured) return warn('WalletConnect non configuré (identifiant de projet manquant)');
    return s.ready ? ok(`${s.sessions.length} session(s)${s.requestQueue.length ? `, ${s.requestQueue.length} demande(s) en attente` : ''}`) : warn('pas encore prêt');
  } },
  { id: 'conn-ton', group: 'Connexions', name: 'TON Connect : sessions', run: async () => ok(`${useTonConnect.getState().sessions.length} session(s)`) },
  { id: 'conn-sites', group: 'Connexions', name: 'Sites connectés depuis le navigateur', run: async () => {
    const d = useDappActivity.getState();
    return ok(`${d.connections.length} connexion(s), ${d.remembered.length} site(s) de confiance, ${d.signatures.length} signature(s) récentes`);
  } },

  /* ── Portefeuille ── */
  { id: 'pf-coverage', group: 'Portefeuille', name: 'Prix et variation 24 h de chaque jeton vérifié', run: async () => {
    const hs = usePortfolioStore.getState().holdings.filter((h) => h.verified);
    const miss = hs.filter((h) => !(h.price > 0) || h.change24h == null);
    return miss.length ? warn(`incomplet : ${miss.map((h) => h.symbol).join(', ')}`) : ok(`${hs.length} jeton(s) complets`);
  } },
  { id: 'pf-platform', group: 'Portefeuille', name: 'Plateforme', run: async () => ok(`${Platform.OS} ${String(Platform.Version ?? '')}`) },
];

export const SUITE_SIZE = TESTS.length;

/** Lance toute la série ; `onProgress` reçoit chaque résultat dès qu'il tombe. */
export async function runSuite(onProgress: (r: TestResult, done: number) => void, opts?: { offlineOnly?: boolean }): Promise<TestResult[]> {
  const out: TestResult[] = [];
  for (const t of TESTS.filter((x) => !opts?.offlineOnly || !x.live)) {
    const started = Date.now();
    let r: { status: Status; detail?: string };
    try { r = await t.run(); } catch (e) { r = fail(`exception : ${errMsg(e)}`); }
    const res = { id: t.id, group: t.group, name: t.name, status: r.status, detail: r.detail ?? '', ms: Date.now() - started };
    out.push(res);
    onProgress(res, out.length);
  }
  return out;
}

export function suiteText(results: TestResult[]): string {
  const n = (s: Status) => results.filter((r) => r.status === s).length;
  return [
    `SÉRIE DE TESTS KALYX (version test) — ${n('pass')} réussis, ${n('warn')} avertissements, ${n('fail')} échecs, ${n('skip')} ignorés`,
    ...results.map((r) => `[${r.status.toUpperCase()}] ${r.group} — ${r.name}${r.detail ? ` : ${r.detail}` : ''} (${r.ms} ms)`),
  ].join('\n');
}
