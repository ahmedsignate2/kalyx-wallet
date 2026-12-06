/**
 * AUDIT IA — écran de DÉVELOPPEMENT (version test uniquement, voir
 * lib/devAudit/gate.ts). Trois volets :
 *  - Tests : série de tests du wallet (signatures, adresses, secrets, réseaux,
 *    swap, approbations, hameçonnage, connexions) — rien n'est signé ni envoyé ;
 *  - Écrans : l'app ouvre chaque écran, note les erreurs et le capture ; l'IA
 *    (modèle qui lit les images) relève les défauts visuels ;
 *  - Audit : état mesuré (réseaux, prix, sécurité, journal, fuites d'adresses).
 * Textes en français seulement : outil interne, retiré avant la sortie.
 */
import { useState } from 'react';
import { Image, View } from 'react-native';
import { Redirect } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Screen, ScreenHeader, Card, Text, Button, Switch } from '../ui/kit';
import { Pills } from '../ui/nova';
import { RichText } from '../ui/RichText';
import { useTheme } from '../ui/theme';
import { fontFamily } from '../ui/tokens';
import { toast } from '../lib/toast';
import { useAiStore } from '../lib/aiStore';
import { askAi } from '../lib/aiAsk';
import { detectSensitiveSecrets, sanitizeSecrets } from '../lib/secretDetector';
import { devAuditEnabled } from '../lib/devAudit/gate';
import { runAudit, type AuditReport, type Severity } from '../lib/devAudit/checks';
import { clearNetEntries } from '../lib/devAudit/netWatch';
import { runSuite, suiteText, SUITE_SIZE, type Status, type TestResult } from '../lib/devAudit/suite';
import { runScreenSweep, SWEEP_ROUTES, VISUAL_PROMPT, type ScreenResult } from '../lib/devAudit/screens';
import { captureAvailable } from '../lib/devAudit/capture';
import { askVision } from '../lib/devAudit/vision';

const QA_SYSTEM = `Tu es l'ingénieur qualité de Kalyx Wallet (wallet crypto non-custodial, React Native). On te donne des résultats MESURÉS par l'app (version de test). Ta tâche :
1. Classe les problèmes par gravité (Critique, Important, Mineur), en commençant par la sécurité et la confidentialité.
2. Pour chacun : la cause la plus probable et la correction à faire dans le code, en une ou deux phrases.
3. Signale les fuites possibles : une adresse du wallet envoyée à un service qui n'en a pas besoin (prix, images, analyse).
4. N'invente rien : si les résultats ne permettent pas de conclure, dis-le. Pas de remplissage.
Réponds en français, en Markdown (titres courts, listes).`;

const TONE: Record<Severity, string> = { high: '#E5484D', medium: '#F2A93B', low: '#8B8D98', ok: '#3CC6A8' };
const LABEL: Record<Severity, string> = { high: 'Critique', medium: 'Important', low: 'Mineur', ok: 'OK' };
const ST_TONE: Record<Status, string> = { fail: '#E5484D', warn: '#F2A93B', pass: '#3CC6A8', skip: '#8B8D98' };
const ST_LABEL: Record<Status, string> = { fail: 'Échec', warn: 'Alerte', pass: 'Réussi', skip: 'Ignoré' };

type Tab = 'audit' | 'tests' | 'screens';
const safeForAi = (t: string) => (detectSensitiveSecrets(t).hasSecret ? sanitizeSecrets(t) : t);

export default function DevAudit() {
  const { colors } = useTheme();
  const aiOn = useAiStore((s) => s.isEnabled);
  const [tab, setTab] = useState<Tab>('tests');
  const [rpc, setRpc] = useState(true);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<AuditReport | null>(null);
  const [testing, setTesting] = useState(false);
  const [results, setResults] = useState<TestResult[]>([]);
  const [sweeping, setSweeping] = useState(false);
  const [screens, setScreens] = useState<ScreenResult[]>([]);
  const [ai, setAi] = useState<Partial<Record<Tab, string>>>({});
  const [asking, setAsking] = useState(false);

  if (!devAuditEnabled()) return <Redirect href="/developer" />;

  const card = { padding: 12, borderRadius: 14, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border } as const;

  const runA = async () => { setRunning(true); try { setReport(await runAudit({ rpc })); } finally { setRunning(false); } };
  const runT = async () => { setTesting(true); setResults([]); try { await runSuite((r) => setResults((x) => [...x, r])); } finally { setTesting(false); } };
  const runS = async () => { setSweeping(true); setScreens([]); try { await runScreenSweep((r) => setScreens((x) => [...x, r])); } finally { setSweeping(false); } };

  const askText = async (which: Tab, text: string) => {
    setAsking(true);
    const r = await askAi(safeForAi(text), QA_SYSTEM);
    setAsking(false);
    setAi((a) => ({ ...a, [which]: 'text' in r ? r.text : `Échec : ${r.error}` }));
  };

  /** Captures par lots de 4 (taille des requêtes), puis un seul rapport. */
  const askScreens = async () => {
    const shots = screens.flatMap((s) => s.shots.map((b64, i) => ({ name: s.shots.length > 1 ? `${s.route} (${i + 1}/${s.shots.length}${s.full ? '' : ', coupée'})` : s.route, b64 })));
    if (!shots.length) return;
    setAsking(true);
    const parts: string[] = [];
    for (let i = 0; i < shots.length; i += 4) {
      setAi((a) => ({ ...a, screens: `Analyse des écrans ${i + 1} à ${Math.min(i + 4, shots.length)} sur ${shots.length}…\n\n${parts.join('\n\n')}` }));
      parts.push(await askVision(VISUAL_PROMPT, shots.slice(i, i + 4)));
    }
    const errs = screens.filter((s) => s.errors.length).map((s) => `- ${s.route} : ${s.errors.join(' | ')}`).join('\n');
    setAi((a) => ({ ...a, screens: `${errs ? `## Erreurs JavaScript pendant l'affichage\n${errs}\n\n` : ''}${parts.join('\n\n')}` }));
    setAsking(false);
  };

  const screensText = () => [`BALAYAGE DES ÉCRANS — ${screens.length}/${SWEEP_ROUTES.length}`, ...screens.map((s) => `${s.errors.length ? '[ERREUR]' : '[OK]'} ${s.route} (${s.ms} ms)${s.errors.length ? ` : ${s.errors.join(' | ')}` : ''}`)].join('\n');

  const copy = () => {
    const body = tab === 'audit' ? report?.text ?? '' : tab === 'tests' ? suiteText(results) : screensText();
    void Clipboard.setStringAsync(`${body}${ai[tab] ? `\n\n--- Analyse IA ---\n${ai[tab]}` : ''}`);
    toast.success('Rapport copié');
  };

  const aiBlock = (which: Tab, onAsk: () => void, disabled?: boolean) => (
    <>
      <Button label={aiOn ? (asking ? 'L’IA analyse…' : 'Analyser avec l’IA') : 'Active le copilote IA pour l’analyse'} loading={asking} disabled={!aiOn || asking || disabled} onPress={onAsk} />
      {ai[which] ? (
        <Card style={{ gap: 8 }}>
          <Text variant="caption" tone="secondary">Analyse de l’IA</Text>
          <RichText text={ai[which]!} color={colors.text} codeBg={colors.surface2} />
        </Card>
      ) : null}
      <Button label="Copier le rapport" variant="secondary" onPress={copy} />
    </>
  );

  const counts = (items: [string, number, string][]) => (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {items.map(([label, n, tone]) => (
        <View key={label} style={[card, { flex: 1, gap: 2 }]}>
          <Text style={{ fontSize: 22, fontFamily: fontFamily.bold, color: tone }}>{n}</Text>
          <Text variant="micro" tone="secondary">{label}</Text>
        </View>
      ))}
    </View>
  );

  const row = (key: string, color: string, top: string, title: string, detail?: string) => (
    <View key={key} style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: color }} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="micro" tone="tertiary">{top}</Text>
        <Text variant="body">{title}</Text>
        {detail ? <Text variant="caption" tone="secondary">{detail}</Text> : null}
      </View>
    </View>
  );

  return (
    <Screen>
      <ScreenHeader title="Audit IA" fallback="/developer" />
      <Text variant="caption" tone="secondary">Version test uniquement. Rien n'est signé ni envoyé, aucun fonds ne bouge. Jamais de phrase secrète, de clé ni de PIN.</Text>
      <Pills items={[{ key: 'tests' as Tab, label: 'Tests' }, { key: 'screens' as Tab, label: 'Écrans' }, { key: 'audit' as Tab, label: 'Audit' }]} value={tab} onChange={setTab} />

      {tab === 'tests' ? (
        <>
          <Card style={{ gap: 10 }}>
            <Text variant="body">{`${SUITE_SIZE} tests : signatures (drainers, Permit, SIWE), adresses (sosies, validation), secrets, réseaux et soldes, swap (devis et commissions), approbations, hameçonnage, connexions, portefeuille.`}</Text>
            <Button label={testing ? `Tests en cours… ${results.length}/${SUITE_SIZE}` : 'Lancer la série de tests'} loading={testing} onPress={() => void runT()} />
          </Card>
          {results.length ? (
            <>
              {counts((['fail', 'warn', 'pass', 'skip'] as Status[]).map((s) => [ST_LABEL[s], results.filter((r) => r.status === s).length, ST_TONE[s]]))}
              <Card style={{ gap: 12 }}>{results.map((r) => row(r.id, ST_TONE[r.status], `${r.group} · ${ST_LABEL[r.status]} · ${r.ms} ms`, r.name, r.detail))}</Card>
              {!testing ? aiBlock('tests', () => void askText('tests', suiteText(results))) : null}
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'screens' ? (
        <>
          <Card style={{ gap: 10 }}>
            <Text variant="body">{`${SWEEP_ROUTES.length} écrans ouverts automatiquement (environ ${Math.max(1, Math.round((SWEEP_ROUTES.length * 4) / 60))} min), chaque page capturée de haut en bas. Les écrans de secrets, de PIN, de création ou d’import et la caméra sont exclus.`}</Text>
            {!captureAvailable() ? <Text variant="caption" style={{ color: TONE.medium }}>Capture d’écran indisponible sur cet APK : installe le nouvel APK de test. Les erreurs sont quand même relevées.</Text> : null}
            <Button label={sweeping ? `Balayage… ${screens.length}/${SWEEP_ROUTES.length}` : 'Balayer tous les écrans'} loading={sweeping} onPress={() => void runS()} />
          </Card>
          {screens.length ? (
            <>
              {counts([['Erreurs', screens.filter((s) => s.errors.length).length, TONE.high], ['Capturés', screens.filter((s) => s.shots.length).length, TONE.ok], ['Écrans', screens.length, TONE.low]])}
              <Card style={{ gap: 10 }}>
                {screens.map((s) => (
                  <View key={s.route} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                    {s.shots[0] ? <Image source={{ uri: `data:image/jpeg;base64,${s.shots[0]}` }} style={{ width: 34, height: 70, borderRadius: 6, backgroundColor: colors.surface2 }} /> : <View style={{ width: 34, height: 70, borderRadius: 6, backgroundColor: colors.surface2 }} />}
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="body">{s.route}</Text>
                      <Text variant="caption" style={{ color: s.errors.length ? TONE.high : colors.textSecondary }}>{s.errors.length ? s.errors.join(' · ') : `OK · ${s.ms} ms${s.shots.length ? ` · ${s.shots.length} image${s.shots.length > 1 ? 's' : ''}${s.full ? '' : ' (partielle)'}` : ''}`}</Text>
                    </View>
                  </View>
                ))}
              </Card>
              {!sweeping ? aiBlock('screens', () => void askScreens(), !screens.some((s) => s.shots.length)) : null}
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'audit' ? (
        <>
          <Card style={{ gap: 10 }}>
            <Text variant="caption" tone="secondary">Réseaux, prix, sécurité, journal, requêtes réseau (adresses envoyées à des tiers), transactions bloquées.</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text variant="body" style={{ flex: 1 }}>Tester tous les serveurs RPC</Text>
              <Switch value={rpc} onValueChange={setRpc} />
            </View>
            <Button label={running ? 'Audit en cours…' : 'Lancer l’audit'} loading={running} onPress={() => void runA()} />
            <Button label="Vider le journal réseau" variant="ghost" onPress={() => { clearNetEntries(); toast.info('Journal réseau vidé'); }} />
          </Card>
          {report ? (
            <>
              {counts((['high', 'medium', 'low'] as Severity[]).map((s) => [LABEL[s], report.findings.filter((f) => f.severity === s).length, TONE[s]]))}
              <Card style={{ gap: 12 }}>{report.findings.map((f, i) => row(String(i), TONE[f.severity], `${f.area} · ${LABEL[f.severity]}`, f.title, f.detail))}</Card>
              {aiBlock('audit', () => void askText('audit', report.text))}
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
