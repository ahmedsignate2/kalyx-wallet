#!/usr/bin/env node
/**
 * Publie une mise à jour OTA avec EXACTEMENT les variables du build installé.
 *
 * `eas update` n'applique pas le bloc `env` des profils de eas.json : sans ce script, le bundle partait sans
 * l'adresse du relais (EXPO_PUBLIC_KALYX_RELAY_URL) ni le stade bêta, et l'app mise à jour perdait le relais.
 * Ici, les variables du profil sont injectées, puis le bundle exporté est vérifié avant d'être annoncé publié.
 *
 *   node scripts/ota.mjs production "message"   → canal production (com.kalyx.wallet, 1.0.0)
 *   node scripts/ota.mjs test "message"         → canal test (com.kalyx.wallet.test, 0.1.0)
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const [target, message] = process.argv.slice(2);
const TARGETS = {
  production: { profile: 'production-apk', channel: 'production', environment: 'production', extra: { EAS_BUILD_PROFILE: 'production-apk' } },
  test: { profile: 'test', channel: 'test', environment: 'production', extra: { APP_VARIANT: 'test', EAS_BUILD_PROFILE: 'test' } },
};
const t = TARGETS[target];
if (!t || !message) {
  console.error('Usage : node scripts/ota.mjs <production|test> "message"');
  process.exit(1);
}

const builds = JSON.parse(readFileSync('eas.json', 'utf8')).build;
/** Variables `env` du profil, héritage `extends` compris (le profil enfant l'emporte). */
function profileEnv(name, seen = new Set()) {
  const p = builds[name];
  if (!p || seen.has(name)) return {};
  seen.add(name);
  return { ...(p.extends ? profileEnv(p.extends, seen) : {}), ...(p.env ?? {}) };
}
const env = { ...profileEnv(t.profile), ...t.extra };
const REQUIRED = ['EXPO_PUBLIC_KALYX_RELAY_URL', 'EXPO_PUBLIC_FEE_RECIPIENT_EVM', 'EXPO_PUBLIC_FEE_RECIPIENT_SOLANA'];
const missing = REQUIRED.filter((k) => !env[k]);
if (missing.length) {
  console.error(`Profil ${t.profile} : variables manquantes dans eas.json : ${missing.join(', ')}`);
  process.exit(1);
}

const args = ['eas-cli', 'update', '--channel', t.channel, '--platform', 'android', '--environment', t.environment, '--message', message, '--non-interactive'];
const run = spawnSync('npx', args, { stdio: 'inherit', env: { ...process.env, ...env } });
if (run.status !== 0) process.exit(run.status ?? 1);

// Vérifie le bundle réellement exporté (dist/) : l'adresse du relais doit y être inscrite.
const files = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(hbc|js)$/.test(f)) files.push(p);
  }
};
walk('dist');
const relay = env.EXPO_PUBLIC_KALYX_RELAY_URL;
const ok = files.some((f) => readFileSync(f).includes(Buffer.from(relay)));
if (!ok) {
  console.error(`ATTENTION : le bundle publié ne contient pas ${relay}. Republier une mise à jour corrigée tout de suite.`);
  process.exit(2);
}
console.log(`Bundle vérifié : relais ${relay} présent.`);
