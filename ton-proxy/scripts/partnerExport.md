# Export D1 pour le relevé de l'accord partenaire

Base `kalyx-referral` (`698065e6-48f9-4039-9b33-307d0b81ede7`). Quatre requêtes, une par tableau du fichier `export.json` lu par `partnerChain.ts` :

```sql
-- deal : l'accord enrôlé (startMs = enrolled_at, endMs = enrolled_at + 30 jours)
SELECT partner, device, enrolled_at, share_bps, cap_cents FROM partner_deals WHERE status = 'used';

-- links : tous les liens de parrainage
SELECT address, referrer, device, created_at FROM ref_links;

-- wallets : adresses Solana liées aux adresses EVM (preuve par les deux clés)
SELECT sol, ref FROM ref_wallets;

-- partnerDevices : appareils du partenaire (ref_devices) + celui de l'enrôlement
SELECT device FROM ref_devices WHERE address = '<adresse du partenaire>';

-- swaps : échanges enregistrés par le relais (facultatif, donne le taux appliqué)
SELECT tx, applied_bps FROM ref_swaps;
```

Lancer : `node --experimental-strip-types scripts/partnerChain.ts export.json sortie.json`

Le relevé ne compte que ce qui est ARRIVÉ sur le portefeuille de commission (USDC / USDT), dans la transaction du filleul. Tout le reste
(commission en SOL / ETH, réseau non pris en charge, échange absent de la chaîne) est listé « à contrôler à la main » et jamais compté.
