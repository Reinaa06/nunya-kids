# NUNYA KIDS — Guide de l'équipe et kit de pitch

Mis à jour le 8 décembre 2026 au soir (villes, établissements et avis, vidéos grossesse, créneaux, demandes anonymes jusqu'à l'acceptation). Ces ajouts sont en ligne sur la démo Vercel, et le fil de démo (§ 14) est refait en 10 étapes pour les montrer. Le [README](README.md) reste la référence complète : historique des versions, variables d'environnement, comptes, limites. Ce guide sert à **comprendre vite**, **lancer sans se tromper** et **présenter la finale sans paniquer**.

> Toutes les données de la démo sont **fictives**. NUNYA KIDS ne pose aucun diagnostic et ne remplace ni les carnets officiels ni les professionnels.

**Sommaire**

- Partie A — Comprendre le projet : 1 à 6
- Partie B — Installer, lancer, vérifier : 7 à 10
- Partie C — Kit de la finale (20 min + 10 min de questions) : 11 à 18

---

# Partie A — Comprendre le projet

## 1. En une minute

NUNYA KIDS suit l'enfant **de la grossesse à l'entrée au primaire (0–6 ans)**. Une seule application relie la famille et les huit acteurs de la petite enfance :

- les rendez-vous et les rappels discrets ;
- le suivi par une sage-femme, choisie près de chez soi ; la demande reste anonyme jusqu'à ce qu'une sage-femme l'accepte, puis la famille reçoit son nom ; les créneaux de rendez-vous sont proposés automatiquement, sans chevauchement ;
- la ville, le quartier et la commune (lieu de vie et de naissance), et le signalement d'un déménagement aux services qui suivent l'enfant ;
- les établissements de santé (hôpitaux, cliniques, CMS) filtrés par lieu, avec les notes et avis des parents ;
- des vidéos de sages-femmes sur la grossesse (information générale, pas une consultation) ;
- la déclaration de naissance, du centre de santé jusqu'à la mairie : dossier minimal jusqu'à ce qu'un agent l'accepte (suivi, pas un acte officiel) ;
- les orientations vers les services ;
- un assistant en français, en éwé et en kabyè ;
- un usage sans internet et une simulation pour téléphone simple (*123#).

Le même frontend tourne en deux modes :

| Mode | À quoi il sert | Où vont les données |
|---|---|---|
| **Démo** (lien du jury) | Tout montrer sans serveur | Dans le navigateur du visiteur (`localStorage`) |
| **API** (développement, futur pilote) | Le vrai service | API Django + PostgreSQL |

## 2. Ce qui marche, ce qui est simulé, ce qui est visé

À respecter mot pour mot à l'oral et à l'écrit.

| Fonctionnel (code et tests) | Simulé dans la démo | Visé, à valider (jamais « acquis ») |
|---|---|---|
| 8 rôles, accès vérifié côté serveur, journal des accès | SMS : aperçu du message ; l'envoi réel est codé mais n'a été essayé avec aucun compte d'opérateur | Accord avec un opérateur SMS / USSD |
| Parcours grossesse → naissance → mairie → 0–6 ans | USSD *123# : écran simulé | Interconnexion avec l'état civil ou les systèmes de santé (accord formel requis) |
| Consentement obligatoire avant toute orientation, retirable | Indicateurs d'impact calculés sur données fictives : **pas des résultats** | Pilote dans un district, puis une région |
| Hors connexion : l'app s'ouvre en mode avion, actions gardées puis envoyées une seule fois | Répertoire de crèches et structures fictifs | Contenus de santé validés et datés par des professionnels |
| Assistant à phrases fixes, signe d'alerte → centre de santé | Conseils : textes de démonstration | Liste des signes d'alerte validée par des professionnels |
| Suivi par une sage-femme : demande, acceptation (sages-femmes seulement), liste « Mes patientes », rendez-vous, fin de suivi avec relais | Communes, quartiers, CMS, hôpitaux et cliniques **fictifs** « (démo) » ; l'administration les tient à jour (« Structures et lieux ») | Référentiel officiel des communes et des structures |
| Message « prise en charge par … » (sage-femme, service social, crèche, préscolaire, mairie) | — | — |
| Demande de suivi anonyme jusqu'à l'acceptation ; dossier de mairie minimal jusqu'à l'acceptation par un agent | Marie Mensah et M. Koffi sont des noms **fictifs** | — |
| Créneaux proposés (07:00–17:00, 15 min de battement, dimanche fermé), chevauchement refusé par le serveur | — | Horaires réglables pour chaque sage-femme |
| Établissements filtrés par ville, quartier, commune ; notes et avis modérés par l'administration | Avis **fictifs** | Référentiel officiel des établissements |
| Vidéos grossesse : 3 vidéos YouTube de sages-femmes, avec intervenante ou source et thème | Vidéos tournées en France ; YouTube demande internet | Vidéos produites ou validées avec des sages-femmes du Togo |
| Déménagement signalé aux services qui suivent l'enfant | — | Relais organisé entre structures, avec les professionnels |
| Vidéos gardées sur le téléphone (fichiers .mp4 / .webm) : une vidéo en fichier dans la démo, « Les girafes au zoo » (52 s, sans paroles ; Uusijani, Wikimedia Commons, licence CC0) | Les 15 autres vidéos d'éveil sont sur YouTube : elles demandent internet et ne peuvent pas être gardées | Fichiers vidéo validés et hébergés par l'équipe |
| Mécanisme des voix éwé/kabyè (enregistrer, vérifier, publier) | — | **Les enregistrements eux-mêmes** : aucun n'est encore fait (voir § 5) |
| Collecte publique « Prêter ma voix » (§ 5) | En démo, les envois restent dans le navigateur | Hébergement du serveur pour une vraie collecte |
| Don de voix depuis l'assistant (§ 5) : proposé au choix de l'éwé ou du kabyè, micro seulement après accord, gardé sur le téléphone, envoyé au retour du réseau, écouté par l'administration | En démo, la voix reste dans le navigateur | Écoute de chaque don par une personne qui parle la langue, avant publication |
| Copie et effacement des données, durées de conservation | — | Responsable des données et déclaration IPDCP (`docs/DOSSIER_IPDCP.md`) |

## 3. Architecture

```
Navigateur (Angular 22, PWA)
  composant de page
    → ApiService (core/api.service.ts)
    → intercepteurs, dans cet ordre :
        1. loadState     état « Chargement… » / « non chargé »
        2. auth          ajoute la clé de connexion
        3. offline       hors réseau : met l'action en file (outbox) ou explique qu'il faut internet
        4. demoBackend   en mode démo seulement : répond à la place du serveur (core/demo/demo-db.ts)
    → mode API : API Django REST (backend/core/*.py) → PostgreSQL
```

**Règle d'or de la parité :** toute modification de l'API Django doit être reproduite dans `frontend/src/app/core/demo/demo-db.ts`. Sinon la démo en ligne casse ou ment.

## 4. Hors connexion, en trois couches

1. **Application** : le service worker Angular (`ngsw`) garde la coquille et les fichiers. L'app s'ouvre en mode avion **après une première visite en ligne**, le temps de tout télécharger.
2. **Lecture** : les données déjà vues restent consultables (cache du service worker en mode API, `localStorage` en démo).
3. **Écriture** : chaque action autorisée hors ligne (confirmer sa présence, régulariser, écrire un message, envoyer une demande, signaler un déménagement…) va dans la file `nunya.outbox` (`core/offline/offline.service.ts`).
   - Elle porte un identifiant unique, l'en-tête `X-Client-Id`.
   - Au retour du réseau, la file part par `POST /api/sync/batch/` ; le serveur ignore une action déjà reçue.
   - En cas de conflit, la décision du professionnel l'emporte : refus 409 avec un message clair.
   - La file est vidée à la déconnexion.
   - Pour le jury : le bouton **« Simuler hors connexion »** du bandeau de démo.
4. **Vidéos** : la famille choisit « Garder sans internet » sur une vidéo en fichier (.mp4 ou .webm). Elle est rangée à part (`shared/video-cache.ts`), hors du service worker : une mise à jour de l'application ne l'efface pas, et rien n'est téléchargé sans le demander. YouTube ne peut pas être gardé.

## 5. Assistant et langues : l'état exact

- **Moteur** (`core/assistant/assistant-engine.ts`) : l'assistant retrouve des informations déjà dans l'application et répond avec des **phrases fixes**.
  - Il ne pose aucun diagnostic et n'invente aucune date.
  - Un signe d'alerte (fièvre, convulsions…) déclenche une seule réponse : aller au centre de santé.
- **IA générative** : seulement en mode API, si `LLM_API_KEY` est réglé (Groq), et **seulement si la famille l'active**.
  - Prénoms et numéros sont retirés avant l'envoi.
  - Les signes d'alerte, les rendez-vous et les démarches gardent leurs réponses fixes.
  - Elle n'existe pas dans la démo.
- **Éwé et kabyè** : 33 phrases à faire traduire et enregistrer par des **locuteurs natifs**, jamais par une machine (`docs/PHRASES_ASSISTANT.csv`). **Aujourd'hui, aucune n'est enregistrée** : en éwé ou en kabyè, l'assistant l'annonce honnêtement, répond en français à l'écrit et propose « Prêtez votre voix ».
- **Chaîne de collecte, prête à l'emploi :**
  1. Page publique **« Prêter ma voix »** (`#/preter-ma-voix`, sans compte, 18 ans ou plus). On écrit des phrases, on lit celles des autres, on vérifie leurs envois.
  2. Un envoi est **validé par deux avis favorables** d'autres participants.
  3. Administration → **Collecte des voix** → « Proposer à l'assistant ».
  4. Administration → **Voix éwé et kabyè** → écouter puis **Publier**.
  - Accords séparés : obligatoire pour l'assistant, facultatif et retirable pour l'entraînement d'une IA. Le participant peut tout effacer.
  - Un lien d'enregistrement direct de 30 jours existe aussi, pour un traducteur choisi par l'équipe.
- **Don de voix depuis l'assistant** (`pages/famille/voice-gift.ts`, `core/assistant/voice-gift.service.ts`, `VoiceGift` côté serveur) :
  1. La famille touche **Éwé** ou **Kabyè** : l'assistant propose « Donnez votre voix », explique ce que cela implique et demande un accord (18 ans ou plus, usage dans l'assistant ; IA facultative). « Non merci » : plus proposé pendant la visite (bouton « Donner ma voix » toujours là).
  2. **Le micro n'apparaît qu'après l'accord.** La famille dit une phrase de l'assistant (affichée en français) : durée affichée, 30 secondes au plus, réécoute, recommencer, phrase écrite facultative. Micro refusé ou absent : message clair et choix d'un audio du téléphone.
  3. Le son est gardé sur le téléphone (**IndexedDB**, jamais `localStorage`), puis envoyé ; hors connexion, il part **au retour du réseau**, une seule fois (identifiant d'envoi).
  4. Administration → **Voix éwé et kabyè** → « Dons des familles » : écouter, écarter, ou **« Préparer pour publication »** (devient l'essai de la phrase), puis **Publier** comme d'habitude. Aucun nom de famille n'est montré.
- **Reconnaissance vocale** : celle du navigateur (Chrome, Edge, Safari ; pas Firefox). Les **cartes questions** marchent partout, sans micro.

## 6. Où trouver quoi

| Sujet | Fichiers |
|---|---|
| Modèles, règles métier | `backend/core/models.py`, `services.py`, `views.py` |
| Suivi sage-femme, prise en charge, quartier, déménagement | `backend/core/services.py` (`take_charge`, `end_follow_up`, `report_move`), `views.py` (`PatientsView`, `PatientEndView`, `LocalitiesView`, action `move`), `tests_suivi.py` · `pages/famille/suivi.ts`, `pages/pro/patients.ts` |
| Référentiel des structures et des lieux (administration) | `StructureViewSet` et `StructureSerializer.validate` · `pages/admin/structures.ts` |
| Choix Ville → Quartier → Commune | `LocalitiesView` (`villes`) · `frontend/src/app/shared/place-picker.ts` |
| Établissements de santé, notes et avis | `StructureReview`, action `reviews` de `StructureViewSet`, `AdminReviewsView`, `tests_creneaux_avis.py` · `pages/famille/etablissements.ts` |
| Créneaux de rendez-vous | `backend/core/scheduling.py`, `PatientSlotsView`, contrôle dans `propose` · `shared/scheduling.ts`, `pages/pro/patients.ts` (Planifier) |
| Demande anonyme, dossier de mairie minimal | `ServiceRequestSerializer` (`identity_hidden`), `BirthRecordSerializer` (`details_hidden`), action `accept` de `services.advance_birth` · `pages/pro/requests.ts`, `pages/pro/births.ts` |
| Vidéos hors connexion, vidéos grossesse | `frontend/src/app/shared/videos.ts`, `shared/video-cache.ts`, `pages/famille/pregnancy-videos.ts` · migration `0015_videos_grossesse.py` |
| Synchronisation hors connexion | `backend/core/sync.py` · `frontend/src/app/core/offline/` |
| Voix éwé/kabyè, collecte publique | `backend/core/voices.py`, `collect.py` · `pages/voice-studio.ts`, `pages/contribute.ts`, `pages/admin/voices.ts`, `pages/admin/collect.ts`, `shared/recorder.ts` |
| Don de voix depuis l'assistant | `backend/core/voices.py` (`VoiceGift…View`), `tests_don_voix.py` · `pages/famille/voice-gift.ts`, `core/assistant/voice-gift.service.ts` (IndexedDB, envoi au retour du réseau) |
| Assistant | `frontend/src/app/core/assistant/` · `backend/core/assistant.py` (Groq) |
| Comptes, SMS, USSD, données personnelles | `backend/core/accounts.py`, `sms.py`, `ussd.py`, `privacy.py` |
| Démo sans serveur | `frontend/src/app/core/demo/demo-db.ts` (+ `demo-backend.interceptor.ts`) |
| Routes, menus | `frontend/src/app/app.routes.ts`, `shared/shell.ts` |
| Style | `frontend/src/styles.css` (variables), `src/styles/*.css` |
| Données fictives | `backend/core/management/commands/seed_demo.py` (copie dans `demo-db.ts`) |
| Plan de la finale, phrases à traduire, IPDCP | `docs/` |

---

# Partie B — Installer, lancer, vérifier

## 7. Démarrage rapide

**Prérequis :** Python 3.11 ou plus, Node.js 20 ou plus. PostgreSQL est facultatif : sans `DATABASE_URL`, l'API utilise SQLite.

**A. Voir la démo, sans serveur (2 minutes)**

```bash
cd frontend
npm install
npx ng serve --configuration demo     # http://localhost:4200
```

**B. Mode complet : API + application**

```bash
# Terminal 1 — API
cd backend
python -m venv .venv
.venv\Scripts\activate                # macOS/Linux : source .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
python manage.py seed_demo            # données fictives ; --reset pour recharger
python manage.py runserver 8000

# Terminal 2 — application
cd frontend
npm start                             # http://localhost:4200, parle à http://localhost:8000/api
```

**Comptes**

- Mot de passe commun : `demo1234`.
- Identifiants : `akouvi`, `efua`, `kafui`, `sagefemme`, `sante`, `mairie`, `nutrition`, `agent`, `prescolaire`, `creche`, `social`, `admin`.
- Le lien `#/connexion?compte=efua` présélectionne un compte.
- Un seul compte est connecté à la fois par navigateur.

**Secrets :** les clés (Groq, SMS…) vont dans `backend/.env`, qui est **ignoré par Git**. Ne jamais les écrire ailleurs : le dépôt GitHub est **public**.

## 8. Vérifier avant de pousser

```bash
cd backend  && python manage.py test core                # 204 tests, environ 7 minutes
cd frontend && npm run test:assistant                    # 36 tests
cd frontend && npm run check:contrast                    # contrastes WCAG 2.2 AA, 4 thèmes
cd frontend && npx ng build --configuration demo         # la démo compile
cd frontend && npx ng build                              # la version serveur compile
cd backend  && python manage.py makemigrations --check   # aucune migration oubliée
```

Les messages « Modèle de langage : OSError / ValueError / KeyError » pendant les tests sont **normaux** : ce sont des pannes simulées de l'IA.

## 9. Garde-fous à respecter dans chaque modification

**Règles métier**

- Données fictives signalées comme telles.
- Aucun diagnostic, traitement ou conseil médical personnalisé.
- Aucune date de vaccination inventée : seules les dates fixées par un professionnel s'affichent.
- Aucun partenariat ni aucune intégration présentés comme réels : on écrit « visé » ou « à valider ».
- La mairie : suivi, **pas un acte officiel**. « Protection » : orientation, **pas un signalement officiel**.
- Éwé et kabyè : **jamais de traduction automatique** ; voix humaines uniquement.
- Tranche d'âge : 0–6 ans.

**Règles de code**

- Parité API / `demo-db.ts`, toujours.
- Une modification de modèle Django s'accompagne de sa migration et de ses tests.
- On ne supprime rien de l'existant en ajoutant une fonction.
- Textes de l'interface en français simple, sans mot anglais.

**Git**

- Branche de travail : `backend-bloc1-corrections`, recopiée sur `main`.
- `git status` avant chaque commit ; ajouter les fichiers **par leur nom**, jamais `.env`, `db.sqlite3` ni de fichiers temporaires.

## 10. Liens en ligne : ce qu'ils servent vraiment

| Lien | Version servie | Remarque |
|---|---|---|
| https://nunya-kids.vercel.app | **La plus récente** (8 décembre au soir) : villes, établissements et avis, vidéos grossesse, créneaux, demandes anonymes jusqu'à l'acceptation, mairie ; don de voix en éwé et kabyè, 5 dimensions, suivi par la sage-femme, déménagement, vidéos hors connexion, « Prêter ma voix » | **Seul lien à donner** ; c'est celui de `NOTES_DEPOT.txt` |
| https://nunya-kids.netlify.app | Plus ancienne (avant la correction du micro) | Ne plus la donner ; mise à jour en attente de l'accès au compte Netlify |
| Dossier `demo-statique/` du dépôt | Identique à la démo Vercel | Copie hors ligne du site : `npx serve demo-statique` |

Pour une prochaine mise en ligne : reconstruire `demo-statique` (`npx ng build --configuration demo`, puis copier `dist/nunya-kids/browser`), puis `npx vercel deploy demo-statique --prod`, et rejouer le fil de démo sur le site.

Après une mise à jour, un téléphone qui avait déjà ouvert le site peut afficher l'ancienne version **une fois** : recharger la page. La version du 8 décembre au soir remet aussi les données de démo à zéro, avec les nouveaux exemples (Marie Mensah, M. Koffi, NAI-003) : **réinstaller ou recharger l'app sur les téléphones de la finale**.

---

# Partie C — Kit de la finale (20 minutes + 10 minutes de questions)

**Finale : mercredi 9 décembre 2026, à partir de 9 h.** 20 minutes de présentation, puis 10 minutes de questions-réponses. Notation sur 100 points.

## 11. Ce que le jury note, et où on le montre

| Critère | Points | Où (parties du § 13, étapes de démo du § 14) | Preuve à montrer |
|---|---|---|---|
| **A. Impact** | 30 | partie 2 ; démo 1, 2, 3, 5, 6, 8, 10 | Les 5 dimensions et les domaines du développement (accueil, section « Les 5 dimensions ») ; choix de la structure (CMS, hôpital, clinique) avec les avis des parents ; vidéos de sages-femmes ; demande anonyme jusqu'à l'acceptation ; prise en charge annoncée avec le nom ; déménagement ; indicateurs par dimension |
| **B. Innovation** | 20 | démo 2, 5, 7, 9 | Voix humaines en éwé et kabyè (jamais de traduction automatique), données par les familles depuis l'assistant ; *123# et SMS simulés ; même profil de la grossesse à la mairie ; mode avion |
| **C. Faisabilité** | 20 | partie 4 ; démo 4, 9 | Architecture simple, 204 + 36 tests, créneaux sans chevauchement, réglages de production, téléphone / tablette / ordinateur, faible connexion |
| **D. Viabilité** | 20 | partie 5 | `docs/VIABILITE.md` : coûts par poste, financements **visés**, étapes, réplication, intégration, pérennité |
| **E. Présentation** | 10 | toute la présentation | Une seule histoire, minutage tenu, réponses courtes et honnêtes |

## 12. Préparer les téléphones, puis avant de monter

### 12.1 Préparer chaque téléphone (la veille au soir ou le matin, en ligne, 10 minutes)

À faire sur **chaque** téléphone de la démo, **dans cet ordre** : la réinitialisation (étape 7) efface les essais, mais pas la vidéo gardée.

1. **Le bon téléphone** : un Android avec Chrome, chargé, connecté à internet. Éviter l'iPhone : la lecture de la vidéo des girafes (format WebM) n'y a pas été vérifiée.
2. **Installer l'app** : ouvrir https://nunya-kids.vercel.app dans Chrome, **jamais en navigation privée** (elle refuse de garder la vidéo et les données). Menu de Chrome → « Ajouter à l'écran d'accueil » (ou « Installer l'application »). Ouvrir l'app depuis son icône et la laisser ouverte **en ligne au moins 30 secondes** : elle se télécharge pour marcher sans internet.
3. **Vérifier la version** : se connecter avec `efua`. Le menu doit montrer **« Établissements de santé »** et **« Vidéos grossesse »**. Sinon : fermer l'app, la rouvrir en ligne (ou recharger la page), puis vérifier à nouveau.
4. **Autoriser le micro** : `akouvi` → Assistant → **Éwé** → cocher les deux cases → « Oui, je donne ma voix » → **autoriser le micro** quand le téléphone le demande → enregistrer 2 secondes → réécouter. L'envoi n'est pas nécessaire.
5. **Garder la vidéo** : `akouvi` → Univers d'éveil → « Les girafes au zoo » → **« Garder sans internet »** → attendre le badge **« Sans internet »** (5,5 Mo).
6. **Essai en mode avion** (1 minute) : activer le mode avion → fermer complètement l'app → la rouvrir : elle s'ouvre → Univers d'éveil → la vidéo des girafes **se lit** → désactiver le mode avion.
7. **Réinitialiser** : Menu → **« Réinitialiser la démo »**. Les essais sont effacés, DEM-004 et NAI-003 redeviennent anonymes ; la vidéo gardée reste.
8. **Préparer le déménagement** (étape 8 du fil) : se reconnecter avec `akouvi` si besoin → Mon quartier et mon suivi → Ville **Lomé** → Quartier **Tokoin** → Enregistrer → **« Mon enfant y est déjà suivi »** sur la *Maternité du centre de santé (démo)*. Le bouton « Signaler un déménagement » apparaît.
9. **Se placer au départ** : Menu → Déconnexion, puis se connecter avec `efua` (première étape du fil de démo).
10. **Ne plus faire de répétition sur ce téléphone.** Sinon DEM-004 et NAI-003 seront déjà acceptés : il faudrait refaire les étapes 7 à 9.

**Ordinateur de secours** : les étapes 2 à 9 dans Chrome ou Edge, en fenêtre normale (pas d'installation nécessaire).

### 12.2 Trente minutes avant de monter

- [ ] Téléphone chargé, **en ligne**, app ouverte 30 secondes (elle prend la dernière version).
- [ ] Contrôle en 1 minute, sans rien accepter :
  - `akouvi` → Univers d'éveil : badge **« Sans internet »** sur les girafes ;
  - Mon quartier et mon suivi : le bouton **« Signaler un déménagement »** est là ;
  - `sagefemme` → Demandes : DEM-004 est **sans nom**.

  Si un point manque, refaire les étapes 5, 7, 8 ou 9 du § 12.1.
- [ ] Connecté avec `efua`. « Simuler hors connexion » désactivé. Mode **Ne pas déranger** activé. Luminosité au maximum.
- [ ] Phrase à dire en éwé (ou en kabyè) préparée avec une personne qui parle la langue.
- [ ] Le même lien ouvert sur l'ordinateur de secours, préparé comme au § 12.1, et sur une tablette si possible.
- [ ] Vidéo de secours de la démo sur le téléphone **et** sur une clé USB.
- [ ] Slides prêtes (une par partie du § 13), chronomètre visible par l'orateur.
- [ ] Ce guide imprimé, ouvert au § 13 ; `docs/VIABILITE.md` imprimé pour les questions.
- [ ] Respirer. La démo a été testée de bout en bout ; si un écran résiste, on passe au suivant (§ 17).

## 13. Déroulé minuté (20 minutes)

Deux orateurs : **Personne 1** (problème, impact, viabilité) et **Personne 2** (démo, technique). Répartition à confirmer entre vous.

| Temps | Partie | Qui | L'essentiel à dire |
|---|---|---|---|
| 0:00–1:30 | **1. Accroche et problème** | P1 | « Au Togo, un enfant peut manquer une consultation, une activité d'éveil ou un accompagnement simplement parce que l'information est dispersée. » Les chiffres de l'accueil, **avec leur source** (UNICEF Data, profil Togo) : 23 % de retard de croissance chez les moins de cinq ans ; 20 % des enfants de 36 à 59 mois dans un programme d'éducation de la petite enfance ; 19 % des enfants de 24 à 59 mois avec au moins quatre activités de stimulation précoce. |
| 1:30–3:30 | **2. La solution et les 5 dimensions** | P1 | « *Nunya*, c'est “savoir” en éwé. Une seule application relie la famille et 8 acteurs, de la grossesse à 6 ans. » Montrer la section **« Les 5 dimensions »** de l'accueil : santé, nutrition, éducation préscolaire, protection, éveil, chacune reliée aux domaines du développement (physique, cognitif, langage, socio-émotionnel), selon le cadre « Nurturing Care » (OMS, UNICEF, Banque mondiale). « L'application ne mesure pas le développement : elle fait que l'enfant ne manque aucun service. » |
| 3:30–13:30 | **3. Démo** (§ 14) | P2 (P1 commente l'impact) | Une seule histoire : Efua et sa sage-femme, la naissance jusqu'à la mairie, puis Akouvi. |
| 13:30–16:00 | **4. Faisabilité** | P2 | Architecture en une phrase : « Angular installable sur le téléphone, API Django, PostgreSQL, Docker. » Hors connexion en trois couches. 204 tests de l'API, 36 côté application, contrastes vérifiés. Même application sur téléphone, tablette et ordinateur (montrer l'ordinateur puis le téléphone). Sécurité : accès par rôle vérifié par le serveur, journal des accès, double authentification par SMS quand un fournisseur est branché. |
| 16:00–19:00 | **5. Viabilité et passage à l'échelle** | P1 | Gratuit pour les familles. Coûts **par poste** (hébergement, SMS, USSD, maintenance, contenus, formation), réduits par le code (SMS seulement sur demande, logiciels libres, pas de magasin d'applications). Financements **visés** : bailleurs de la petite enfance, ministères, collectivités, tarif social des opérateurs. Étapes : valider sur le terrain → pilote dans un district → évaluer avec les indicateurs déjà codés → région. Réplication sans code : structures, lieux, contenus, voix, vidéos se gèrent dans l'administration. « Rien n'est acquis : tout est à valider. » |
| 19:00–20:00 | **6. Conclusion et demande** | P1 | « NUNYA KIDS ne remplace personne : il relie ceux qui existent déjà. Ce que nous demandons : un accompagnement pour valider sur le terrain et préparer un pilote dans un district. Le bon service, au bon moment, pour chaque enfant. Merci. » |

Les chiffres sont affichés avec leurs sources sur la page d'accueil de l'application. **Ne pas en citer d'autres**, ni de coût en francs CFA tant qu'il n'y a pas de devis.

## 14. Fil de démo (10 minutes)

Se connecter avec `#/connexion?compte=…` et le mot de passe `demo1234`. Chaque étape dit quel critère elle sert. Une seule histoire : **Efua et sa sage-femme, la naissance jusqu'à la mairie, puis Akouvi**.

| # | Étape | Comptes | Durée | Critère |
|---|---|---|---|---|
| 1 | Où Efua est suivie, établissements et avis | `efua` | 1 min 15 | A |
| 2 | Vidéos grossesse et assistant | `efua` | 45 s | A, B |
| 3 | Demande de suivi anonyme, puis acceptée | `sagefemme` | 45 s | A |
| 4 | Créneaux proposés, chevauchement refusé | `sagefemme` | 1 min | C |
| 5 | La naissance, puis la mairie accepte le dossier | `sante`, `mairie` | 1 min 30 | A, B |
| 6 | Protection : l'orientation suivie | `sante`, `social`, `akouvi` | 1 min | A |
| 7 | Les langues : donner sa voix | `akouvi` | 1 min 30 | B |
| 8 | Déménagement : ville, quartier, commune | `akouvi` | 45 s | A |
| 9 | Sans internet et sans smartphone | `akouvi` | 1 min 15 | B, C |
| 10 | L'impact, par dimension | `admin` | 15 s | A |

1. **Où Efua est suivie, et comment elle choisit (1 min 15 · A)**
   - Action : `efua` → Menu → **« Mon quartier et mon suivi »** : sa ville, son quartier, sa structure de suivi et la sage-femme qui la suit, puis les maternités proches (CMS, hôpital, clinique) avec leur note. Puis Menu → **« Établissements de santé »** → Ville **Lomé**, Quartier **Bè** : la liste se filtre → retirer le quartier → sur la maternité du centre de santé (4,5/5), **« Lire ou donner un avis »** : les avis sont signés « Un parent ».
   - À dire : « La famille voit qui la suit. Une maman sans suivi choisit une structure près de chez elle : ville, quartier, commune, jamais d'adresse. Les avis d'autres parents l'aident à choisir ; ils sont publiés sans nom, les numéros et e-mails sont refusés, et l'administration peut masquer un avis. Tout est fictif ici. »
2. **S'informer pendant la grossesse (45 s · A, B)**
   - Action : `efua` → Menu → **« Vidéos grossesse »** : l'avertissement en haut, puis les 3 vidéos avec la sage-femme ou la source et le thème (filtrer par thème). Lancer quelques secondes seulement si le réseau est bon. Puis **Assistant** → carte *Rendez-vous de demain*.
   - À dire : « Des sages-femmes expliquent le suivi de grossesse. C'est de l'information générale : la page le rappelle, cela ne remplace pas une consultation. Ces vidéos viennent de France ; des vidéos tournées au Togo sont visées. Et sans savoir lire, Efua touche une image : l'assistant répond, sans jamais poser de diagnostic. »
3. **La sage-femme reçoit une demande anonyme (45 s · A)**
   - Action : `sagefemme` (Marie Mensah, fictive) → carte **« Nouvelles demandes de suivi »** : « Un parent a envoyé une demande de suivi… » → **Voir les demandes** → DEM-004 : **aucun nom** → **« Accepter le suivi »** → **Valider** (confirmation) : le nom, le lieu et le message apparaissent.
   - À dire : « Tant qu'aucune sage-femme n'a accepté, la demande reste anonyme : personne ne voit qui demande un suivi. Dès l'acceptation, elle voit la patiente, et la famille reçoit un message avec le nom de sa sage-femme. »
4. **Les créneaux, sans chevauchement (1 min · C)**
   - Action : **Mes patientes** → la nouvelle patiente (grossesse n° 027) → **Planifier** : « Prochains créneaux libres » s'affiche et le premier est pré-rempli → **« Ajouter à l'agenda de la famille »**. Puis **Planifier** à nouveau : « Déjà pris » montre ce rendez-vous → garder la même date, taper une heure **30 minutes après son début** → « Ajouter » : refus, avec le prochain créneau libre.
   - À dire : « L'application calcule les créneaux libres de la sage-femme et de la patiente : de 7 h à 17 h, 15 minutes entre deux rendez-vous, jamais le dimanche. Le serveur refuse tout chevauchement, même si l'action arrive plus tard, après une coupure de réseau. »
5. **La naissance, puis la mairie (1 min 30 · A, B)**
   - Action : `sante` → **Naissances** → n° **025** → date du jour, prénom, mairie → transmettre. *Astuce : rester sur `sante` et créer tout de suite l'orientation de l'étape 6.* Puis `mairie` (M. Koffi, fictif) → carte **« Nouvelles demandes »** → le dossier n'affiche que sa référence (« Détails visibles après acceptation ») → **« Accepter le dossier »** : les détails apparaissent, « Dossier suivi par M. Koffi », « En cours de traitement » → *Confirmer l'enregistrement*. Raccourci : le dossier **NAI-003** est déjà prêt à accepter.
   - À dire : « Le même dossier suit l'enfant depuis la grossesse. La mairie ne voit les détails qu'une fois le dossier accepté par un agent ; la famille lit son nom et “En cours de traitement”. C'est le suivi de la démarche, pas un acte officiel : l'acte reste délivré par la mairie. »
6. **Protection : l'orientation suivie (1 min · A)**
   - Action : `sante` → orientation de l'enfant **014** vers le *Service social* (consentement du parent vérifié) → `social` → *Accuser réception* → *Confirmer la prise en charge*. Puis `akouvi` → **Messages** : « … est prise en charge par … » avec le nom.
   - À dire : « Le professionnel voit “Enfant n° 014 · 14 mois”, jamais le dossier. Ce n'est pas un signalement officiel. »
7. **Les langues : donner sa voix (1 min 30 · B)**
   - Action : `akouvi` → **Assistant** → toucher **Éwé** → le panneau « Vous parlez éwé ? Donnez votre voix » s'ouvre : **pas encore de micro**. Cocher les deux cases obligatoires → **« Oui, je donne ma voix »** → le micro apparaît → dire la phrase en éwé (3 à 5 secondes) → réécouter → **« Envoyer ma voix »**.
   - À dire : « Pas de voix de synthèse ni de traduction automatique : ce sont les familles elles-mêmes qui donnent leur voix. Rien n'est enregistré sans leur accord, et chaque voix est écoutée avant d'être publiée. Les premiers enregistrements sont la prochaine étape. »
   - Pour aller plus loin (si une question le demande) : `admin` → **Voix éwé et kabyè** → « Dons des familles » → écouter → « Préparer pour publication ». Aucun nom de famille n'apparaît.
8. **Déménagement (45 s · A)**
   - Action : `akouvi` → Menu → **Mon quartier et mon suivi** → **Signaler un déménagement** (lieu et structure de suivi préparés au § 12.1, étape 8) → 1. Ville **Lomé** → 2. Quartier **Bè** : la commune est reconnue toute seule → envoyer → l'historique indique « Prévenus : Maternité du centre de santé (démo) ».
   - Si le bouton manque (préparation non faite) : d'abord **Lomé → Tokoin → Enregistrer**, puis **« Mon enfant y est déjà suivi »** sur la *Maternité du centre de santé (démo)* (20 secondes de plus).
   - À dire : « Ville, puis quartier : l'application trouve la commune. Les services qui suivent l'enfant sont prévenus et décident du relais. »
9. **Sans internet et sans smartphone (1 min 15 · B, C)**
   - Action : **mode avion** (ou « Simuler hors connexion ») → **Agenda** → *Je serai présent·e* → le compteur affiche 1 → **Univers d'éveil** : « Les girafes au zoo » (badge « Sans internet ») **se lit en mode avion** ; les vidéos YouTube portent « Demande internet » → réseau rétabli → l'action part, une seule fois. Puis **Téléphone simple (*123#)**.
   - À dire : « Les actions attendent sur le téléphone et partent une seule fois au retour du réseau ; c'est vrai aussi pour un avis ou un don de voix. Une vidéo en fichier se garde sur le téléphone et se regarde sans réseau ; une vidéo YouTube demande internet, et l'application le dit. *123# et SMS sont simulés : aucun opérateur n'est branché. »
   - Si la vidéo n'a pas été gardée avant (§ 12.1, étape 5) : ne pas la promettre, montrer le message « Demande internet » et passer.
10. **L'impact, par dimension (15 s · A)**
    - Action : `admin` → **Indicateurs d'impact** → « Les 5 dimensions de la petite enfance ».
    - À dire : « Ce sont les indicateurs du pilote, calculés ici sur des données fictives : pas des résultats. »

**Si le temps manque :** à l'étape 2, garder l'assistant et ne montrer que la liste des vidéos ; à l'étape 5, passer directement à NAI-003 ; puis supprimer la 8. Ne jamais supprimer les étapes 1, 3, 4, 7 et 9.

**À éviter :**
- « Signaler un déménagement » avec `efua` : l'histoire se complique. Le montrer avec `akouvi`.
- Envoyer une demande de suivi à une autre structure que la *Maternité du centre de santé (démo)* : c'est la seule qui a un compte sage-femme dans la démo, une demande envoyée ailleurs n'arrive chez personne. Pour montrer une demande faite par un parent, utiliser `kafui` (`akouvi` n'a que « Mon enfant y est déjà suivi »).
- Accepter DEM-004 ou NAI-003 pendant les répétitions sans « Réinitialiser la démo » ensuite : la démonstration de l'anonymat ne marche qu'une fois.
- Une démo après 16 h : les créneaux du jour sont pleins, l'application propose le lendemain. C'est normal, le dire.

## 15. Les 10 minutes de questions

- **Qui répond :** Personne 1 pour l'impact, les partenaires, le financement, les données ; Personne 2 pour la technique, le hors connexion, la sécurité, les langues. L'autre complète en une phrase au plus.
- **Format :** 15 à 30 secondes par réponse, puis se taire. Le jury doit pouvoir poser 8 à 10 questions.
- **Montrer plutôt que dire** quand c'est possible : mode avion, *123#, page « Structures et lieux », `docs/VIABILITE.md`.

| Question | Réponse courte |
|---|---|
| Les données sont-elles réelles ? | « Non. Toute la démo est fictive. Aucune donnée réelle d'enfant n'est collectée. » |
| En quoi touchez-vous les 5 dimensions ? | « Chaque étape du parcours relève d'une dimension : santé, nutrition, préscolaire, protection, éveil. Les indicateurs sont suivis par dimension. Le lien avec le développement physique, cognitif, langagier et socio-émotionnel suit le cadre Nurturing Care ; nous ne mesurons pas le développement de l'enfant. » |
| Et la confidentialité des enfants ? | « Minimum de données : prénom et date de naissance. Un professionnel voit “Enfant n° 014 · 14 mois”, jamais le dossier. Accès par rôle vérifié par le serveur, journal des accès, consentement retirable, export et effacement. Dossier IPDCP préparé. » |
| L'IA donne-t-elle des conseils médicaux ? | « Non. L'assistant répond avec des phrases fixes tirées de l'application. Au moindre signe d'alerte, il renvoie au centre de santé. L'IA générative est facultative, côté serveur, avec l'accord du parent. » |
| Vos voix éwé et kabyè sont-elles prêtes ? | « Le mécanisme oui, les enregistrements pas encore. Nous refusons la traduction automatique : voix humaines, données par les familles depuis l'assistant ou sur la page « Prêter ma voix », écoutées avant publication. » |
| Et le consentement pour la voix ? | « Rien n'est enregistré sans un accord explicite : 18 ans ou plus, usage dans l'assistant ; l'entraînement d'une IA est un accord à part, facultatif. Le micro n'apparaît qu'après l'accord. Le nom n'est jamais montré, chaque don peut être retiré et il est effacé avec le compte. » |
| Et si la famille n'a pas de réseau quand elle enregistre ? | « La voix est gardée sur le téléphone et part toute seule au retour du réseau, une seule fois. » |
| Et les familles sans smartphone ? | « Un service *123#, simulé ici, et les agents communautaires qui relaient les rappels de vive voix. Un service essentiel ne dépend jamais de l'application. » |
| Comment la famille sait-elle qui la suit ? | « Elle choisit sa structure près de son quartier, CMS, hôpital ou clinique. Dès qu'une sage-femme ou un service la prend en charge, elle reçoit un message avec son nom. Si elle déménage, les services sont prévenus. » |
| Vous localisez les familles ? | « Seulement le quartier et la commune, jamais d'adresse précise, et seuls les services qui suivent l'enfant les voient. Les lieux de la démo sont fictifs. » |
| Ça marche vraiment sans internet ? | « Oui, je vous le montre en mode avion. Les actions attendent sur le téléphone et partent une seule fois au retour du réseau. » |
| Avez-vous des partenaires ? | « Ils sont visés, pas encore acquis : centres de santé, mairies, ministères, opérateurs. Aucun accès à un système sans accord formel. Nous commençons par un pilote limité. » |
| Combien ça coûte, qui paie ? | « Gratuit pour les familles. Les postes : hébergement, SMS, USSD, maintenance, contenus, formation ; nous attendons des devis avant de citer un montant. Financement visé : bailleurs, puis budget public. » |
| Comment passer à l'échelle ? | « Valider sur le terrain, un district pilote, évaluer avec les indicateurs déjà codés, puis une région. Structures, lieux, contenus, voix et vidéos se gèrent sans toucher au code. » |
| Qui maintiendra l'outil après le concours ? | « Code ouvert, documenté, testé, déployable en une commande. Le plan prévoit une reprise par une équipe désignée avec le porteur institutionnel, à organiser. » |
| Pourquoi pas WhatsApp ou un carnet papier ? | « Nous ne remplaçons pas le carnet : nous relions les services entre eux, avec des rappels, des orientations suivies et une traçabilité que ni le papier ni une messagerie n'offrent. » |
| Comment évitez-vous deux rendez-vous en même temps ? | « L'application calcule les créneaux libres de la sage-femme et de la patiente, avec 15 minutes de battement, et le serveur refuse tout chevauchement en proposant le prochain créneau libre. » |
| Les avis ne risquent-ils pas d'exposer des personnes ? | « L'auteur n'est jamais nommé, les numéros et adresses e-mail sont refusés, et l'administration peut masquer un avis. » |
| Vos vidéos grossesse remplacent-elles la sage-femme ? | « Non. Ce sont des informations générales de sages-femmes, et la page le dit. Elles viennent de France pour l'instant : des vidéos tournées au Togo sont visées. » |
| Est-ce solide techniquement ? | « Angular et Django, 204 tests automatiques de l'API et 36 côté application, contrastes d'accessibilité vérifiés, réglages de production et Docker. » |
| Qui valide les contenus de santé ? | « Des professionnels de santé, avant tout pilote. Les contenus actuels sont des textes de démonstration, et l'app le dit. » |
| Et la mairie, c'est officiel ? | « Non. C'est le suivi de la démarche. La mairie ne voit les détails qu'après avoir accepté le dossier. L'acte d'état civil reste celui de la mairie. » |

**Question inconnue ?** « Bonne question. Ce point sera précisé pendant la validation sur le terrain, avec les professionnels concernés. » Ne jamais inventer un chiffre, une date ou un partenaire.

## 16. Les mots justes

| Dire | Éviter |
|---|---|
| « visé », « à valider », « prévu pour le pilote » | « partenaire », « signé », « déjà déployé » |
| « données fictives » | « nos utilisateurs », « nos familles » |
| « suivi de la démarche à la mairie » | « acte de naissance délivré » |
| « renvoie vers le centre de santé » | « diagnostique », « conseille un traitement » |
| « soutient le développement » | « mesure », « évalue » le développement |
| « voix humaines, à enregistrer » | « l'app parle éwé » (pas encore vrai) |
| « la famille donne sa voix, écoutée avant usage » | « l'app apprend l'éwé toute seule » |
| « simulé » (SMS, USSD) | « envoyé par SMS » |
| « coût à chiffrer sur devis » | un montant sans source |

## 17. Si quelque chose casse

| Problème | Réflexe |
|---|---|
| Pas de réseau dans la salle | Parfait : « Justement, l'application marche sans internet. » Continuer sur l'app installée. |
| Un écran charge mal | Recharger une fois. Sinon : « Je vous montre la suite » et passer à l'étape suivante. |
| Mauvais compte connecté | Menu → Déconnexion → `#/connexion?compte=…`. Garder le sourire, ça prend 10 secondes. |
| Données incohérentes après des essais | Menu → **« Réinitialiser la démo »**, puis § 12.1, étapes 8 et 9 (la vidéo gardée reste). |
| L'ancienne version s'affiche | Recharger la page (une mise à jour attend). |
| Le micro ne répond pas | Utiliser les **cartes questions** : « C'est fait pour ça, elles marchent partout. » |
| Micro bloqué pendant le don de voix | Le message « Le micro est bloqué » s'affiche : « Rien n'est enregistré sans micro autorisé. » Montrer « Choisir un audio du téléphone », ou passer à l'étape suivante. |
| « Créneaux indisponibles pour le moment » | Taper la date et l'heure à la main : « Le serveur vérifie quand même qu'il n'y a pas de chevauchement. » |
| Pas de bouton « Signaler un déménagement » | Le lieu d'Ama n'est pas enregistré : Lomé / Tokoin → Enregistrer, puis « Mon enfant y est déjà suivi » (étape 8). |
| DEM-004 ou NAI-003 déjà accepté (nom visible) | Une répétition a été faite après la préparation : Menu → « Réinitialiser la démo », puis § 12.1, étapes 8 et 9 (1 minute) ; ou le raconter et passer. |
| Une vidéo grossesse ne se lit pas | « YouTube demande internet, et l'application le dit. » Montrer la fiche (sage-femme, source, thème) et passer. |
| Projecteur ou téléphone en panne | Lancer la vidéo de secours, commenter en direct. |
| En retard sur le minutage | Appliquer la règle « Si le temps manque » du § 14 ; ne jamais rogner la viabilité (§ 13, partie 5). |
| Trou de mémoire | Revenir à la phrase clé : « le bon service, au bon moment, pour chaque enfant », puis reprendre au tableau du § 13. |

## 18. Antisèche d'une ligne

**Problème** dispersé → **5 dimensions, un parcours relié de la grossesse à 6 ans** → **démo : Efua choisit sa structure (avis des parents), vidéos de sages-femmes, demande anonyme acceptée par la sage-femme, créneaux sans chevauchement, naissance, mairie qui accepte le dossier, orientation suivie, don de voix en éwé, déménagement, mode avion, *123#, impact par dimension** → **technique testée** → **viabilité par étapes, partenaires visés** → « le bon service, au bon moment, pour chaque enfant ».
