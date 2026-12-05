/**
 * AUDIT IA — écran de DÉVELOPPEMENT (version test uniquement, voir
 * lib/devAudit/gate.ts). Le code mesure (lib/devAudit/checks.ts), l'IA
 * classe et explique. Textes en français seulement : outil interne, retiré
 * avant la sortie.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { Redirect } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Screen, ScreenHeader, Card, Text, Button, Switch } from '../ui/kit';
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

const QA_SYSTEM = `Tu es l'ingénieur qualité de Kalyx Wallet (wallet crypto non-custodial, React Native). On te donne un rapport d'audit MESURÉ par l'app (version de test). Ta tâche :
1. Classe les problèmes par gravité (Critique, Important, Mineur), en commençant par la sécurité et la confidentialité.
2. Pour chacun : la cause la plus probable et la correction à faire dans le code, en une ou deux phrases.
3. Signale les fuites possibles : une adresse du wallet envoyée à un service qui n'en a pas besoin (prix, images, analyse).
4. N'invente rien : si le rapport ne permet pas de conclure, dis-le. Pas de remplissage.
Réponds en français, en Markdown (titres courts, listes).`;

const TONE: Record<Severity, string> = { high: '#E5484D', medium: '#F2A93B', low: '#8B8D98', ok: '#3CC6A8' };
const LABEL: Record<Severity, string> = { high: 'Critique', medium: 'Important', low: 'Mineur', ok: 'OK' };

export default function DevAudit() {
  const { colors } = useTheme();
  const aiOn = useAiStore((s) => s.isEnabled);
  const [rpc, setRpc] = useState(true);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<AuditReport | null>(null);
  const [ai, setAi] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  if (!devAuditEnabled()) return <Redirect href="/developer" />;

  const run = async () => {
    setRunning(true);
    setAi(null);
    try { setReport(await runAudit({ rpc })); } finally { setRunning(false); }
  };

  const analyse = async () => {
    if (!report) return;
    // Dernier filet : rien qui ressemble à un secret ne part vers l'IA.
    const safe = detectSensitiveSecrets(report.text).hasSecret ? sanitizeSecrets(report.text) : report.text;
    setAsking(true);
    const r = await askAi(safe, QA_SYSTEM);
    setAsking(false);
    setAi('text' in r ? r.text : `Échec : ${r.error}`);
  };

  const copy = () => {
    if (!report) return;
    void Clipboard.setStringAsync(`${report.text}${ai ? `\n\n--- Analyse IA ---\n${ai}` : ''}`);
    toast.success('Rapport copié');
  };

  const counts = report ? (['high', 'medium', 'low'] as Severity[]).map((s) => [s, report.findings.filter((f) => f.severity === s).length] as const) : [];

  return (
    <Screen>
      <ScreenHeader title="Audit IA" fallback="/developer" />
      <Card style={{ gap: 10 }}>
        <Text variant="caption" tone="secondary">Version test uniquement. Le code vérifie les réseaux, les prix, la sécurité, le journal, les requêtes réseau (adresses envoyées à des tiers) et les transactions bloquées. Jamais de phrase secrète, de clé ni de PIN.</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text variant="body" style={{ flex: 1 }}>Tester tous les serveurs RPC</Text>
          <Switch value={rpc} onValueChange={setRpc} />
        </View>
        <Button label={running ? 'Audit en cours…' : 'Lancer l’audit'} loading={running} onPress={() => void run()} />
        <Button label="Vider le journal réseau" variant="ghost" onPress={() => { clearNetEntries(); toast.info('Journal réseau vidé'); }} />
      </Card>

      {report ? (
        <>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {counts.map(([s, n]) => (
              <View key={s} style={{ flex: 1, padding: 12, borderRadius: 14, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, gap: 2 }}>
                <Text style={{ fontSize: 22, fontFamily: fontFamily.bold, color: TONE[s] }}>{n}</Text>
                <Text variant="micro" tone="secondary">{LABEL[s]}</Text>
              </View>
            ))}
          </View>

          <Card style={{ gap: 12 }}>
            {report.findings.map((f, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: TONE[f.severity] }} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="micro" tone="tertiary">{`${f.area} · ${LABEL[f.severity]}`}</Text>
                  <Text variant="body">{f.title}</Text>
                  {f.detail ? <Text variant="caption" tone="secondary">{f.detail}</Text> : null}
                </View>
              </View>
            ))}
          </Card>

          <Button label={aiOn ? (asking ? 'L’IA analyse…' : 'Analyser avec l’IA') : 'Active le copilote IA pour l’analyse'} loading={asking} disabled={!aiOn} onPress={() => void analyse()} />
          {ai ? (
            <Card style={{ gap: 8 }}>
              <Text variant="caption" tone="secondary">Analyse de l’IA</Text>
              <RichText text={ai} color={colors.text} codeBg={colors.surface2} />
            </Card>
          ) : null}
          <Button label="Copier le rapport" variant="secondary" onPress={copy} />
        </>
      ) : null}
    </Screen>
  );
}
