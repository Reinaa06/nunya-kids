# NUNYA KIDS — Plan de travail pour la finale

2 décembre 2026, mis à jour le 8 décembre · NIKA Gnimdou Rène & AFOLA Koffi Pénuel

> **État au 8 décembre — finale le mercredi 9 décembre 2026 à partir de 9 h** (20 minutes de présentation
> + 10 minutes de questions, notation sur 100 points).
> Code : tout le lot v3 est livré, plus les ajouts de la section 9 (suivi par une sage-femme, localisation,
> 5 dimensions, don de voix en éwé et kabyè, puis villes, établissements et avis, vidéos grossesse, créneaux,
> demandes anonymes jusqu'à l'acceptation). 204 tests de l'API, 36 tests côté application, contrastes AA.
> Démo en ligne à jour, ajouts du 8 décembre au soir compris : https://nunya-kids.vercel.app (mot de passe demo1234).
> Hors code : document de viabilité fait (`docs/VIABILITE.md`), déroulé de 20 minutes et questions prêts
> (GUIDE_EQUIPE_ET_PITCH.md, Partie C). Restent les tâches humaines de la section 10.
>
> **État au 2 décembre (soir)** : le code de la v3 est livré. F-01 à F-16 et B-01 à B-12 sont faits et testés
> (72 tests API, 25 tests assistant, contrastes AA, test en mode avion automatisé, test d'intégration API réel).
> Restent : F-17 (audit Lighthouse sur un vrai téléphone), F-18 (repasser les contrastes après vos retouches),
> tout le travail hors code (H-01 à H-05) et la recette de la section 8.
> Détails d'implémentation : la file d'attente est stockée en localStorage ; l'anti-doublon côté serveur passe par
> l'en-tête X-Client-Id (table ProcessedAction) plutôt que par un champ client_id sur chaque modèle.

## 1. Objectif et règles

Notre but : livrer le 7 décembre au soir une v3 de NUNYA KIDS qui gagne des points sur les 5 critères de la grille, avec une démo qui **fonctionne entièrement sans internet**. Dépôt sur U-Events avant le 8 décembre 2026 à 00 h (heure de Lomé). Ce document reprend l'audit du 2 décembre, qui a porté sur 61 écrans, 10 comptes, la version mobile et la version ordinateur.

| Critère | Points | Ce qui nous fait gagner des points |
| --- | --- | --- |
| A. Impact social | 30 | Montrer la tranche 0–6 ans, toucher les parents qui ne lisent pas le français (éwé, kabyè, audio), afficher des indicateurs d'impact |
| B. Innovation | 20 | Assistant vocal en langues locales, simulation SMS/USSD, continuité de la grossesse jusqu'à la mairie |
| C. Faisabilité technique | 20 | Démo réellement hors connexion, file d'attente des actions synchronisées au retour du réseau, tests automatisés |
| D. Viabilité | 20 | Modèle de financement, plan de déploiement, gouvernance des données (`docs/VIABILITE.md`) |
| E. Présentation | 10 | 20 minutes de présentation (dont 10 minutes de démo) + 10 minutes de questions, autour d'une seule histoire (format annoncé pour la finale ; au départ, 5 minutes) |

**Règles non négociables, à respecter par chaque modification :**

- Données fictives uniquement, signalées comme telles.
- Aucun diagnostic, aucun traitement, aucun conseil médical personnalisé.
- Aucune date de vaccination inventée : seules les dates fixées par un professionnel apparaissent.
- Aucun partenariat ni aucune intégration présentés comme réels. On écrit « visé » ou « à valider ».
- Le suivi par la mairie n'est pas un acte officiel. La demande « Protection » n'est pas un signalement officiel.
- L'assistant NUNYA ne répond jamais à la place d'un professionnel.
- On ne supprime rien de l'existant quand on ajoute une fonctionnalité.
- Toute modification de l'API est reproduite dans `frontend/src/app/core/demo/demo-db.ts`, sinon la démo en ligne casse.

## 2. Organisation du binôme

Le travail se répartit en deux lots : **Frontend** (section 5) et **Backend** (section 6). Le fonctionnement sans internet (section 4) touche les deux, et chaque tâche y porte l'étiquette FRONT ou BACK.

| Lot | Périmètre | Responsable |
| --- | --- | --- |
| Frontend | Angular : écrans, design, contenus affichés, PWA, mode démo (`demo-db.ts`), assistant et langues | À désigner |
| Backend | Django/DRF : modèles, API, permissions, données fictives (`seed_demo`), tests, synchronisation | À désigner |
| Hors code | Document de viabilité, slides, script du pitch, enregistrements éwé et kabyè | Les deux |

**Règles de travail en commun :**

1. Une branche par tâche, nommée d'après son numéro (exemple : `F-03-offline-demo`, `B-05-sync-endpoint`), puis fusion dans `main` après relecture par l'autre.
2. **Le contrat d'API d'abord.** Quand le backend ajoute ou change un endpoint, il écrit le format JSON dans la description de la PR avant de coder. Le frontend le reproduit dans `demo-db.ts` le même jour.
3. Avant chaque fusion : `python manage.py test core`, `npm run test:assistant`, `npm run check:contrast` et `ng build --configuration demo` doivent tous passer.
4. Les tâches marquées **P0** passent avant tout le reste. On ne commence une tâche P2 que si toutes les P0 et P1 de son lot sont terminées.
5. Point de synchronisation de 15 minutes chaque soir : ce qui est fusionné, ce qui bloque, ce qui reste.

## 3. Planning du 3 au 7 décembre

Les tâches P0 sont terminées le 4 au soir, le gel du code tombe le 6 au soir, et le 7 est réservé à la recette et au dépôt.

| Jour | Frontend | Backend | Hors code (à deux) |
| --- | --- | --- | --- |
| Jeu. 3 déc. | F-01, F-02, F-03, F-04, F-05 | B-01, B-02, B-03 | H-01 : rédiger les ~20 phrases et trouver les locuteurs |
| Ven. 4 déc. | F-06, F-07, F-08 | B-04, B-05, B-06 | H-02 : premier jet du document de viabilité |
| Sam. 5 déc. | F-09, F-10, F-11, F-15 | B-07, B-08, B-09 | H-01 : réception des enregistrements ; H-03 : slides et script |
| Dim. 6 déc. | F-12, F-13, F-14, F-16 ; **gel du code à 20 h** | B-10, B-11, B-12 ; aide au test hors connexion | H-03 : deux répétitions chronométrées ; H-04 : vidéo de secours |
| Lun. 7 déc. | F-17, F-18, corrections de la recette | Corrections de la recette | Section 8, puis H-05 et **dépôt avant 20 h** |

Si on prend du retard, on abandonne dans cet ordre : F-13 (USSD), puis B-11 (export), puis F-16 (finitions). On ne sacrifie jamais une tâche P0 ni le test en mode avion.

## 4. Fonctionnement sans internet

Le problème : aujourd'hui, la démo en ligne ne fonctionne pas hors connexion. Le service worker est désactivé dans la configuration `demo` (`angular.json`, `"serviceWorker": false`, et la condition `!environment.demo` dans `app.config.ts`). Seul le bandeau « Hors connexion » existe. Cible pour le 7 décembre : **un parent ou un professionnel ouvre l'app en mode avion, consulte tout ce qu'il a déjà vu, agit, et ses actions partent d'elles-mêmes au retour du réseau.**

### Les trois couches

| Couche | Ce qu'elle garantit | Comment | Lot |
| --- | --- | --- | --- |
| 1. Application | L'app s'ouvre sans réseau, même après fermeture du navigateur | Service worker Angular (`ngsw`) activé aussi en démo, coquille et fichiers préchargés, PWA installable | FRONT (F-01) |
| 2. Lecture | Les données déjà vues restent consultables : tableau de bord, parcours, rendez-vous, messages, conseils, audios | Mode API : `dataGroups` en stratégie *freshness* (réseau d'abord, cache si échec après 4 s). Mode démo : `demo-db` déjà en localStorage. Audios en `assetGroups` préchargés | FRONT (F-08) + BACK (B-04) |
| 3. Écriture | Les actions faites hors ligne ne sont pas perdues et ne sont pas envoyées deux fois | File d'attente locale (*outbox*) rejouée au retour du réseau, chaque action portée par un identifiant unique `client_id` | FRONT (F-06, F-07) + BACK (B-03, B-05) |

### Règles de fonctionnement

- **Actions possibles hors ligne** : confirmer sa présence, demander un report, régulariser un rendez-vous passé, marquer une étape comme faite, ajouter une étape personnelle, écrire un message, envoyer une demande à un service. Côté professionnels : fixer un rendez-vous, marquer « réalisé », accuser réception ou confirmer une orientation, marquer une tâche d'agent comme faite.
- **Actions qui exigent le réseau** : première connexion, création de compte, administration des comptes. L'app l'explique clairement au lieu d'afficher une erreur.
- **Affichage** : une action en attente apparaît tout de suite avec la mention « En attente d'envoi ». Un compteur dans l'en-tête indique le nombre d'actions en attente. Une fois envoyée, elle passe à « Envoyé ».
- **Ordre et doublons** : les actions partent dans l'ordre où elles ont été faites. Le serveur ignore une action dont il a déjà reçu le `client_id` et renvoie le résultat déjà enregistré.
- **Conflits** : une date fixée par un professionnel l'emporte toujours. Si une action du parent n'est plus valable (rendez-vous déjà déplacé, orientation clôturée), elle est refusée avec un message lisible et reste visible dans « À synchroniser », où le parent peut la supprimer.
- **Confidentialité** : la file d'attente est vidée à la déconnexion et ne contient aucune donnée médicale (les formulaires n'en acceptent déjà pas).
- **Pour le jury** : un bouton « Simuler hors connexion » dans le bandeau de démo force la mise en file d'attente, pour montrer le mécanisme sans passer en mode avion. Le vrai test en mode avion reste la preuve principale pendant la démo.

### Contrat d'API pour la synchronisation

```
POST /api/sync/batch/
{ "actions": [
  { "client_id": "7f3c…", "created_at": "2026-12-05T09:12:00Z",
    "method": "POST", "path": "/api/steps/41/confirm_presence/", "body": {} }
] }
→ 200 { "results": [ { "client_id": "7f3c…", "status": "applied" | "duplicate" | "rejected",
                       "http_status": 200, "data": { … }, "message": "…" } ],
        "server_time": "…" }

GET /api/sync/changes/?since=<server_time>
→ 200 { "steps": […], "reminders": […], "conversations": […], "referrals": […],
        "births": […], "deleted": { "steps": [ids] }, "server_time": "…" }
```

Le même contrat est reproduit dans `demo-db.ts` : en mode démo, le rejeu se fait dans le navigateur.

## 5. Frontend (Angular)

Le lot frontend compte 18 tâches : 8 en P0, 7 en P1, 3 en P2. Tous les chemins partent de `frontend/src/app/`, sauf mention contraire. Chaque tâche se termine par son critère « Fini quand ».

### P0 : à faire en premier

- [x] **F-01 · Activer le hors connexion sur la démo** (critère C)
  - Dans `angular.json`, passer `"serviceWorker"` à `true` pour la configuration `demo`. Dans `app.config.ts`, retirer la condition `!environment.demo`.
  - Dans `ngsw-config.json`, ajouter les audios et les illustrations d'éveil en `prefetch`.
  - Sur Netlify, servir `ngsw-worker.js` et `ngsw.json` avec `Cache-Control: no-cache` (fichier `_headers`).
  - Afficher « Nouvelle version disponible » via `SwUpdate`.
  - Fini quand : après une première visite, l'app s'ouvre et toutes les pages se parcourent en mode avion, sur Chrome Android comme sur ordinateur, et l'app est installable.
- [x] **F-02 · Supprimer les fausses mentions « validé »** (règles)
  - `pages/famille/dashboard.ts` (bas de page) : « …exclusivement alignés sur les consignes officielles et validés par des professionnels compétents ».
  - `shared/library.ts` (bas de toutes les bibliothèques) : « Contenus courts, validés et datés par des professionnels ».
  - Les titres « Contenus validés », « Conseils validés », « Idées validées » (espaces santé, sage-femme, agent, préscolaire).
  - Le parcours type : « …alignés sur les consignes officielles et validés par des professionnels ».
  - Texte proposé : « Contenus de démonstration. Dans le pilote, chaque contenu sera validé et daté par un professionnel de santé désigné avant d'être visible. »
  - Fini quand : `grep -ri "validé" src` ne renvoie plus aucune affirmation au présent sur les contenus de la démo.
- [x] **F-03 · Couvrir la tranche 0–6 ans** (critère A)
  - Remplacer « 0–5 ans » et « Enfants de 0 à 5 ans » sur l'accueil, et « 3 – 5 ans » dans le parcours type.
  - Ajouter l'étape « Préparer l'entrée au primaire (5–6 ans) », en coordination avec B-02.
  - Fini quand : aucun écran n'affiche plus de borne à 5 ans.
- [x] **F-04 · Fiabiliser les comptes de démo**
  - Dans `pages/auth/login.ts`, `?compte=kafui` doit connecter Kafui, et non Akouvi sans prévenir.
  - Le rôle doit se déduire de l'identifiant : `nutrition` et `creche` sont aujourd'hui refusés tant que le bon rôle n'est pas choisi.
  - Ajouter Kafui et la crèche aux puces de rôle.
  - Fini quand : les 10 comptes du README se connectent par lien direct et par saisie de l'identifiant.
- [x] **F-05 · Corriger l'élision et les pluriels**
  - Créer `shared/text.ts` avec deux fonctions : `de(nom)`, qui donne « d'Ama » ou « de Kossi », et `pluriel(n, 'rendez-vous', 'rendez-vous')`.
  - Remplacer partout « de Ama », « étape(s) réalisée(s) », « non lu(s) », « orientation(s) ».
  - Remplacer le prénom « Enfant démo » par un vrai prénom fictif, en coordination avec B-01.
  - Fini quand : la relecture des 61 écrans ne trouve plus de « (s) » ni de « de + voyelle ».
- [x] **F-06 · File d'attente des actions hors ligne** (section 4)
  - Créer `core/offline/outbox.service.ts`, stocké en IndexedDB (localStorage en secours).
  - Ajouter un intercepteur : pour un POST, PATCH ou DELETE sans réseau, ou en erreur réseau, il met l'action en file avec un `client_id` (`crypto.randomUUID()`) et renvoie une réponse marquée `pending`.
  - Rejouer la file vers `POST /api/sync/batch/` sur l'événement `online`, au démarrage, et toutes les 60 s.
  - Reproduire ce fonctionnement dans `demo-db.ts`.
  - Fini quand : une action faite en mode avion est envoyée une seule fois au retour du réseau, et les tests unitaires de l'outbox passent.
- [x] **F-07 · Indicateur réseau et écran « À synchroniser »**
  - Dans `shared/shell.ts`, afficher un compteur « 2 actions en attente » dans l'en-tête.
  - Marquer chaque élément concerné avec la mention « En attente d'envoi ».
  - Créer une page listant les actions en attente ou refusées, avec la possibilité de les supprimer.
  - Ajouter le bouton « Simuler hors connexion » dans le bandeau de démo.
  - Fini quand : le jury voit en 10 secondes qu'une action attend, puis qu'elle part, et le bandeau « Données fictives » reste visible sur la page « À synchroniser ».
- [x] **F-08 · Lecture hors connexion des données déjà vues**
  - Dans `ngsw-config.json`, ajouter un groupe *freshness* pour `/api/dashboard/`, `/api/children/**`, `/api/steps/**`, `/api/reminders/**`, `/api/conversations/**`, `/api/referrals/**` et `/api/births/**`.
  - Dans le shell, afficher la date de dernière mise à jour (« Données du 5 déc. à 09:12 »).
  - Fini quand : en mode API, après une visite en ligne, le tableau de bord, le parcours, l'agenda et les messages s'affichent en mode avion.

### P1 : ce qui fait gagner des points

- [x] **F-09 · Refaire la page d'accueil (v3)** (critères A, B et E)
  - Afficher les 8 acteurs, dont la sage-femme et la mairie.
  - Raconter le parcours de la grossesse jusqu'à l'état civil.
  - Présenter l'assistant NUNYA, l'éwé et le kabyè, et le hors connexion.
  - Mettre des dates relatives dans la maquette (fini le « 20 novembre · À venir », déjà passé).
  - Corriger les chiffres : retard de croissance à 22 % (2022) selon la page ODD de l'UNICEF, et revérifier les 20 % et 19 % avec un lien vers chaque source.
  - Fini quand : la page présente la v3, chaque chiffre a sa source et son année, et la maquette porte la mention « Données fictives ».
- [x] **F-10 · Tableaux professionnels en cartes sur mobile**
  - Concerne les orientations (santé, préscolaire, social), les rôles, le journal, les utilisateurs et les tâches d'agent.
  - En dessous de 640 px, afficher une carte par ligne, avec le statut et le bouton d'action visibles.
  - Fini quand : aucune colonne n'est masquée à 390 px de large.
- [x] **F-11 · Bon message d'alerte selon le profil**
  - Le message « si le bébé bouge moins… » est réservé aux profils grossesse.
  - Pour un enfant, afficher : « En cas d'inquiétude pour la santé de votre enfant, rendez-vous sans attendre au centre de santé. »
  - Fini quand : la page Santé d'Ama n'affiche plus d'alerte de grossesse.
- [x] **F-12 · Assistant en éwé et kabyè** (critères A et B)
  - Dans `core/assistant/`, ajouter les fichiers `locales/ee.json` et `kbp.json` (texte et fichier audio de chaque réponse), avec les audios dans `public/audio/ee/` et `public/audio/kbp/`.
  - En éwé ou kabyè, le parent touche une des 10 cartes question (pictogramme + libellé) et entend la réponse enregistrée. Les dates restent affichées en grand.
  - Une carte rouge « Mon enfant est malade » renvoie toujours vers le centre de santé.
  - Le micro reste réservé au français. Si un audio manque, on affiche le texte, sans voix de synthèse.
  - Ajouter des tests dans `npm run test:assistant` : chaque réponse a sa traduction et son audio, et la carte d'alerte marche dans les 3 langues.
  - Fini quand : la démo en éwé fonctionne en mode avion, et les réponses n'utilisent que les données fictives du profil, avec le bandeau « Données fictives » visible.
- [x] **F-13 · Simulation SMS/USSD** (critères A et B)
  - Créer un écran « Téléphone simple » : un clavier, un menu `*123#`, puis 1 « Mon prochain rendez-vous », 2 « Acte de naissance », 3 « Parler à un agent », et l'aperçu du SMS de rappel la veille.
  - Les données viennent de B-09. L'écran porte le bandeau « Simulation, aucun opérateur connecté ».
  - Fini quand : la simulation affiche les données fictives de Kafui, avec les bandeaux « Simulation » et « Données fictives » visibles.
- [x] **F-14 · Tableau d'impact côté admin** (critère A)
  - Afficher les rendez-vous honorés, les orientations confirmées, le délai moyen d'une orientation, les naissances transmises à la mairie et les familles sans smartphone suivies par un agent.
  - Données fournies par B-08, avec la mention « données de démonstration ».
  - Fini quand : la page s'affiche en mode démo comme en mode API, avec la mention « Données de démonstration, pas des résultats réels » au-dessus des chiffres.
- [x] **F-15 · Journal d'accès lisible**
  - Afficher les libellés français fournis par B-06 (fini `progress`, `request_info`, `referral`, `birth`).
  - Afficher « Dernier accès » à partir de `last_login`.
  - Fini quand : plus un seul mot anglais dans l'espace admin.

### P2 : finitions

- [x] **F-16 · Finitions du design**
  - Ajouter un espace entre la carte du parcours et le bandeau qui la suit.
  - Donner à Vaccination sa propre icône (seringue ou gouttes) dans `shared/icon.ts`.
  - Raccourcir le texte d'exemple de l'assistant (« Écrire une question »).
  - Éviter que « Ama · 14 mois » passe sur deux lignes sur mobile.
- [ ] **F-17 · Performance et audit PWA**
  - Lighthouse mobile : Performance ≥ 90, Accessibilité ≥ 95, PWA installable.
  - Chargement en moins de 5 s en 3G simulée (Chrome, « Slow 3G »).
  - Mettre les résultats en capture dans le README.
- [ ] **F-18 · Repasser `npm run check:contrast`** après chaque changement de couleur, et compléter le script avec les nouveaux écrans (assistant langues, USSD, impact, synchronisation).

## 6. Backend (Django + DRF)

Le lot backend compte 12 tâches : 5 en P0, 4 en P1, 3 en P2. Les chemins partent de `backend/core/`. **Chaque changement de données ou de règle est signalé au frontend pour être reproduit dans `demo-db.ts` le jour même.**

### P0 : à faire en premier

- [x] **B-01 · Rendre les données fictives cohérentes** (`management/commands/seed_demo.py`, puis le jeu de données de `demo-db.ts`)
  - NAI-001 (Ama, 14 mois) : dater les étapes une à trois semaines après sa naissance, pas aujourd'hui.
  - Kossi : dater la « Grossesse déclarée » environ 7 mois avant la naissance du 12 novembre, et non le 2 décembre.
  - Dater le consentement à la création du profil.
  - Aucun rendez-vous un dimanche : créer une fonction `jour_ouvre(date)` utilisée par toutes les dates relatives.
  - Étaler les horodatages du journal d'accès sur les 7 derniers jours, aux heures de bureau.
  - Donner un vrai prénom fictif à l'enfant de `parent3` (aujourd'hui « Enfant démo »).
  - Fini quand : un test vérifie qu'aucune date du jeu fictif ne tombe un dimanche et qu'aucun événement d'un enfant n'est daté avant sa déclaration de grossesse. Tous les noms, numéros de téléphone et lieux restent fictifs et marqués « (démo) ».
- [x] **B-02 · Parcours type 0–6 ans**
  - Dans `JourneyTemplateView` et la génération d'étapes (`services.py`), étendre la dernière tranche à 3–6 ans.
  - Ajouter l'étape « Préparer l'entrée au primaire », sans date médicale.
  - Fini quand : `GET /api/journey-template/` couvre la grossesse jusqu'à 6 ans, et le test du parcours est mis à jour.
- [x] **B-03 · Identifiant client pour éviter les doublons** (section 4)
  - Ajouter un champ `client_id = UUIDField(null=True, unique=True)` aux modèles créés hors ligne : `JourneyStep`, `ServiceRequest`, `Message`, `Referral`, `CommunityTask`. Faire la migration.
  - Si un POST arrive avec un `client_id` déjà connu, renvoyer l'objet existant (200), sans créer de doublon.
  - Pour les actions sur un objet existant (`confirm_presence`, `regularize`, `receive`, `confirm`, `advance`, `send`…), garder les `client_id` déjà traités dans une table `ProcessedAction`.
  - Fini quand : un test envoie deux fois la même action et constate un seul effet.
- [x] **B-04 · Endpoints de synchronisation** (section 4)
  - `POST /api/sync/batch/` rejoue les actions dans l'ordre de `created_at`, en passant par les vues existantes. Les permissions par rôle restent donc les mêmes.
  - Chaque action renvoie `applied`, `duplicate` ou `rejected`, avec un message en français.
  - `GET /api/sync/changes/?since=` renvoie ce qui a changé pour l'utilisateur connecté seulement, ce qui demande un `updated_at` sur chaque modèle concerné.
  - Fini quand : 6 tests couvrent un lot réussi, un doublon, un refus de permission, un ordre respecté, une modification incrémentale et un cloisonnement entre deux parents.
- [x] **B-05 · Règles de conflit** (section 4)
  - Une date fixée par un professionnel l'emporte sur une action du parent.
  - Une action sur un rendez-vous déplacé ou une orientation clôturée est refusée (409), avec un message lisible, par exemple « Ce rendez-vous a été déplacé au 9 décembre par le centre de santé. »
  - Fini quand : les cas de conflit sont testés.

### P1 : ce qui fait gagner des points

- [x] **B-06 · Journal d'accès propre**
  - Dans `AccessLog`, définir des `choices` pour `action` et `resource`, avec leurs libellés français. Exposer `action_label` et `resource_label` dans le serializer.
  - Unifier les codes (`progress`, `request_info`…) dans `services.log_access`.
  - Mettre à jour `last_login` à la connexion dans `LoginView` (`update_last_login`). Aujourd'hui, Akouvi apparaît « Jamais » connectée alors que le journal montre sa connexion.
  - Fini quand : le journal ne montre que des libellés français et un dernier accès exact.
- [x] **B-07 · Ajouter le kabyè**
  - Ajouter `KBP` (Kabyè) aux choix `language` de `Content` et `preferred_language` de `User`, avec une migration. Exposer la langue dans `/api/auth/me/`.
  - Prévoir dans le jeu de données fictives des contenus éwé et kabyè « À valider ».
  - Fini quand : un contenu kabyè se crée, se valide et se filtre, et les contenus éwé et kabyè du jeu de démo portent la mention « Démonstration ».
- [x] **B-08 · Indicateurs d'impact**
  - Créer `GET /api/admin/impact/`, réservé à l'admin, qui calcule à partir des données :
    - le taux de rendez-vous honorés ;
    - les rendez-vous régularisés ;
    - les orientations créées et confirmées, et le délai moyen ;
    - les naissances déclarées, transmises et confirmées ;
    - les tâches d'agent pour les familles sans smartphone.
  - Aucune donnée nominative. La réponse porte un champ `donnees_fictives: true`, affiché en bandeau par le frontend.
  - Fini quand : endpoint testé et reproduit dans `demo-db.ts`.
- [x] **B-09 · Simulation SMS/USSD**
  - Créer `POST /api/ussd/simulate/`, avec en entrée `{ "phone": "…", "input": "*123*1#" }` et en sortie `{ "text": "…", "end": true }`.
  - Les réponses lisent les vraies données du parent : prochain rendez-vous, état de l'acte de naissance, demande de rappel par un agent.
  - L'aperçu du SMS de rappel la veille sort du modèle `Reminder`, sans donnée sensible. Aucun opérateur réel n'est branché.
  - Fini quand : tests sur les 3 menus, et cloisonnement par numéro. Chaque réponse commence par « [DÉMO] » et n'utilise que des numéros fictifs.

### P2 : solidité et déploiement

- [x] **B-10 · Réglages de production**
  - `DEBUG=0` par défaut hors développement, `SECURE_*` (HTTPS, HSTS, cookies), CORS et `ALLOWED_HOSTS` par variables d'environnement.
  - Un `Dockerfile` avec PostgreSQL, et la commande `python manage.py check --deploy` sans alerte.
- [x] **B-11 · Droits du parent**
  - Vérifier et tester la suppression d'un profil (`DELETE /api/children/<id>/`, déjà annoncée).
  - Ajouter `GET /api/children/<id>/export/` : les données du profil en JSON, pour le droit d'accès.
  - Fini quand : l'export et la suppression sont testés, et l'export ne contient que les données du parent connecté.
- [x] **B-12 · Couverture de tests**
  - Passer de 44 à environ 65 tests avec B-01 à B-11, et mettre à jour le chiffre dans le README et `NOTES_DEPOT.txt`.

## 7. Hors code : contenus, viabilité, pitch, langues, dépôt

Les critères A (30 points) et D (20 points) se jouent surtout ici. Ces tâches se font à deux, en parallèle du code.

- [ ] **H-01 · Textes en éwé et kabyè** — *au 8 décembre : aucune phrase enregistrée. Deux chemins sont prêts : « Prêter ma voix » et le don de voix depuis l'assistant (section 9).*
  - Environ 20 phrases courtes par langue, rédigées en français simple : les réponses de l'assistant, les 10 libellés de cartes et le message d'alerte.
  - Un locuteur natif par langue les traduit et les enregistre au téléphone : MP3 mono, 64 kb/s, une phrase par fichier, nommée d'après sa clé (`next_step.mp3`).
  - Sans relecture par un professionnel de santé, les textes portent la mention « Traduction de démonstration, à valider ».
  - Date limite des enregistrements : 5 décembre au soir.
- [x] **H-02 · Document de viabilité** (critère D) — *fait : `docs/VIABILITE.md` (coûts par poste « à chiffrer sur devis », financements visés, étapes, réplication, intégration, pérennité, risques).*
  - Coûts réels : hébergement, nom de domaine, SMS par famille et par an, maintenance.
  - Financement visé : public et bailleurs, gratuit pour les familles.
  - Déploiement par étapes : un district pilote, puis une région. Formation des agents communautaires, support.
  - Gouvernance des données : consentement, hébergement, suppression.
  - Indicateurs de réussite, et lien avec les politiques nationales de la petite enfance (chaque référence vérifiée avec sa source).
  - Partenaires écrits « visés », jamais « acquis ».
- [ ] **H-03 · Présentation de la finale** (critère E) — *format devenu 20 min + 10 min de questions. Fait : déroulé minuté, fil de démo de 10 minutes, réponses aux questions (GUIDE_EQUIPE_ET_PITCH.md, Partie C). Reste : slides et répétitions. Ancien plan de 5 minutes ci-dessous, pour mémoire :*
  - 1 min 30 : le problème chiffré et la solution.
  - 2 min 30 : la démo, une seule histoire. Efua enceinte, la naissance de Kossi, la déclaration à la mairie, le rappel en éwé, puis le passage en mode avion.
  - 1 min : la viabilité et l'impact.
  - Livrables : slides courtes, script minuté, liste des 10 questions probables du jury avec nos réponses.
  - Le scénario jury actuel (environ 6 minutes) est à raccourcir dans le README.
- [ ] **H-04 · Plan B pour la démo**
  - Une vidéo de la démo (10 minutes, ou ses étapes clés), au cas où le réseau ou le projecteur lâche.
  - L'app installée en PWA sur deux téléphones, données de démo réinitialisées juste avant.
- [x] **H-05 · Documentation et dépôt** — *fait : README, NOTES_DEPOT.txt, guide, `demo-statique` reconstruit, démo déployée sur Vercel (le lien à donner). Le dépôt sur U-Events est à confirmer par l'équipe.*
  - Mettre à jour le README : nombre de tests, scénario de 5 minutes, section hors connexion, langues. Corriger la contradiction sur Edge.
  - Réécrire `NOTES_DEPOT.txt`, resté en v1.1.
  - Reconstruire `demo-statique`, déployer sur Netlify, déposer sur U-Events le 7 décembre avant 20 h (heure de Lomé). On garde 4 h de marge avant la limite de minuit.

## 8. Recette finale avant dépôt

Le 7 décembre, on ne dépose que si toutes les cases sont cochées.

- [x] `python manage.py test core` passe (204 tests au 8 décembre au soir).
- [x] `npm run test:assistant` (36 tests) et `npm run check:contrast` passent.
- [x] `ng build --configuration demo` réussit, et `demo-statique` est mis à jour (identique à Vercel).
- [ ] **Test en mode avion sur un téléphone Android réel.** Ouvrir l'app installée, parcourir les 8 rôles, confirmer un rendez-vous, écrire un message, puis réactiver le réseau : l'action part une seule fois.
- [ ] Les 10 comptes se connectent, par lien direct et par saisie de l'identifiant.
- [ ] La recherche de « validé », « (s) » et « de A » dans les textes affichés ne trouve plus rien d'incorrect.
- [ ] Aucune borne à 5 ans ; le parcours va jusqu'à 6 ans.
- [ ] Aucune date de rendez-vous un dimanche, aucune date incohérente dans les données fictives. Le bandeau « Données fictives » est visible sur chaque écran, y compris les nouveaux (synchronisation, langues, USSD, impact).
- [x] Tous les écrans sont lisibles à 390 px, sans colonne masquée (audit automatisé).
- [ ] L'assistant fonctionne en éwé et en kabyè hors connexion, et la carte d'alerte marche dans les 3 langues.
- [ ] Les chiffres de l'accueil ont tous une source et une année.
- [ ] Lighthouse mobile : Performance ≥ 90, Accessibilité ≥ 95, PWA installable.
- [ ] La présentation est répétée trois fois, chronométrée sous 20 minutes, et la vidéo de secours est prête.
- [x] Le README et `NOTES_DEPOT.txt` sont à jour, et la démo Vercel est vérifiée en ligne (parcours automatisés rejoués sur le site).

## 9. Ajouts après la recette (7 et 8 décembre)

Tous testés (API et démo), reproduits dans `demo-db.ts` et en ligne sur Vercel.

- **Suivi par une sage-femme** : la famille choisit une maternité proche (CMS, hôpital, clinique) ou indique où elle est suivie ; seule une sage-femme accepte un suivi ; liste « Mes patientes », planification, fin de suivi avec message à la famille (critère A).
- **Prise en charge annoncée** : la famille reçoit le nom de la personne ou du service qui s'occupe de sa démarche (critère A).
- **Localisation et déménagement** : commune et quartier (jamais d'adresse), lieu de naissance, « Signaler un déménagement » aux services qui suivent l'enfant ; référentiel « Structures et lieux » tenu par l'administration (critère A).
- **Vidéos gardées sur le téléphone** pour l'éveil sans internet : une vidéo en fichier dans la démo, « Les girafes au zoo » (52 s, sans paroles ; Uusijani, Wikimedia Commons, licence CC0), lue en mode avion après « Garder sans internet » ; les autres vidéos sont sur YouTube (critères A et C).
- **Les 5 dimensions de la petite enfance** (santé, nutrition, éducation préscolaire, protection, éveil) reliées aux domaines du développement (physique, cognitif, langage, socio-émotionnel) : section de l'accueil et groupe en tête des indicateurs d'impact. Principe de conception, pas une mesure (critère A).
- **Don de voix en éwé et kabyè depuis l'assistant** : proposé au choix de la langue ; micro affiché seulement après un accord explicite ; son gardé sur le téléphone (IndexedDB) puis envoyé au retour du réseau, sans doublon ; écoute par l'administration puis essai à publier ; copie et effacement avec le compte (critères A, B et C).
- **Viabilité** : `docs/VIABILITE.md` (critère D). **Présentation** : guide au format 20 + 10 minutes (critère E).

Ajouts du 8 décembre au soir : testés (API, démo, parcours automatisé dans la démo compilée), reproduits dans `demo-db.ts`, en ligne sur Vercel (parcours automatisé rejoué sur le site).

- **Ville → Quartier → Commune** : choix guidé du lieu de vie, du lieu de naissance, du déménagement et du nouveau profil ; la ville est portée par les profils, les demandes et les structures (critère A).
- **Établissements de santé** : hôpitaux, cliniques, CMS filtrés par ville, quartier, commune et type ; notes et avis des parents (un par parent, auteur jamais nommé, numéros et e-mails refusés, envoi au retour du réseau, modération par l'administration) (critères A et C).
- **Vidéos grossesse** : 3 vidéos YouTube de sages-femmes, vérifiées le 8 décembre, avec intervenante ou source et thème ; information générale, jamais une consultation (critère A).
- **Demande de suivi anonyme jusqu'à l'acceptation** : notification sans nom ; identité visible par la seule sage-femme qui accepte ; message à la famille avec son nom (critère A).
- **Créneaux automatiques** : 07:00–17:00, 15 minutes de battement, dimanche fermé ; chevauchement refusé par le serveur avec le prochain créneau libre (`core/scheduling.py`, `shared/scheduling.ts`) (critère C).
- **Mairie** : dossier minimal jusqu'à l'acceptation par un agent ; la famille lit son nom et « En cours de traitement » ; rappel que ce n'est pas un acte officiel (critère A).

## 10. À faire par l'équipe avant le 9 décembre, 9 h

- [x] Reconstruire `demo-statique`, redéployer sur Vercel et rejouer le parcours sur le site (ajouts du 8 décembre au soir).
- [ ] Recharger ou réinstaller l'app sur les téléphones de la finale : la nouvelle version remet les données de démo à zéro.
- [ ] Se répartir les rôles (Personne 1 : problème, impact, viabilité ; Personne 2 : démo, technique) et répéter **trois fois au chronomètre**.
- [ ] Préparer les **slides** (une par partie du déroulé) et la **vidéo de secours** de la démo.
- [ ] Enregistrer au moins quelques phrases en éwé ou en kabyè avec une personne qui parle la langue (don de voix ou « Prêter ma voix »), puis les écouter et les publier.
- [ ] **Test en mode avion sur un vrai téléphone Android**, y compris un don de voix fait hors connexion ; autoriser le micro pour le site.
- [ ] Si possible : devis SMS/USSD et hébergement. Sans devis, ne citer aucun montant.
- [ ] Le matin : app installée et ouverte en ligne 30 secondes, puis « Réinitialiser la démo », puis le lieu d'Ama (Lomé / Tokoin) et sa structure de suivi (étape 8 du fil de démo). Garder la vidéo des girafes (Univers d'éveil → « Garder sans internet »).
