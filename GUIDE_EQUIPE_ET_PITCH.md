# NUNYA KIDS — Guide de l'équipe et kit de pitch

Mis à jour le 7 décembre 2026 (commit `38c1bdd` pour le code). Le [README](README.md) reste la référence complète : historique des versions, variables d'environnement, comptes, limites. Ce guide sert à **comprendre vite**, **lancer sans se tromper** et **pitcher sans paniquer**.

> Toutes les données de la démo sont **fictives**. NUNYA KIDS ne pose aucun diagnostic et ne remplace ni les carnets officiels ni les professionnels.

**Sommaire**

- Partie A — Comprendre le projet : 1 à 6
- Partie B — Installer, lancer, vérifier : 7 à 10
- Partie C — Kit de pitch anti-panique : 11 à 17

---

# Partie A — Comprendre le projet

## 1. En une minute

NUNYA KIDS suit l'enfant **de la grossesse à l'entrée au primaire (0–6 ans)**. Une seule application relie la famille et les huit acteurs de la petite enfance :

- les rendez-vous et les rappels discrets ;
- le suivi par une sage-femme, choisie près de chez soi ; chaque prise en charge est annoncée à la famille avec le nom de la personne ;
- le quartier et la commune (lieu de vie et de naissance), et le signalement d'un déménagement aux services qui suivent l'enfant ;
- la déclaration de naissance, du centre de santé jusqu'à la mairie (suivi, pas un acte officiel) ;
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
| Déménagement signalé aux services qui suivent l'enfant | — | Relais organisé entre structures, avec les professionnels |
| Vidéos gardées sur le téléphone (fichiers .mp4 / .webm) | Les 18 vidéos actuelles sont sur YouTube : elles demandent internet | Fichiers vidéo validés et hébergés par l'équipe |
| Mécanisme des voix éwé/kabyè (enregistrer, vérifier, publier) | — | **Les enregistrements eux-mêmes** : aucun n'est encore fait (voir § 5) |
| Collecte publique « Prêter ma voix » (§ 5) | En démo, les envois restent dans le navigateur | Hébergement du serveur pour une vraie collecte |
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
- **Reconnaissance vocale** : celle du navigateur (Chrome, Edge, Safari ; pas Firefox). Les **cartes questions** marchent partout, sans micro.

## 6. Où trouver quoi

| Sujet | Fichiers |
|---|---|
| Modèles, règles métier | `backend/core/models.py`, `services.py`, `views.py` |
| Suivi sage-femme, prise en charge, quartier, déménagement | `backend/core/services.py` (`take_charge`, `end_follow_up`, `report_move`), `views.py` (`PatientsView`, `PatientEndView`, `LocalitiesView`, action `move`), `tests_suivi.py` · `pages/famille/suivi.ts`, `pages/pro/patients.ts` |
| Référentiel des structures et des lieux (administration) | `StructureViewSet` et `StructureSerializer.validate` · `pages/admin/structures.ts` |
| Vidéos hors connexion | `frontend/src/app/shared/videos.ts`, `shared/video-cache.ts` |
| Synchronisation hors connexion | `backend/core/sync.py` · `frontend/src/app/core/offline/` |
| Voix éwé/kabyè, collecte publique | `backend/core/voices.py`, `collect.py` · `pages/voice-studio.ts`, `pages/contribute.ts`, `pages/admin/voices.ts`, `pages/admin/collect.ts`, `shared/recorder.ts` |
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
cd backend  && python manage.py test core                # 187 tests, environ 7 minutes
cd frontend && npm run test:assistant                    # 31 tests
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
| https://nunya-kids.vercel.app | **La plus récente** : suivi par la sage-femme, quartier, déménagement, vidéos hors connexion, « Prêter ma voix » | **Seul lien à donner** ; c'est celui de `NOTES_DEPOT.txt` |
| https://nunya-kids.netlify.app | Plus ancienne (avant la correction du micro) | Ne plus la donner ; mise à jour en attente de l'accès au compte Netlify |
| Dossier `demo-statique/` du dépôt | Identique à la démo Vercel | Copie hors ligne du site : `npx serve demo-statique` |

Après une mise à jour, un téléphone qui avait déjà ouvert le site peut afficher l'ancienne version **une fois** : recharger la page. La version du 7 décembre remet aussi les données de démo à zéro, avec les nouveaux exemples.

---

# Partie C — Kit de pitch anti-panique

## 11. Avant de monter (30 minutes avant)

- [ ] Téléphone chargé, **app installée** depuis https://nunya-kids.vercel.app (« Ajouter à l'écran d'accueil »), ouverte une fois **en ligne** pendant au moins 30 secondes.
- [ ] Menu → **« Réinitialiser la démo »** juste avant de passer.
- [ ] Le même lien ouvert sur l'ordinateur de secours, en navigation normale (pas privée).
- [ ] Vidéo de secours de 2 min 30 sur le téléphone **et** sur une clé USB.
- [ ] Ce guide imprimé, ouvert à la section 13.
- [ ] Respirer. La démo a été testée de bout en bout ; si un écran résiste, on passe au suivant (§ 15).

## 12. Déroulé en 5 minutes

| Temps | Partie | Quoi dire (l'essentiel) |
|---|---|---|
| 0:00–0:30 | **Accroche** | « Au Togo, un enfant peut manquer une consultation, une activité d'éveil ou un accompagnement simplement parce que l'information est dispersée. NUNYA KIDS — *nunya*, c'est “savoir” en éwé — fait que le bon service arrive au bon moment, pour chaque enfant. » |
| 0:30–1:30 | **Problème et solution** | « Les chiffres de l'UNICEF, profil Togo : 23 % des moins de cinq ans ont un retard de croissance, et seulement 20 % des enfants de 3 à 5 ans fréquentent un programme d'éducation de la petite enfance. » Puis : « Une seule application relie la famille, la sage-femme, le centre de santé, la mairie, le préscolaire, le service social et les agents communautaires. De la grossesse à 6 ans, même sans internet, en français, en éwé et en kabyè. » |
| 1:30–4:00 | **Démo** (§ 13) | Une seule histoire : la famille d'Efua. |
| 4:00–4:45 | **Viabilité et impact** | « Gratuit pour les familles. Déploiement par étapes : un district pilote, puis une région, avec la formation des agents communautaires. Partenariats visés : ministère, centres de santé, opérateurs, à valider. Données minimales, consentement, effacement à la demande, déclaration IPDCP préparée. » |
| 4:45–5:00 | **Conclusion** | « NUNYA KIDS ne remplace personne : il relie ceux qui existent déjà, pour qu'aucun enfant ne soit oublié. Merci. » |

Les chiffres sont affichés avec leurs sources sur la page d'accueil de l'application. Ne pas en citer d'autres.

## 13. Fil de démo (2 min 30)

Une seule histoire. Se connecter avec `#/connexion?compte=…` et le mot de passe `demo1234`.

1. **Efua, enceinte (20 s)**
   - Action : `efua` → tableau de bord de la grossesse → **Assistant** → carte *Rendez-vous de demain*.
   - À dire : « Efua ne lit pas forcément ; elle touche une image et l'assistant répond. »
2. **La sage-femme (20 s)**
   - Action : `sagefemme` → **Demandes** → DEM-004 → **« Accepter le suivi »** → **Mes patientes** → **Planifier**.
   - À dire : « La maman a choisi une maternité près de chez elle. La sage-femme accepte : la famille reçoit son nom, et la patiente entre dans sa liste. »
3. **La naissance (30 s)**
   - Action : `sante` → **Naissances** → n° **025** → déclarer et transmettre à la mairie.
   - À dire : « Le même dossier suit l'enfant depuis la grossesse. »
4. **La mairie (30 s)**
   - Action : `mairie` → dossier reçu → *Confirmer l'enregistrement*.
   - À dire : « La famille voit où en est la démarche. C'est un suivi, pas un acte officiel. »
5. **Les langues (30 s)**
   - Action : `akouvi` → **Assistant** → langue **Éwé**. Le message « pas encore enregistrées » apparaît : toucher **« Prêtez votre voix »**.
   - À dire : « En éwé et en kabyè, on refuse la voix de synthèse et la traduction automatique. Ce sont des voix humaines, collectées auprès de la communauté et validées par deux personnes. La page de collecte est prête ; les premiers enregistrements sont la prochaine étape. »
6. **Sans internet (30 s)**
   - Action : **« Simuler hors connexion »** (ou mode avion) → **Agenda** → *Je serai présent·e* → le compteur affiche 1 → **« Rétablir la connexion »** → l'action part, une seule fois.
7. **Pour finir (10 s)**
   - Action : **Téléphone simple (*123#)** chez `akouvi`, ou `admin` → **Indicateurs d'impact**.
   - À dire : « Les indicateurs sont calculés sur des données fictives. »

**Si le temps manque :** supprimer l'étape 4, puis la 2 ; jamais les étapes 5 et 6.

Ne pas faire « Signaler un déménagement » avec `efua` avant l'étape 3 : la démo reste cohérente, mais l'histoire se complique. Pour le montrer, utiliser `akouvi` (Menu → **Mon quartier et mon suivi**).

## 14. Questions probables du jury, réponses courtes

| Question | Réponse (15 secondes) |
|---|---|
| Les données sont-elles réelles ? | « Non. Toute la démo est fictive. Aucune donnée réelle d'enfant n'est collectée. » |
| Et la confidentialité des enfants ? | « Minimum de données : prénom et date de naissance. Un professionnel voit “Enfant n° 014 · 14 mois”, jamais le dossier. Accès par rôle vérifié par le serveur, journal des accès, consentement retirable, export et effacement. » |
| L'IA donne-t-elle des conseils médicaux ? | « Non. L'assistant répond avec des phrases fixes tirées de l'application. Au moindre signe d'alerte, il renvoie au centre de santé. L'IA générative est optionnelle, en mode serveur seulement, et désactivée par défaut. » |
| Vos voix éwé et kabyè sont-elles prêtes ? | « Le mécanisme oui, les enregistrements pas encore. Nous refusons la traduction automatique : nous collectons des voix humaines, validées par la communauté, puis écoutées par l'équipe avant publication. » |
| Et les familles sans smartphone ? | « Un service *123#, simulé ici, et les agents communautaires qui relaient les rappels de vive voix. Un service essentiel ne dépend jamais de l'application. » |
| Comment savoir qui suit l'enfant ? | « La famille choisit sa structure près de son quartier, ou l'indique. Dès qu'une sage-femme ou un service prend la démarche en charge, la famille reçoit un message avec son nom. Si elle déménage, les services sont prévenus et décident du relais. » |
| Vous localisez les familles ? | « Seulement le quartier et la commune, jamais d'adresse précise, et seuls les services qui suivent l'enfant les voient. Les communes de la démo sont fictives. » |
| Ça marche vraiment sans internet ? | « Oui : je peux vous le montrer en mode avion. Les actions attendent sur le téléphone et partent une seule fois au retour du réseau. » |
| Avez-vous des partenaires ? | « Ils sont visés, pas encore acquis : centres de santé, mairies, opérateurs. Aucun accès à un système sans accord formel. Nous commençons par un pilote limité. » |
| Combien ça coûte, qui paie ? | « Gratuit pour les familles. Les coûts : hébergement, SMS, maintenance. Le financement visé : public et bailleurs, à préciser dans notre document de viabilité. » |
| Pourquoi pas WhatsApp ou un carnet papier ? | « Nous ne remplaçons pas le carnet : nous relions les services entre eux, avec des rappels, des orientations suivies et une traçabilité que ni le papier ni une messagerie n'offrent. » |
| Est-ce solide techniquement ? | « Angular et Django, 187 tests automatiques de l'API et 31 de l'assistant, contrastes d'accessibilité vérifiés, réglages de production et Docker. » |
| Qui valide les contenus de santé ? | « Des professionnels de santé, avant tout pilote. Les contenus actuels sont des textes de démonstration, et l'app le dit. » |
| Et la mairie, c'est officiel ? | « Non. C'est le suivi de la démarche. L'acte d'état civil reste celui de la mairie. » |

**Question inconnue ?** « Bonne question. Ce point sera précisé pendant le pilote, avec les professionnels concernés. » Ne jamais inventer un chiffre, une date ou un partenaire.

## 15. Si quelque chose casse

| Problème | Réflexe |
|---|---|
| Pas de réseau dans la salle | Parfait : « Justement, l'application marche sans internet. » Continuer sur l'app installée. |
| Un écran charge mal | Recharger une fois. Sinon : « Je vous montre la suite » et passer à l'étape suivante. |
| Mauvais compte connecté | Menu → Déconnexion → `#/connexion?compte=…`. Garder le sourire, ça prend 10 secondes. |
| Données incohérentes après des essais | Menu → **« Réinitialiser la démo »**. |
| L'ancienne version s'affiche | Recharger la page (une mise à jour attend). |
| Le micro ne répond pas | Utiliser les **cartes questions** : « C'est fait pour ça, elles marchent partout. » |
| Projecteur ou téléphone en panne | Lancer la vidéo de secours, commenter en direct. |
| Trou de mémoire | Revenir à la phrase clé : « le bon service, au bon moment, pour chaque enfant », puis reprendre au tableau du § 12. |

## 16. Les mots justes

| Dire | Éviter |
|---|---|
| « visé », « à valider », « prévu pour le pilote » | « partenaire », « signé », « déjà déployé » |
| « données fictives » | « nos utilisateurs », « nos familles » |
| « suivi de la démarche à la mairie » | « acte de naissance délivré » |
| « renvoie vers le centre de santé » | « diagnostique », « conseille un traitement » |
| « voix humaines, à enregistrer » | « l'app parle éwé » (pas encore vrai) |
| « simulé » (SMS, USSD) | « envoyé par SMS » |

## 17. Antisèche d'une ligne

**Problème** dispersé → **un parcours relié de 0 à 6 ans** → **démo : Efua, sage-femme, naissance, mairie, éwé, mode avion** → **fictif, sans diagnostic, partenariats visés** → « le bon service, au bon moment, pour chaque enfant ».
