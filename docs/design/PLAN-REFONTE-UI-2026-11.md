# Plan de refonte de l'interface Kalyx

Version du 30 novembre 2026. Aucun code n'a été modifié pour ce plan.

## 1. Comment ce plan a été fait

1. Le vrai code de l'app (commit `1920ca3`, branche `main`) a été lancé dans un navigateur au format d'un Pixel 7. Un wallet de test vide a été créé.
2. 60 captures ont été faites : 45 pages en thème sombre et 6 pages principales en thème clair, avec la liste de tous les éléments cliquables de chaque page (libellé, largeur, hauteur).
3. 10 experts indépendants ont reçu les mêmes captures, la même consigne et un accès en lecture au code. Aucun ne voyait l'avis des autres.

| # | Rôle | Modèle | Note |
|---|---|---|---|
| 1 | Directeur produit / UX | Opus | 6/10 |
| 2 | Expert sécurité des wallets | Opus | 7/10 |
| 3 | Ingénieur React Native senior | Opus | 6/10 |
| 4 | Directeur artistique | Sonnet | 7/10 |
| 5 | Expert accessibilité (WCAG 2.2) | Sonnet | 6,5/10 |
| 6 | Analyste concurrentiel | Sonnet | 7/10 |
| 7 | Utilisateur débutant | Haiku | 5/10 |
| 8 | Trader expérimenté | Haiku | 6/10 |
| 9 | Rédacteur UX français | Sonnet | 6,5/10 |
| 10 | Croissance et conversion | Sonnet | 6/10 |

**Moyenne : 6,3/10.**

Ce ne sont pas 10 entreprises d'IA différentes : ce sont 10 agents Claude, sur 3 modèles, avec 10 rôles distincts. Les experts 9 et 10 devaient tourner sur un 4e modèle (Fable), qui n'avait plus de crédits.

### Limites
- Les captures viennent du rendu web du code, pas d'un téléphone. Trois constats sont **propres à l'aperçu** et ne sont pas comptés comme bugs du téléphone :
  - le texte développeur de WalletConnect (`EXPO_PUBLIC_WALLETCONNECT_ID… expo start -c`) ne s'affiche que si la clé manque dans le build ;
  - le Scanner (« s'activera après la prochaine reconstruction ») s'affiche parce qu'il n'y a pas de caméra dans le navigateur ;
  - certaines icônes et dunes « effacées » viennent d'identifiants SVG en double, qui posent problème surtout sur le web.
  Ces textes restent à réécrire : un jour de build mal configuré, l'utilisateur les verrait.
- Le wallet de test était vide. Les écrans de devis, de signature et de simulation n'ont pas été jugés.
- Les experts 6, 9 et 10 n'ont pas relu toutes les captures (ils le disent eux-mêmes).

## 2. Les notes page par page

Moyenne des notes données par les experts qui ont noté la page.

| Page | Moyenne | Plus basse | Plus haute |
|---|---|---|---|
| Recevoir | **7,4** | 6 | 8 |
| Bienvenue | **7,2** | 6 | 9 |
| Sécurité (centre) | 6,7 | 6 | 8 |
| Déverrouillage | 6,6 | 5 | 8 |
| Liste blanche | 6,5 | 5 | 8 |
| Activité | 6,4 | 5 | 7 |
| FAQ | 6,2 | 5,5 | 7 |
| Comptes | 6,1 | 4 | 7 |
| Réseaux | 6,1 | 4 | 7 |
| Envoyer | 6,0 | 4 | 8 |
| Sauvegarde de la phrase | 6,0 | 4 | 7 |
| Choix du PIN | 5,9 | 4 | 7 |
| Portefeuilles | 5,9 | 5 | 7 |
| Code de contrainte | 5,9 | 4 | 8 |
| Accueil | 5,8 | 5 | 7 |
| Approbations | 5,8 | 4 | 7 |
| Explorer | 5,7 | 4 | 6 |
| Swap | **5,6** | 3 | 7 |
| Réglages (menu) | **5,4** | 4 | 6 |
| Gagner / Rendement | **5,3** | 3 | 6 |

Les pages les plus faibles sont celles où l'utilisateur fait quelque chose d'important : Swap, Gagner, Réglages, Accueil.

## 3. Ce que les 10 experts aiment

- **L'identité.** Les dunes qui suivent l'heure, le soleil à 16 rayons, la paire nuit / crème et General Sans. Sur Bienvenue et Déverrouillage, c'est le meilleur de l'app (experts 1, 4, 6, 10).
- **Le ton.** Le tutoiement direct et honnête : « Ces 12 mots sont ton wallet. Qui les a peut tout prendre » (1, 7, 9).
- **Les protections que personne d'autre n'a.** Liste blanche avec délai de 24 h, code de contrainte, « maintenir pour envoyer », blocage des adresses sosies, phrase révélée par appui long (2, 6, 8).
- **Recevoir.** Onglets par famille de réseau, adresse en clair, avertissement de réseau (6 experts le citent).
- **Le centre de sécurité « 3/6 ».** Une liste avec une action par ligne. Aucun concurrent ne fait ça (1, 6, 10).
- **Les états vides.** Presque tous ont un titre, une explication et un bouton (1, 3, 7, 9, 10).
- **La base technique.** Tokens de couleurs complets, retour haptique, animations sur le fil d'interface, squelettes de chargement plutôt que roues (3).
- **Le thème sombre.** Texte principal à 17,4:1 de contraste, texte secondaire à 7,3:1 (5).

## 4. Ce qu'ils n'aiment pas

| Problème | Experts qui le citent |
|---|---|
| Accueil d'un wallet vide sans hiérarchie : tiret « — » au lieu du solde, graphique vide, « Acheter » en bleu en tête alors que l'achat est indisponible | 8 sur 10 |
| Textes de développeur possibles (WalletConnect, Scanner) | 6 |
| Indicateur du PIN qui ressemble à un chargement | 6 |
| Swap : jeton « POOF » par défaut | 5 |
| Swap : jargon et frais opaques (« Slippage », « Réserve frais réseau ≈ 0,0003793 ETH », 0,3 % invisible) | 5 |
| Deux bandeaux d'alerte en haut de l'accueil | 4 |
| Réglages : une quarantaine de lignes et des doublons (Portefeuilles, Comptes, Réseaux, WalletConnect deux fois) | 4 |
| Bouton central qui fait doublon avec la rangée d'actions | 4 |
| Boutons désactivés gris-beige qui ressemblent à des boutons cassés | 4 |
| Plusieurs mots pour un même concept (portefeuille / wallet, Gagner / Rendement, Approbations / Autorisations…) | 3 et plus |
| Dunes qui passent derrière le texte et le rendent illisible | 3 |
| Cibles tactiles trop petites (« Max » 18 px de haut, « Code oublié ? » 17 px) | 3 |
| Approbations : n'affiche qu'un réseau et rassure à tort | 3 |

## 5. Les 12 chantiers transverses, par ordre de priorité

Chaque chantier touche plusieurs pages. Effort : **P** = petit (moins d'une journée), **M** = moyen (1 à 3 jours), **G** = gros.

1. **Ne plus jamais montrer de texte de développeur (P).** Réécrire les messages de secours de WalletConnect et du Scanner (`lib/i18n.ts`, 15 langues), et masquer l'entrée WalletConnect si la clé manque. Proposition : « WalletConnect n'est pas disponible dans cette version. » et « La caméra n'est pas disponible. Colle l'adresse ou le contenu du QR. »
2. **Ne plus rassurer à tort sur les autorisations (P pour les textes, G pour la couverture).** Retirer la coche verte et « Rien ne peut être prélevé sans ta signature » tant que l'écran ne vérifie que les ERC-20 du réseau actif. Ensuite, lister aussi `setApprovalForAll` (NFT) et Permit2, sur tous les réseaux.
3. **Accueil d'un wallet vide (M).** Afficher « 0,00 € » au lieu de « — », masquer le graphique et les filtres 1J à Tout tant qu'il n'y a pas d'historique, et mettre une carte « Premiers pas » en 3 étapes (Recevoir, premier swap, sécuriser). « Recevoir » devient l'action principale. « Acheter » n'est plus en bleu dominant tant que l'achat n'est pas fiable.
4. **Une seule carte de sécurité sur l'accueil (P).** Fusionner « phrase non vérifiée » et « Sauvegarde chiffrée » en une carte « Sécurise ton portefeuille · 3/6 » qui mène au centre de sécurité et disparaît à 6/6.
5. **Indicateur du PIN lisible (P).** Six ronds à remplir, ou un état d'attente de l'anneau avec « 6 chiffres », et la biométrie dans la case vide du pavé. Fichiers : `ui/KalyxRing.tsx`, `ui/PinPad.tsx`, `app/set-pin.tsx`, `app/unlock.tsx`, `app/change-pin.tsx`.
6. **Swap honnête et compréhensible (P à M).** USDC ou USDT par défaut, jamais un jeton inconnu (correctif déjà prêt en local, pas poussé). Avant le devis : frais réseau en euros, frais Kalyx de 0,3 %, montant minimum reçu. « Slippage » devient « Tolérance de prix », avec une phrase d'explication.
7. **Un glossaire unique (M).** Un mot par concept dans les 15 langues : portefeuille, phrase de récupération, autorisations de dépense, Gagner (bouton et titre identiques), Prêt et Ponts au lieu de Lending et Bridges, Réglages.
8. **Réglages en 6 sections, sans doublon (M).** Supprimer la rangée de raccourcis ou la liste, mais pas les deux. Sécurité en premier, Activité et Navigateur retirés (ils sont déjà en onglets), Alertes de prix sorties de Sécurité, Devise et Apparence menant à de vrais réglages.
9. **Dunes derrière le texte (P).** Le paysage s'arrête net avec un fondu, ou disparaît des sous-pages (`ui/kit/Screen.tsx`, `scene="none"` par défaut). L'accueil et l'onboarding le gardent.
10. **Boutons désactivés lisibles et expliqués (P).** Remplacer `opacity: 0.4` (`ui/kit/Button.tsx`) par un vrai style, et dire ce qui manque (« Entre un montant », « Révèle ta phrase d'abord »).
11. **Accessibilité de base (P à M).** Cibles de 44 px (`hitSlop` automatique dans `ui/kit/Pressable.tsx`), nom accessible sur les 9 interrupteurs, bouton Afficher/Masquer en plus de l'appui long sur la phrase, couleurs d'état du thème clair assombries pour passer 4,5:1.
12. **Un seul modèle d'en-tête et deux sélecteurs (M).** `ScreenHeader` partout (5 variantes aujourd'hui), `SegmentedControl` pour les choix exclusifs et `FilterChips` pour les filtres (5 composants aujourd'hui).

## 6. Plan page par page, bouton par bouton

### Bienvenue (7,2)
- **Carte des 3 bénéfices :** remplacer « Swap et dApps » et « Tokens et NFT », génériques, par le vrai bénéfice : « Kalyx t'explique ce que tu signes et te montre ce qui quitte ton portefeuille. » (10)
- **Case « J'ai lu et j'accepte… » :** case et liens sur une seule ligne. Les liens CGU et Confidentialité font 18 px de haut : passer à 44 px (5).
- **Bouton « Créer un portefeuille » :** garder.
- **Bouton « J'ai déjà une phrase » :** renommer « J'ai déjà un portefeuille » (convention MetaMask et Phantom) (6).
- **Lien « Restaurer depuis Google » :** garder, en lien secondaire.

### Sauvegarde de la phrase (6,0)
- **En-tête :** ajouter « Étape 1 sur 3 », gardé jusqu'au PIN (1, 10).
- **Avertissement :** un seul paragraphe en 3 puces. Ajouter en tête, en orange : « Kalyx et son support ne te demanderont JAMAIS ces mots. Si quelqu'un le fait, c'est une arnaque. » (2)
- **« C'est la SEULE façon de restaurer ton wallet » :** faux depuis la sauvegarde chiffrée. Réécrire (2).
- **Grille de 12 mots (maintenir pour révéler) :** garder l'appui long et ajouter un bouton « Afficher / Masquer » de 48 px, sinon un utilisateur de TalkBack reste bloqué (5).
- **Bouton « J'ai noté ma phrase » :** tant qu'il est désactivé, afficher « Révèle ta phrase pour continuer » (9).
- **Bouton « Plus tard » :** en lien discret, avec une confirmation du risque et un vrai rappel le lendemain (1, 10).

### Choix du PIN, Déverrouillage, Changer le PIN (5,9 / 6,6)
- **Anneau-soleil vide :** six ronds ou rayons comptés, avec « 6 chiffres » (chantier 5).
- **Pavé :** biométrie dans la case vide en bas à gauche.
- **« Code oublié ? » :** 81×17 px aujourd'hui, à passer à 44 px (5).
- **Annonces pour les lecteurs d'écran :** « 3 chiffres sur 6 », « Code incorrect » (5).
- **Verbe :** un seul verbe partout (« Entre » ou « Saisis ») (9).

### Accueil (5,8)
- **« Bonjour, Compte principal » :** « Bonjour » seul, ou le prénom du profil (9).
- **Solde « — » :** « 0,00 € » ou un squelette de chargement. En cas d'erreur, un message avec « Réessayer » (3, 6, 9).
- **Pastille réseau (Ethereum) :** préciser si le total est « Tous les réseaux » ou le réseau actif (8).
- **Filtres 1J à Tout et graphique :** masqués sans historique (1, 3, 4).
- **Rangée d'actions :** ordre Envoyer, Recevoir, Swap, Acheter, Gagner, avec des poids égaux. Acheter n'est plus en bleu dominant (6, 4). À 0 €, Recevoir est mis en avant (7).
- **Bandeau « phrase non vérifiée » et carte « Sauvegarde chiffrée » :** fusionnés en une seule carte de progression (chantier 4).
- **Onglets Tokens / NFT / Activité :** garder, avec des cibles de 44 px.
- **Pastille compacte du solde au défilement :** elle coupait le bandeau. Un fondu dégradé est déjà prêt en local, pas poussé.
- **Bouton central (Swap) :** voir les arbitrages, section 7.

### Recevoir (7,4)
- **Onglets Ethereum / Bitcoin / Solana / TON :** garder.
- **Sous-titre « Ethereum & EVM · Base, Arbitrum… » :** coupé à l'écran. Passer sur deux lignes (4, 9).
- **Adresse :** découpée en blocs de 4, début et fin en gras, 14 px minimum. Après la copie, un rappel « Vérifie la fin après collage » (2, 5).
- **Avertissement orange :** « Envoie ici uniquement des actifs du réseau Ethereum ou compatibles (Base, Arbitrum…). Un actif d'un autre réseau serait perdu. » (9)
- **Nouveau bloc « Pas encore de crypto ? » :** « Envoyer depuis un exchange » avec le bon réseau, une phrase prête à copier pour un ami, et « Préviens-moi à l'arrivée » (7, 10).
- **Boutons Copier et Partager :** garder.
- **Logo au centre du QR :** effacé en thème clair (4). À vérifier sur téléphone, probablement lié aux identifiants SVG.

### Envoyer (6,0)
- **État vide :** l'icône est invisible en thème clair (probable effet du rendu web, à vérifier sur téléphone). Masquer la recherche quand il n'y a rien à chercher (10).
- **Ordre du parcours :** proposer d'abord le destinataire (Coller, Scanner, Contacts), comme MetaMask et Phantom (6).
- **Rappel avant le premier envoi :** « Il te faut un peu d'ETH pour payer les frais », avec un lien vers Recevoir (7).
- **Niveau de danger critique :** 10 secondes d'attente avant de pouvoir cocher « je confirme malgré le danger », avec « Si quelqu'un te guide en ce moment, arrête. » (2)
- **« Maintenir pour envoyer » :** garder, il a déjà une action de secours pour les lecteurs d'écran (5, 6).

### Swap (5,6)
- **Jeton reçu par défaut :** USDC ou USDT (correctif prêt en local). Si aucun n'existe sur le réseau, aucune présélection (2).
- **« Slippage 0,5 % » :** « Tolérance de prix 0,5 % », avec une explication (9).
- **« Réserve frais réseau ≈ 0,0003793 ETH » :** « On garde ≈ 0,0004 ETH (≈ X €) pour les frais » (8, 9).
- **Avant le devis :** frais réseau en €, frais Kalyx de 0,3 %, route, impact sur le prix, montant minimum reçu (8).
- **« Max » :** 115×18 px, à passer à 44 px de haut (5).
- **Bouton « Obtenir un devis » :** « Voir le prix ». Désactivé : « Entre un montant » (9).
- **Wallet vide :** « Dépose d'abord des fonds », avec un lien vers Recevoir (10).
- **Clavier numérique :** le même que celui du PIN (4).

### Gagner / Rendement (5,3)
- **Titre :** le bouton dit « Gagner » et l'écran dit « Rendement ». Choisir un mot (1, 8, 9).
- **Carte du total :** illisible sur les dunes (correctif prêt en local).
- **« Protocoles vérifiés » :** « sélectionnés », car Kalyx ne les contrôle pas (2).
- **Avant le premier « Déposer » :** un écran sur les risques (7).
- **Chaque opportunité :** durée de blocage, frais et lien vers le contrat (8).
- **Onglets estompés :** les rendre lisibles (8).

### Explorer (5,7)
- **Onglets « Lending », « Bridges » :** « Prêt », « Ponts », sans troncature, avec un fondu en fin de défilement (4, 9).
- **« dApps vérifiées » :** « sélectionnées » (2).
- **Nouvelle section :** sites récents et favoris (6).
- **Barre d'adresse :** cachée par le bouton central (1).

### Activité (6,4)
- **État vide :** masquer recherche et filtres (10).
- **Ajouts :** filtre par réseau, lien vers l'explorateur de blocs sur chaque transaction, bouton d'export avec un libellé (8).

### Réglages / menu (5,4)
Nouvelle organisation en 6 sections (1, 6, 8, 9) :
1. **Profil et parrainage :** Ton profil, Inviter des amis (remonté).
2. **Sécurité :** une seule entrée vers le centre de sécurité, qui regroupe PIN, phrase, clé privée, sauvegarde, biométrie, verrouillage, liste blanche, contrainte et autorisations.
3. **Portefeuilles et comptes :** Mes portefeuilles (avec Créer et Importer à l'intérieur), Comptes, Réseaux.
4. **Connexions :** WalletConnect (libellé entier, plus de « WalletConn… »), Sites connectés.
5. **Préférences :** Langue, Devise, Apparence (vrais réglages), Notifications, Alertes de prix, mode Simple / Avancé.
6. **Aide et à propos :** FAQ, Tickets, Suggérer, Soutiens Kalyx, Mentions.
- **Rangée de raccourcis ronds :** supprimée (doublon).
- **« Mode débutant / Mode expert » :** il ne change aujourd'hui que deux lignes. Soit il masque vraiment le jargon, soit il change de nom (voir les arbitrages).
- **« Soutenez-nous » :** « Soutiens Kalyx » (tutoiement) (9).
- **« Réinitialiser le wallet » :** garder en bas, en rouge, avec une confirmation par saisie.

### Centre de sécurité (6,7)
- **Score 3/6 :** expliquer le « /6 », et ajouter la liste blanche et le code de contrainte au score (6).
- **« Contrats autorisés · Ethereum » :** sélecteur de réseau ou « Tous les réseaux », sans coche verte rassurante (chantier 2).
- **Boutons « Vérifier », « Créer la sauvegarde », « Activer » :** 34 px de haut, à passer à 44 px (5).
- **Nom du bouton et de l'écran :** « Vérifier » ouvre « Afficher la phrase ». Aligner les deux (1).

### Autorisations de dépense, ex-Approbations (5,8)
- **Nom :** « Autorisations de dépense » partout (9).
- **Liste :** tous les réseaux avec un badge de chaîne, tri par risque (illimitées en rouge d'abord), « Tout révoquer » par réseau (6, 8).
- **Couverture :** ajouter `setApprovalForAll` et Permit2 (2).
- **Pastille dégradée rose-violet de l'en-tête :** teinte de la palette (4).

### Afficher la phrase, Afficher la clé privée
- **Avant de révéler :** 3 cases (« Personne ne m'a demandé ces mots », « Je ne partage pas mon écran »…) et un maintien de 2 secondes (2).
- **Avertissement anti-arnaque en tête** (2).

### Liste blanche (6,5)
- **Introduction :** la conséquence principale en premier, « Une adresse ajoutée n'est utilisable qu'après 24 h » (7, 9).
- **Ajout en lot :** coller plusieurs adresses (8).
- **Compte à rebours de 24 h par adresse** (8).
- **Bouton « Ajouter une adresse » désactivé :** dire ce qui manque (9).

### Code de contrainte (5,9)
- **Introduction :** une idée par phrase, la biométrie désactivée annoncée en premier (9).
- **Bouton « Activer » désactivé :** dire ce qui manque.

### Portefeuilles (5,9)
- **Bouton « Supprimer » (34×34 px, collé à « Renommer ») :** séparer les deux, 44 px, et demander de taper le nom pour supprimer (2, 8).
- **« Nom (optionnel) » :** « Renommer le portefeuille » (5).

### Comptes (6,1)
- **Une phrase pour distinguer compte et portefeuille** (9).
- **« Retrouver mes comptes » :** garder, c'est apprécié (8).

### Réseaux (6,1)
- **« Chain 1 » :** déplacé dans un détail avancé (9).
- **Bouton « + » (réseau personnalisé) :** avertissement avant l'ajout d'un RPC (2).
- **Icône étincelles par réseau :** regroupée en une action par ligne, soit 130 arrêts de moins pour un lecteur d'écran (5).

### Acheter
- **« Achat indisponible » :** proposer « Recevoir depuis un exchange » et « Copier mon adresse » au lieu d'un cul-de-sac (10).

### WalletConnect, Scanner
- Voir le chantier 1.

### FAQ (6,2)
- **Nouvelle catégorie « Premiers pas » :** déposer, premier swap, frais (10).

## 7. Les arbitrages à faire (ta décision)

Les experts ne sont pas d'accord sur ces points. Ma recommandation vient en premier.

1. **Le bouton central de la barre d'onglets.**
   - Recommandation : le garder, avec un libellé, et en faire l'action « Envoyer / Recevoir », la plus fréquente. Le bouton Swap reste dans la rangée d'actions.
   - Autres options : le retirer, ou en faire un vrai onglet Swap comme chez Phantom.
2. **La couleur d'accent.**
   - Recommandation : le pêche pour les actions, l'or réservé au logo et aux moments de réussite (expert 4).
3. **Le mode débutant / expert.**
   - Recommandation : le transformer en « Simple / Avancé ». Simple masque vraiment le jargon (NFT, réseaux personnalisés, clé privée, Prêt et Ponts, tolérance de prix).
   - Autre option : le déplacer en bas des préférences.
4. **Les dunes sur les sous-pages.**
   - Recommandation : les retirer des sous-pages et les garder sur l'accueil, la bienvenue et le déverrouillage. Le filigrane à 3-5 % proposé par l'expert 4 peut venir plus tard.

## 8. Ordre d'exécution proposé

**Lot 1 : confiance et correctifs (environ 3 jours, petits efforts)**
Chantiers 1, 2 (textes), 4, 5 et 10, les 3 correctifs déjà prêts en local (pastille du solde, USDC par défaut, carte Rendement), l'avertissement anti-arnaque sur la phrase, le bouton Supprimer de Portefeuilles et les cibles tactiles les plus petites.

**Lot 2 : premier usage (environ 1 semaine)**
Chantiers 3 et 6, les blocs « Pas encore de crypto ? » sur Recevoir et Acheter, l'étape et le rappel de sauvegarde, et les couleurs du thème clair.

**Lot 3 : structure (2 à 3 semaines)**
Chantiers 7, 8, 9, 11 et 12, la couverture complète des autorisations, le mode Simple / Avancé et les notifications de transaction.

Chaque lot : vérification du code (types et tests), captures avant/après, puis ton feu vert avant tout push. Pas de modification de l'OTA ni des dépendances.

## 9. Fichiers

Tout est dans `/tmp/claude-0/-home-user-Nova-mise-a-jour/222476a7-8984-5bbb-acfb-067191e02277/scratchpad/audit/` :
- `avis-01-produit-ux.md` à `avis-10-growth.md` : les 10 avis complets (environ 43 000 mots, avec les réécritures de textes « avant → après » et les fichiers concernés) ;
- `dark-*.png`, `light-*.png` : les 60 captures ;
- `inventory-dark.json`, `inventory-light.json` : tous les boutons avec leur taille ;
- `BRIEF.md` : la consigne donnée aux experts.
