# NUNYA KIDS — Prototype fonctionnel

**Hack4Children 2026 · UNICEF Togo · Développement de la petite enfance**
*Un parcours coordonné pour qu'aucun enfant ne soit oublié.*

Projet porté par **NIKA Gnimdou Rène** et **AFOLA Koffi Pénuel**.

> Prototype de concours : **toutes les données sont fictives**. Aucune donnée réelle d'enfant n'est collectée.
> NUNYA KIDS n'est pas un outil de diagnostic médical et ne remplace ni les carnets de santé officiels ni les professionnels.

**Démo en ligne :** https://nunya-kids.vercel.app (mot de passe `demo1234`).

**Nouveau dans l'équipe ou avant la finale (mercredi 9 décembre 2026, 20 minutes + 10 minutes de questions) ?** Lisez d'abord [GUIDE_EQUIPE_ET_PITCH.md](GUIDE_EQUIPE_ET_PITCH.md) : architecture en bref, démarrage rapide, vérifications, état exact des liens en ligne, déroulé de la présentation et réponses aux questions du jury. Plan et tâches restantes : [docs/PLAN_FINALE.md](docs/PLAN_FINALE.md).

---

## 1. Ce que fait le prototype

Le prototype couvre l'ensemble du **« prototype minimum à présenter »** du dossier (§ 3.2) et va un peu au-delà.

| Écran prévu au dossier | Réalisé dans le prototype |
|---|---|
| Écran d'accueil et création d'un profil parent/enfant fictif | Page d'accueil (reprise de la maquette) + inscription famille avec **collecte minimale** (prénom, date de naissance) et **double consentement** (enregistrement / partage) |
| Tableau de bord des prochaines étapes | Prochaine étape, frise du parcours, rappels actifs, orientation en cours, conseils adaptés à l'âge |
| Fiche de suivi avec rendez-vous et rappels | Parcours complet (ajout, modification, « fait », suppression), rendez-vous à venir / à planifier / historique, **rappel discret la veille** (application ou SMS simulé) |
| Bibliothèque de conseils validés ou signalés comme démonstration | Filtres, recherche, lecture, **écoute audio** (synthèse vocale du téléphone), cache **hors connexion** |
| Espace professionnel avec orientations fictives et statut | Centre de santé (créer une orientation, fixer un rendez-vous), structure préscolaire et service social (**accuser réception → confirmer la prise en charge → clôturer**), agent communautaire (tâches, rappels à relayer), administration (comptes, rôles, journal d'accès, validation des contenus) |

### Ajouts de la version 1.1 (16 novembre 2026)

| Fonctionnalité | Ce qu'elle apporte | Lien avec le dossier |
|---|---|---|
| **Assistant vocal** (espace Parent → « Assistant vocal ») | Le parent pose sa question à voix haute ou par écrit : prochaine étape, rendez-vous, rappels, orientation et « où se rendre », date de vaccination fixée par le centre de santé, conseils de la bibliothèque. Réponse écrite **et** lue à voix haute, boutons Réécouter / Arrêter / Reformuler, questions suggérées. | § 2.3 « formats audio ou visuels », § 3.5 « audio » |
| **Réglages d'affichage** (bouton « Affichage » sur tous les écrans) | Thèmes clair, sombre, contraste élevé et confort ; taille du texte 100 à 150 % ; espacement du texte augmenté ; animations réduites. Réglages gardés sur l'appareil. | § 3.4 accessibilité mobile/PWA, § 3.5 langage simple et pictogrammes |
| **Comptes professionnels créés par l'administration** | L'admin crée un compte (rôle + structure cohérente) et reçoit un mot de passe provisoire affiché une seule fois ; il peut aussi créer une structure. Les professionnels ne peuvent pas s'inscrire eux-mêmes. | § 2.2-6, § 3.4 rôles et permissions |
| **Protection de la connexion** | Après 5 échecs pour un même identifiant, blocage de 15 minutes (réponse identique que le compte existe ou non) ; limitation du nombre de requêtes de connexion et d'inscription par adresse IP. En mode serveur : mots de passe courants refusés, connexions qui expirent, appareils à déconnecter à distance, téléphone vérifié par SMS, mot de passe oublié, code SMS pour les professionnels (l'envoi réel attend un fournisseur de SMS). | § 3.4 authentification, § 3.5 sécurisation |

**Ce que l'assistant ne fait pas, volontairement** (dossier § 2.5 et § 3.5 : « aucun conseil médical personnalisé automatisé ») :
- il n'utilise **aucun modèle de langage** (IA générative) ni aucune API payante : il **retrouve** des informations déjà présentes dans l'application et les formule avec des phrases fixes (`frontend/src/app/core/assistant/assistant-engine.ts`) ;
- il ne pose aucun diagnostic et n'invente aucune date ni aucun conseil : sans information validée, il le dit et renvoie vers le centre de santé ou l'agent communautaire ;
- si la question contient un **signe d'alerte** (fièvre, convulsions, difficulté à respirer, diarrhée, ne boit plus…), il répond **uniquement** de se rendre sans attendre dans un service de santé. Cette liste est **provisoire et doit être validée par des professionnels de santé** ;
- en mode serveur, la famille peut activer un **modèle de langage** (Groq, réglage `LLM_API_KEY`) pour les questions que l'application ne sait pas traiter. Il ne reçoit ni les prénoms connus ni le dossier de l'enfant ; signes d'alerte, rendez-vous et démarches gardent leurs réponses fixes ;
- la **reconnaissance de la voix** est celle du navigateur : Chrome, Edge et Safari la proposent (selon la version) ; Firefox, Brave et Opera non. Depuis la v3, l'assistant reste utilisable partout grâce aux **cartes questions** ; la saisie écrite et la lecture à voix haute fonctionnent dans tous les navigateurs. Prévu pour l'application finale : reconnaissance intégrée au téléphone (modèle Whisper open source, tous navigateurs, hors connexion, voix non transmise) ;
- il fonctionne en **français**. L'Éwé, le Kabyè, le Mina et le Tem sont affichés « en préparation » : les navigateurs ne savent pas encore reconnaître ces langues, et les traductions doivent être faites et validées par des locuteurs natifs.

**Accessibilité vérifiée** : contrastes WCAG 2.2 AA calculés pour les 4 thèmes (`npm run check:contrast`), information jamais portée par la seule couleur (libellés et coches, vérifié par simulation de protanopie, deutéranopie, tritanopie et achromatopsie), focus clavier visible, lien « Aller au contenu », messages d'erreur annoncés aux lecteurs d'écran, cibles tactiles d'au moins 44 px sur mobile. La bordure des champs, le bouton turquoise et le numéro des étapes à venir ont été foncés : ils n'atteignaient pas les seuils dans la version précédente.

### Version 2 (16 novembre 2026) : de la grossesse à la mairie

Les organisateurs ont autorisé à innover au-delà du cahier des charges. Tout ce qui existait est conservé ; la v2 ajoute :

| Fonctionnalité | Ce qu'elle apporte |
|---|---|
| **Rôles Sage-femme et Mairie** | Comptes `sagefemme` (maternité) et `mairie` (état civil), avec leur espace, leurs droits vérifiés par l'API et leur journalisation. |
| **Parcours dès la grossesse** | Inscription « Je suis enceinte » (mois ou date prévue). La sage-femme fixe les consultations prénatales. À la naissance, le **même dossier** devient celui de l'enfant (étape « Naissance », suite du parcours). |
| **Liaison centre de santé → mairie** | Le centre de santé déclare la naissance et transmet la fiche ; la mairie accuse réception, demande un complément, traite, confirme, clôture. La famille suit chaque étape. **Ce n'est pas un acte officiel d'état civil.** |
| **Mes événements à régulariser** | Un rendez-vous dont la date est passée sans confirmation devient « non confirmé », jamais « manqué ». La famille indique s'il a eu lieu, ou demande un nouveau rendez-vous, transmis à la structure qui l'avait fixé. |
| **Agenda enrichi** | Heure, lieu, importance ; « Je serai présent·e » ; « Demander un report ». |
| **Mon espace d'accompagnement** | Messagerie privée famille ↔ structure (maternité, centre de santé, mairie, service social, crèche…). La sage-femme ou le centre de santé peut ajouter un rendez-vous à l'agenda depuis la conversation. |
| **Nouveau tableau de bord** | Carte du parcours (grossesse ou enfant, progression calculée sur les étapes réelles), alertes par ordre d'importance, 6 services, prochains événements, accès à NUNYA. |
| **6 pages services** | Santé (consultations + suivi de la démarche de naissance), Vaccination (uniquement les dates fixées par le centre de santé ; *calendrier officiel à intégrer après validation*), Nutrition (grossesse / enfant, aliments locaux, contenus de démonstration), Services sociaux (demandes), Protection (informations + demande d'orientation vers le service social, **pas** un signalement officiel), Préscolaire (répertoire fictif de crèches et jardins d'enfants + demandes d'inscription). |
| **Mon univers d'éveil** | 3 histoires originales illustrées, lues à voix haute, filtres par âge et thème, rappel sur le temps d'écran. Aucune vidéo externe. |
| **Assistant NUNYA étendu** | « Quel est mon rendez-vous de demain ? » (et « oui » confirme la présence), « Où en est l'acte de naissance ? », « J'ai des nouveaux messages ? », « Qu'est-ce que je dois régulariser ? », conseils grossesse. Il ne répond **jamais** à la place des professionnels. Signes d'alerte de la grossesse ajoutés (liste provisoire à valider). |

Données de démonstration ajoutées : **Efua** (enceinte, 7e mois, conversation avec la maternité), **Kafui** (bébé Kossi né il y a 20 jours, dossier de naissance en attente d'un complément à la mairie), une séance nutrition passée non confirmée pour **Ama**, des demandes d'inscription et d'accompagnement.

### Version 3 (décembre 2026) : finale — hors connexion, 0–6 ans, éwé et kabyè

Préparée pour la finale à partir de la grille d'évaluation et de l'audit du 2 décembre (61 écrans, 10 comptes, mobile et ordinateur). Rien n'a été retiré ; la v3 ajoute ou corrige :

- **Fonctionnement sans internet, de bout en bout** : la démo en ligne est désormais une vraie PWA (service worker actif aussi en mode démo, polices intégrées, plus de Google Fonts). L'application s'ouvre et se parcourt en mode avion. Les actions faites hors connexion (confirmer sa présence, régulariser, écrire un message, faire avancer une orientation ou un dossier…) sont **gardées sur le téléphone** puis **envoyées une seule fois** au retour du réseau (`POST /api/sync/batch/`, identifiant unique `X-Client-Id`, file effacée à la déconnexion). Compteur « À synchroniser » dans l'en-tête, page dédiée, bouton **« Simuler hors connexion »** pour le jury. Si un professionnel a déplacé un rendez-vous entre-temps, sa décision l'emporte (refus 409 avec un message clair).
- **Assistant en éwé et en kabyè** : 10 **cartes questions** (dont « Mon enfant est malade », qui renvoie toujours au centre de santé) utilisables sans micro, dans tous les navigateurs. En éwé et en kabyè, les réponses sont des **phrases enregistrées par des locuteurs natifs** (33 phrases, `docs/PHRASES_ASSISTANT.csv`) : jamais de traduction automatique ni de voix de synthèse ; les dates restent écrites en grand. L'administration crée un lien (« Voix éwé et kabyè »), une personne qui parle la langue traduit et enregistre avec son téléphone, puis l'administration écoute et publie (`core/voices.py`). **Au 8 décembre, aucune phrase n'est encore enregistrée** : l'assistant l'indique, répond en français à l'écrit et propose de donner sa voix.
- **Don de voix depuis l'assistant** : quand la famille choisit l'éwé ou le kabyè, l'assistant propose de donner sa voix. Le micro ne s'affiche qu'après un accord explicite (18 ans ou plus, usage dans l'assistant ; entraînement d'une IA facultatif), valable pour une seule langue ; « Non merci » n'est plus proposé pendant la visite. Durée affichée (30 secondes au plus), réécoute, recommencer, phrase écrite facultative ; micro refusé ou absent : message clair et choix d'un audio du téléphone. Le son est gardé sur le téléphone (IndexedDB), envoyé dès que le réseau est là, une seule fois (identifiant d'envoi), puis écouté par l'administration avant de devenir un essai à publier (`VoiceGift`, `core/voices.py`).
- **« Prêter ma voix »** (`#/preter-ma-voix`, page publique sans compte, 18 ans ou plus) : chacun écrit des phrases en éwé ou en kabyè, lit à voix haute celles des autres et vérifie leurs envois. Un envoi est validé par deux avis favorables d'autres participants. Accord obligatoire pour l'assistant, accord facultatif et retirable pour l'entraînement d'une IA, effacement complet par le participant. L'administration (« Collecte des voix ») suit, retire, propose une voix validée à l'assistant et exporte les envois validés et consentis (`core/collect.py`).
- **Téléphone simple (*123#)** : simulation USSD pour les familles sans smartphone (prochain rendez-vous, acte de naissance, rappel par un agent communautaire) et aperçu du SMS de rappel. Aucun opérateur connecté.
- **Vie réelle des familles** : jumeaux et triplés déclarés en une fois, arrêt d'un suivi sans raison à donner (et reprise possible), deuxième parent invité par un code (mode serveur).
- **Indicateurs d'impact** (administration) : couverture des **5 dimensions de la petite enfance** (santé, nutrition, éducation préscolaire, protection, éveil), rendez-vous honorés, orientations confirmées et délai moyen, naissances transmises, inclusion. Données de démonstration, jamais nominatives.
- **Les 5 dimensions** (page d'accueil, `shared/dimensions.ts`) : chaque dimension est reliée aux domaines du développement qu'elle soutient (physique, cognitif, langage, socio-émotionnel), selon le cadre « Nurturing Care » (OMS, UNICEF, Banque mondiale, 2018). C'est un principe de conception : l'application ne mesure pas le développement d'un enfant.
- **Tranche 0–6 ans** : parcours type en 6 phases, étape « Préparer l'entrée au primaire ».
- **Droits du parent** : téléchargement de toutes les données d'un profil (export JSON), en plus de la suppression.
- **Corrections de l'audit** : plus aucune affirmation « contenus validés » sur les contenus de démonstration ; « d'Ama » et accords des pluriels ; données fictives cohérentes (aucun rendez-vous un dimanche, dossier de naissance d'Ama daté autour de sa naissance, grossesse de Kossi déclarée avant sa naissance, prénoms fictifs) ; journal d'accès en français et étalé sur la semaine ; tous les comptes de démo se connectent (rôle déduit de l'identifiant) ; tableaux des professionnels en cartes sur téléphone ; message d'alerte adapté (grossesse ou enfant) ; icône Vaccination ; page d'accueil mise à jour (8 acteurs, 3 langues, sources des chiffres).
- **Production** : réglages HTTPS/HSTS quand `DJANGO_DEBUG=0`, `Dockerfile` et `docker-compose.yml` (API + PostgreSQL).

### Ajouts du 8 décembre (soir) : villes, établissements, créneaux, mairie

> Ces ajouts sont testés (API et démo) et en ligne sur la démo Vercel depuis le 8 décembre au soir ; `demo-statique/` est reconstruit.

| Fonctionnalité | Ce qu'elle apporte |
|---|---|
| **Ville → Quartier → Commune** | Choix guidé du lieu de vie, du lieu de naissance, du déménagement et du lieu d'un nouveau profil (`shared/place-picker.ts`) : la ville filtre les quartiers ; un quartier situé dans une seule commune la donne directement. Les profils, les demandes et les structures portent la ville. Jamais d'adresse précise. |
| **Établissements de santé** (espace Parent) | Hôpitaux, cliniques, CMS et maternités, filtrés par ville, quartier, commune et type. Note moyenne et avis des parents : un avis par parent et par structure, note de 1 à 5, commentaire de 500 caractères au plus, refusé s'il contient un téléphone ou une adresse e-mail. Hors connexion, l'avis part au retour du réseau. L'auteur n'est jamais nommé (« Un parent ») et l'administration peut masquer un avis. |
| **Vidéos grossesse** (espace Parent) | 3 vidéos YouTube de sages-femmes, avec le titre, l'intervenante ou la source et le thème, filtrables par thème. Information générale : elles ne remplacent pas une consultation (signes d'urgence rappelés sur la page). Vidéos tournées en France, signalé sur la page. Sans réseau, un message l'explique. L'administration choisit le public de chaque vidéo (enfant ou grossesse). |
| **Demande de suivi anonyme jusqu'à l'acceptation** | La maternité reçoit une notification sans nom. Le nom, le contact, le message et le lieu ne s'affichent qu'à la sage-femme qui accepte. La famille reçoit alors un message avec son nom. |
| **Créneaux proposés automatiquement** | Quand la sage-femme planifie, l'application propose les prochains créneaux libres et pré-remplit le premier. Journée de 07:00 à 17:00, durée de 30 à 90 minutes, 15 minutes de battement entre deux rendez-vous, dimanche fermé. Un rendez-vous qui en chevauche un autre est refusé par le serveur, avec le prochain créneau libre (`core/scheduling.py`, même calcul dans `shared/scheduling.ts`). |
| **Mairie : dossier minimal jusqu'à l'acceptation** | La mairie reçoit une notification et ne voit que la référence. Les détails s'affichent quand un agent **accepte le dossier**. La famille lit « M. Koffi, état civil (démo) est en charge de votre dossier », statut « En cours de traitement », avec le rappel que ce suivi n'est pas un acte officiel d'état civil. |

Données de démonstration ajoutées : la sage-femme **Marie Mensah** et l'agent d'état civil **M. Koffi** (comptes `sagefemme` et `mairie`, noms fictifs), une maternité fictive à Kara, le dossier de naissance **NAI-003** (Yawo) à accepter, 4 avis fictifs. Les données de démo déjà gardées dans un navigateur sont remises à zéro à la première ouverture de cette version.

### Le parcours démontré de bout en bout

1. Le **centre de santé** crée une fiche d'orientation minimale pour l'enfant n° 014. L'application **vérifie le consentement du parent** ; sans lui, elle refuse.
2. La **famille** voit immédiatement l'orientation et sait **où se rendre**. Elle reçoit une notification discrète.
3. Le **service destinataire** accuse réception puis **confirme la prise en charge**.
4. Le **parcours de l'enfant** se met à jour automatiquement (étape « Fait »), et le centre de santé voit la confirmation.
5. Chaque consultation par un professionnel est **journalisée** (visible par l'administration).

### Garanties appliquées dans le code (dossier § 2.3 et § 3.5)

- **Minimisation** : aucun champ médical, aucun diagnostic. Un professionnel ne voit l'enfant que sous la forme « Enfant n° 014 · 14 mois ».
- **Accès par rôle**, vérifié côté serveur : chaque structure ne voit que les orientations qui la concernent.
- **Consentement** obligatoire avant toute orientation ou tout rendez-vous saisi par un professionnel ; il peut être retiré à tout moment.
- **Droit à la suppression** : le parent peut effacer un profil et tout ce qui s'y rattache.
- **Journal d'accès** de toutes les consultations et actions des professionnels.
- **Rappels discrets** : le message ne mentionne ni l'enfant, ni le motif, ni le lieu.
- Les **dates médicales ne sont jamais inventées** : consultations et vaccinations restent « à planifier » tant que le centre de santé ne les a pas fixées, et le parent ne peut pas modifier une date fixée par un professionnel.
- **Alternatives non numériques** : l'agent communautaire relaie les rappels aux familles sans smartphone.
- **Mobile d'abord (PWA)** : navigation basse sur téléphone, contenus consultables hors connexion, polices embarquées.

---

## 2. Architecture

```
nunya-kids/
├── backend/                 API Django 5.2 + Django REST Framework (Python)
│   ├── config/              réglages (PostgreSQL via DATABASE_URL), routes
│   └── core/
│       ├── models.py        Structure, User (rôle), Child, JourneyStep, Reminder,
│       │                    Content, Referral, CommunityTask, AccessLog
│       ├── services.py      règles métier : parcours par défaut, orientations, journal
│       ├── views.py         API par rôle + permissions
│       ├── sync.py          hors connexion : X-Client-Id (une action = un effet), /api/sync/batch/ et /changes/
│       ├── accounts.py      connexion, inscription, mot de passe, téléphone, appareils connectés
│       ├── sessions.py      clé de connexion par appareil, avec expiration
│       ├── sms.py           envoi de SMS (fournisseur interchangeable) et numéros togolais
│       ├── reminders.py     rappels par SMS, la veille du rendez-vous
│       ├── ussd.py          réponses USSD et passerelle pour un opérateur
│       ├── assistant.py     réponses de l'assistant par un modèle de langage (Groq)
│       ├── parsing.py       refus des requêtes mal formées
│       ├── privacy.py       copie et effacement des données, durées de conservation
│       ├── family.py        ce que chaque parent voit d'un profil (deuxième parent)
│       ├── impact.py        indicateurs d'impact (admin) et simulation USSD *123#
│       ├── tests.py         44 tests (rôles, consentement, isolement, orientations, grossesse → naissance → mairie, demandes, régularisation, messagerie, blocage de connexion)
│       ├── tests_v3.py      29 tests (données cohérentes, 0–6 ans, synchronisation, conflits, journal, kabyè, impact, USSD, export)
│       ├── tests_fiabilite.py 16 tests (numéros de profil, rappels, cloisonnement de l'administration)
│       ├── tests_comptes.py 33 tests (mots de passe, appareils, codes SMS, double vérification)
│       ├── tests_famille.py 28 tests (SMS, rappels automatiques, USSD, jumeaux, deuxième parent, arrêt d'un suivi)
│       ├── tests_donnees.py 17 tests (accord, copie, effacement et durée de conservation des données)
│       ├── tests_assistant.py 2 tests (accord, données envoyées au modèle de langage, réponses acceptées)
│       ├── voices.py        phrases en éwé et en kabyè : lien d'enregistrement, écoute, publication ; dons de voix des familles
│       ├── tests_voix.py    4 tests (accord, publication, lien expiré)
│       ├── tests_don_voix.py 6 tests (accord explicite, rejeu sans doublon, accès par rôle, écoute par l'administration, copie et effacement)
│       ├── tests_suivi.py   9 tests (suivi par une sage-femme, fin de suivi, localisation, déménagement, structures et lieux)
│       ├── scheduling.py    créneaux libres avec battement, sans chevauchement (planification de la sage-femme)
│       ├── tests_creneaux_avis.py 11 tests (créneaux, demande anonyme jusqu'à l'acceptation, dossier de mairie minimal, villes, avis, vidéos grossesse)
│       ├── collect.py       « Prêter ma voix » : collecte publique, validation par les participants, export
│       ├── tests_collecte.py 3 tests (accords, validation, export, effacement)
│       ├── tests_robustesse.py 2 tests (requêtes mal formées envoyées à toutes les adresses de l'API)
│       └── management/commands/ seed_demo (données fictives), send_reminders (rappels SMS), sms_test (SMS d'essai), purge_data (effacement automatique)
├── frontend/                Angular 22 (composants autonomes, signaux, PWA)
│   └── src/app/
│       ├── core/            services API et auth, intercepteurs, gardes de rôle, préférences d'affichage
│       │   ├── assistant/   moteur de l'assistant (sans IA générative), service vocal, voix éwé/kabyè enregistrées, dons de voix (IndexedDB)
│       │   ├── offline/     file d'attente hors connexion et intercepteur (identifiant d'action)
│       │   └── demo/        backend simulé pour la démo en ligne (mêmes règles)
│       ├── shared/          coquille, icônes, bibliothèque de conseils, composants UI
│       └── pages/           accueil, connexion, famille (tableau de bord, services, agenda,
│                            régularisation, éveil, assistant), messagerie, santé, sage-femme,
│                            naissances/mairie, demandes, préscolaire, social, agent, administration
│   ├── public/audio/        voix enregistrées éwé (ee) et kabyè (kbp) + textes.json
│   ├── tests/               36 tests de l'assistant, des voix locales et des créneaux (node --test)
│   └── scripts/             vérification des contrastes WCAG
├── demo-statique/           build prêt à héberger (mode démo, sans serveur, PWA hors connexion)
├── docs/                    plan de la finale, viabilité (VIABILITE.md), phrases de l'assistant à traduire, dossier IPDCP
└── docker-compose.yml       PostgreSQL 16 (développement) ; API en plus avec --profile pilote
```

**Deux modes d'exécution du même frontend :**

- **Mode API** (développement / pilote) : Angular ⇄ API Django ⇄ PostgreSQL.
- **Mode démo** (lien pour le jury) : un intercepteur HTTP sert les requêtes `/api/*` depuis le navigateur avec les **mêmes règles** que l'API Django et un jeu de données fictif. Aucun serveur n'est nécessaire et les données restent dans le navigateur du visiteur. Le bouton « Réinitialiser la démo » remet tout à zéro.

---

## 3. Lancer le prototype en local

### Prérequis
Python 3.11 ou plus récent, Node.js 20 ou plus récent, PostgreSQL 14 ou plus récent (ou Docker).

### Base de données
```bash
docker compose up -d          # ou créer à la main : base « nunya », utilisateur « nunya » / mot de passe « nunya »
```

### API Django
```bash
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows : .venv\Scripts\activate
pip install -r requirements.txt
export DATABASE_URL=postgres://nunya:nunya@localhost:5432/nunya   # Windows : set DATABASE_URL=...
python manage.py migrate
python manage.py seed_demo            # données fictives (--reset pour recharger)
python manage.py test core            # 204 tests
python manage.py assistant_test       # questions de core/assistant_questions.csv posées à la vraie IA (demande LLM_API_KEY)
python manage.py runserver 8000
```
Sans `DATABASE_URL`, l'API utilise SQLite, ce qui est pratique pour un essai rapide.
L'administration Django est disponible sur `http://localhost:8000/django-admin/` (compte `admin` / `demo1234`).

### Frontend Angular
```bash
cd frontend
npm install
npm start                                  # http://localhost:4200, branché sur l'API :8000
npx ng serve --configuration demo          # variante : mode démo, sans API
npx ng build --configuration demo          # build statique de démonstration → dist/nunya-kids/browser
npx ng build                               # build de production (API servie sous /api)
npm run test:assistant                     # 36 tests (assistant, voix éwé/kabyè, créneaux)
npm run check:contrast                     # contrastes WCAG 2.2 AA des 4 thèmes
```

### Variables d'environnement de l'API (toutes facultatives)

| Variable | Rôle | Par défaut |
|---|---|---|
| `DATABASE_URL` | Base PostgreSQL | SQLite local |
| `DJANGO_SECRET_KEY` | Clé secrète (obligatoire en production) | valeur de développement |
| `DJANGO_DEBUG` | `1` en développement, `0` en production | `1` |
| `DJANGO_ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS` | Domaines autorisés | localhost |
| `LOGIN_MAX_FAILURES` / `LOGIN_LOCK_SECONDS` | Blocage après échecs de connexion | `5` / `900` |
| `AUTH_THROTTLE_RATE` | Requêtes de connexion/inscription par IP | `20/min` |
| `DJANGO_NUM_PROXIES` | Nombre de proxys devant l'API (sinon la limite par IP se contourne) | `1` en production, `0` en développement |
| `SMS_BACKEND` | Classe d'envoi des SMS (`core/sms.py`) | terminal en développement, indisponible en production |
| `SMS_API_KEY` / `SMS_API_SECRET` / `SMS_SENDER` | Identifiants et nom d'expéditeur chez le fournisseur | vides / `NUNYA KIDS` |
| `SMS_DAILY_LIMIT` / `SMS_HOURS` | Plafond de SMS par jour, heures d'envoi des rappels | `1000` / `8-20` |
| `USSD_SECRET` | Ouvre `/api/ussd/<secret>/` à l'opérateur USSD | vide (fermé) |
| `LLM_API_KEY` / `LLM_URL` / `LLM_MODEL` | Modèle de langage de l'assistant (`core/assistant.py`) | vide (réponses habituelles) / Groq / `openai/gpt-oss-120b` |
| `DEMO_DATA` | `1` : conseils créés et indicateurs signalés comme fictifs | `1` en développement, `0` en production |
| `PRIVACY_CONTROLLER` / `PRIVACY_CONTACT` / `PRIVACY_HOSTING` | Responsable des données, contact et hébergeur, affichés aux familles | vides |
| `TWO_FACTOR` | Code SMS à la connexion des professionnels | actif en production dès que `SMS_BACKEND` est défini |
| `SESSION_PARENT_DAYS` / `SESSION_PRO_HOURS` | Déconnexion sans activité | `60` / `12` |
| `DJANGO_ADMIN_SITE` | Ouvre `/django-admin/` | `1` en développement, `0` en production |

En production, lancer une fois `python manage.py createcachetable` (déjà fait par le Dockerfile) et créer le premier compte d'administration avec `python manage.py createsuperuser`.

**Rappels par SMS** : `python manage.py send_reminders --loop` doit rester actif à côté de l'API (service `rappels` de `docker-compose.yml`). Pour essayer un fournisseur : `python manage.py sms_test 90000000`.

**Données personnelles** (loi n° 2019-014) : `python manage.py purge_data --loop` efface chaque jour les données arrivées à leur terme (service `conservation` de `docker-compose.yml`) ; `--dry-run` compte sans rien effacer. `python manage.py check --deploy` signale les informations obligatoires manquantes. Dossier à compléter pour l'IPDCP : `docs/DOSSIER_IPDCP.md`.

Aucune clé d'API externe n'est nécessaire : l'assistant vocal utilise la reconnaissance et la synthèse vocales du navigateur.

### Comptes de démonstration (mot de passe commun : `demo1234`)

| Rôle | Identifiant | Ce qu'on peut tester |
|---|---|---|
| Parent | `akouvi` | Parcours d'Ama (14 mois), événement à régulariser, agenda, services, univers d'éveil, assistant, **don de voix** (Assistant → Éwé ou Kabyè), **établissements de santé** (filtres, avis) |
| Maman enceinte | `efua` | Suivi de grossesse (7e mois), messages avec la maternité, « Mon bébé est né », **vidéos grossesse** |
| Parent (nouveau-né) | `kafui` | Kossi (20 jours), démarche de naissance en attente d'un complément |
| Sage-femme | `sagefemme` | Marie Mensah (fictive) : messages des mamans, fixer un rendez-vous prénatal (n° **025**), demande anonyme **DEM-004** à accepter, créneaux proposés dans « Mes patientes » → Planifier |
| Centre de santé | `sante` | Orientations (n° **014**), rendez-vous (n° **007**), **naissances** (n° **025**), demandes, messages |
| Mairie | `mairie` | M. Koffi (fictif) : dossiers de naissance ; **NAI-003** à accepter (détails masqués avant), demander un complément, confirmer, clôturer |
| Service de nutrition | `nutrition` (rôle Centre de santé) | Demandes de nouveau rendez-vous (régularisation d'Akouvi) |
| Agent communautaire | `agent` | Tâches du jour, rappels à relayer, contenus audio |
| Structure préscolaire | `prescolaire` | Confirmer l'accueil des enfants orientés |
| Crèche | `creche` (rôle Préscolaire) | Demandes d'inscription |
| Service social | `social` | Orientations, demandes des familles, messages, règles de partage |
| Administration | `admin` | Utilisateurs, rôles, journal d'accès, validation des contenus, **indicateurs d'impact**, voix éwé et kabyè (dons des familles), structures et lieux (avec la ville), modération des avis, public des vidéos |

L'écran de connexion remplit automatiquement l'identifiant quand on choisit un rôle (« Parent », « Maman enceinte », « Nouveau-né », « Sage-femme », « Mairie », « Crèche »…). Le lien `#/connexion?compte=efua` présélectionne un compte (tous les identifiants ci-dessus fonctionnent). Le rôle est déduit du compte.

---

## 4. Scénario de démonstration

### Scénario de la finale (mercredi 9 décembre 2026 : 20 minutes de présentation + 10 minutes de questions)

Le déroulé minuté, le fil de démo de 10 minutes, la répartition des questions et les réponses courtes sont dans [GUIDE_EQUIPE_ET_PITCH.md](GUIDE_EQUIPE_ET_PITCH.md) (Partie C). En résumé :

| Temps | Partie | Critère surtout visé |
|---|---|---|
| 0:00–1:30 | Problème, chiffres sourcés de l'accueil | A |
| 1:30–3:30 | Solution et **5 dimensions** (santé, nutrition, préscolaire, protection, éveil) reliées aux domaines du développement | A |
| 3:30–13:30 | Démo en 10 étapes : structure de suivi, établissements et avis, vidéos grossesse et assistant, demande anonyme acceptée par la sage-femme, créneaux sans chevauchement, naissance et mairie, orientation suivie, don de voix en éwé, déménagement, mode avion et *123#, impact par dimension | A, B, C |
| 13:30–16:00 | Faisabilité : architecture, tests, hors connexion, téléphone / tablette / ordinateur | C |
| 16:00–19:00 | Viabilité : coûts par poste, financements visés, étapes, réplication, pérennité ([docs/VIABILITE.md](docs/VIABILITE.md)) | D |
| 19:00–20:00 | Conclusion et demande d'accompagnement | E |

### Préparer les téléphones de la démo

La veille au soir ou le matin, **en ligne**, environ 10 minutes par téléphone, **dans cet ordre**. Le détail et les contrôles de dernière minute sont dans [GUIDE_EQUIPE_ET_PITCH.md](GUIDE_EQUIPE_ET_PITCH.md), § 12.

| # | Étape | Pourquoi |
|---|---|---|
| 1 | Android avec Chrome, chargé ; **jamais en navigation privée** | La navigation privée refuse de garder la vidéo et les données ; la lecture de la vidéo WebM n'a pas été vérifiée sur iPhone |
| 2 | Ouvrir https://nunya-kids.vercel.app → « Ajouter à l'écran d'accueil » → ouvrir l'app et la laisser **en ligne 30 secondes** | L'application se télécharge pour marcher sans internet |
| 3 | `efua` : le menu montre « Établissements de santé » et « Vidéos grossesse » | Vérifie que la dernière version est chargée ; sinon fermer et rouvrir l'app en ligne |
| 4 | `akouvi` → Assistant → Éwé → accord → **autoriser le micro** → enregistrer 2 secondes | Le navigateur ne redemandera pas l'autorisation devant le jury |
| 5 | `akouvi` → Univers d'éveil → « Les girafes au zoo » → **« Garder sans internet »** → badge « Sans internet » | Seule vidéo en fichier (5,5 Mo) ; les autres sont sur YouTube |
| 6 | Mode avion → fermer puis rouvrir l'app → la vidéo des girafes se lit → réseau rétabli | Essai réel du hors connexion |
| 7 | Menu → **« Réinitialiser la démo »** | Efface les essais : DEM-004 et NAI-003 redeviennent anonymes ; la vidéo gardée reste |
| 8 | `akouvi` → Mon quartier et mon suivi → Lomé / Tokoin → Enregistrer → « Mon enfant y est déjà suivi » (Maternité du centre de santé) | Fait apparaître « Signaler un déménagement » pour la démo |
| 9 | Déconnexion, puis connexion avec `efua` | Point de départ du fil de démo |

Ensuite, plus aucune répétition sur ce téléphone. Après une répétition, il faut refaire les étapes 7 à 9. L'ordinateur de secours se prépare de la même façon (étapes 2 à 9), sans installation.

### Scénario v2 détaillé (environ 6 minutes)

1. **Maman enceinte** (`efua`) : carte « 7e mois de grossesse », services, conseils grossesse ; **Messages** → répondre à la maternité.
2. **Sage-femme** : **Messages** → conversation d'Efua → *Fixer un rendez-vous* demain à 9 h. Le rendez-vous s'ajoute à l'agenda de la maman avec un rappel.
3. **Efua** → **Assistant NUNYA** → « Quel est mon rendez-vous de demain ? » → *Oui, je confirme* : l'agenda affiche « Présence confirmée ».
4. **Centre de santé** → **Naissances** → n° **025**, date du jour, prénom, mairie → la fiche est transmise.
5. **Efua** : le profil est devenu celui de l'enfant ; **Santé** montre l'avancement de la démarche.
6. **Mairie** : le nouveau dossier n'affiche que sa référence → *Accepter le dossier* (les détails s'affichent, la famille voit le nom de l'agent et « En cours de traitement ») → *Demander un complément* ou *Confirmer l'enregistrement* ; pour Kossi (NAI-002) : *Reprendre le traitement* puis *Confirmer l'enregistrement*.
7. **Parent** (`akouvi`) : alerte « rendez-vous non confirmé » → **À régulariser** → *Je veux un nouveau rendez-vous* ; **Vaccination**, **Préscolaire** (demande d'inscription), **Univers d'éveil** (histoire lue à voix haute).
8. **Service de nutrition** (`nutrition`) → **Demandes** : la demande de nouveau rendez-vous est arrivée.

### Scénario v1 (orientations, toujours disponible)


1. **Accueil** → « Voir l'application » → rôle **Parent** → *Se connecter*. Montrer la prochaine étape (vaccination dans 6 jours, fixée par le centre de santé), la frise, l'orientation en cours et « où se rendre ».
2. **Agenda** → *Nouveau rendez-vous* (atelier d'éveil dans 4 jours). Un rappel discret est programmé automatiquement ; montrer le texte du SMS dans **Rappels**.
3. **Confidentialité** : ce que l'application enregistre (prénom et date de naissance seulement), le consentement modifiable, la suppression du profil.
4. Déconnexion → **Centre de santé** → créer une orientation pour l'enfant **014** vers le *Service social*. Le professionnel ne voit que « Enfant n° 014 · 14 mois ».
5. Déconnexion → **Service social** → *Accuser réception* puis *Confirmer la prise en charge*.
6. Retour **Parent** → **Orientations** : la fiche est confirmée et le parcours est à jour.
7. **Administration** → **Journal d'accès** : chaque action des professionnels est tracée. Valider un contenu en attente.
8. Bonus : retirer le consentement côté parent puis retenter l'orientation côté santé ; l'application refuse.
9. **Assistant NUNYA** (Parent → Assistant NUNYA) : appuyer sur le micro et demander « Quelle est la prochaine étape ? », puis « Quelles activités d'éveil pour mon enfant ? ». Écrire ensuite « mon bébé a de la fièvre » : l'assistant renvoie immédiatement vers le centre de santé, sans autre conseil.
10. **Affichage** : bouton en haut à droite, passer en contraste élevé puis en texte 150 %.
11. **Administration** → « Nouveau compte professionnel » : créer un compte Centre de santé, puis se connecter avec le mot de passe provisoire affiché.
12. Sur téléphone : la navigation passe en barre basse, et la bibliothèque de conseils reste lisible hors connexion.

---

## 5. Héberger la démo (lien HTTPS)

Le dossier `demo-statique/` est un site statique autonome (mode démo). Il peut être publié tel quel :

- **Netlify** : app.netlify.com → *Add new site* → *Deploy manually* → glisser-déposer le dossier `demo-statique`.
- **Vercel** : `npx vercel deploy demo-statique --prod`.
- **GitHub Pages** : pousser le contenu de `demo-statique` sur une branche `gh-pages`.

Le routage utilise `#/…`, donc aucune règle de réécriture n'est nécessaire.
Le fichier `_headers` (Netlify) empêche la mise en cache de `ngsw-worker.js` et `ngsw.json` : une nouvelle version est détectée et l'application propose « Mettre à jour ». Après une première visite en ligne, la démo s'ouvre en mode avion.
⚠️ Les fichiers utilisent des modules JavaScript : ouvrir `index.html` par double-clic (`file://`) ne fonctionne pas. Il faut un serveur, par exemple `npx serve demo-statique` ou `python -m http.server` dans le dossier.

---

## 6. Limites assumées du prototype

- Les **SMS** sont simulés dans la démo. En mode serveur, l'envoi est prêt pour deux fournisseurs togolais, d'après leur documentation : il n'a pas encore été essayé avec un vrai compte (dossier § 2.2).
- Les **contenus** sont des textes de démonstration rédigés par l'équipe. Ils devront être écrits ou validés par des professionnels de santé avant tout pilote.
- Les **fiches de conseils en éwé et en kabyè** sont signalées « à valider » : elles seront traduites par des locuteurs natifs et ne sont pas improvisées dans le prototype.
- La **lecture audio en français** utilise la synthèse vocale du téléphone ; en **éwé et en kabyè**, seules des voix humaines enregistrées sont lues (tant qu'un audio n'est pas publié, le texte est affiché sans voix). Les traductions sont des traductions de démonstration, à valider par des locuteurs natifs et des professionnels.
- La **synchronisation hors connexion** est réalisée (file d'attente, identifiant d'action, rejeu sans doublon, conflits). En mode démo, la « base serveur » est celle du navigateur : l'action est appliquée tout de suite et la file montre ce qui partirait vers le serveur. Les données déjà consultées restent lisibles hors connexion ; une première connexion demande le réseau en mode serveur.
- Le **service USSD** est simulé : aucun opérateur n'est connecté. La passerelle du serveur suit un format courant (`CON` / `END`), à adapter à l'opérateur choisi.
- Le **deuxième parent** demande deux comptes réels : cette fonction n'existe donc qu'en mode serveur, pas dans la démo.
- Les **indicateurs d'impact** sont calculés sur les données fictives : ce ne sont pas des résultats.
- Aucune **interconnexion** avec un système institutionnel n'est réalisée : elle nécessite un accord formel (dossier § 3.6).
- La **reconnaissance vocale** dépend du navigateur : Chrome, Edge et Safari la proposent (selon la version), en envoyant l'audio au service de leur fournisseur pour le transcrire (l'écran de l'assistant l'indique) ; Firefox, Brave et Opera non : les cartes questions et la saisie écrite prennent alors le relais. Elle demande une connexion Internet ; la recherche des réponses, elle, fonctionne hors connexion.
- La **liste des signes d'alerte** de l'assistant est provisoire et doit être validée par des professionnels de santé avant tout pilote.
- La **liaison avec la mairie** est une démonstration : elle ne produit aucun acte officiel et ne se connecte à aucun registre d'état civil.
- Le **répertoire préscolaire** et les structures sont fictifs ; la liste réelle sera établie avec les autorités et les partenaires.
- La **demande d'orientation « Protection »** n'est pas un signalement officiel ; les numéros d'urgence officiels seront intégrés après validation.
- La **messagerie** n'envoie pas de notification push : la famille voit un rappel discret dans l'application.
- Le **calendrier vaccinal** n'est pas codé dans l'application : les dates sont saisies par le centre de santé selon le calendrier officiel.
- Le **don de voix** demande un navigateur qui autorise le micro (site en HTTPS). Dans la démo, la voix reste dans le navigateur. Chaque don doit être écouté par une personne qui parle la langue avant publication ; aucun fichier d'entraînement d'IA n'est préparé à partir de ces dons.
- Les **vidéos** : seuls les fichiers vidéo (.mp4, .webm) peuvent être gardés sur le téléphone, dans la limite de place du navigateur. La démo contient une vidéo en fichier, « Les girafes au zoo » (52 s, sans paroles ; Uusijani, Wikimedia Commons, licence CC0), servie par Wikimedia ; elle est au format WebM (lecture sur iPhone à vérifier). Les vidéos YouTube, dont les vidéos grossesse, demandent toujours internet. Les 3 vidéos grossesse ont été tournées en France ; ce sont des informations générales, pas des conseils personnalisés.
- Les **créneaux** utilisent des horaires fixes (07:00–17:00, 15 minutes de battement, dimanche fermé), pas encore réglables pour chaque sage-femme. En mode serveur, la liste des créneaux demande le réseau ; un rendez-vous fixé hors connexion est revérifié à l'envoi.
- Les **avis** sur les établissements sont fictifs dans la démo. Le refus des téléphones et adresses e-mail dans les commentaires est un contrôle simple : l'administration garde la modération.
- Les **villes, quartiers, communes et établissements** de la démo sont fictifs, sauf les noms de villes.

## 7. Pistes pour la suite (pilote)

Viabilité, coûts par poste, financements visés, déploiement par étapes, réplication et pérennité : [docs/VIABILITE.md](docs/VIABILITE.md).

Envoi SMS et service USSD réels via un opérateur (accord à conclure), export anonymisé et agrégé des indicateurs par district (dossier § 4.2), fiches de conseils traduites et enregistrées en éwé, kabyè, mina et tem, reconnaissance vocale des langues locales à évaluer sur le terrain, tests utilisateurs avec un petit groupe volontaire.
