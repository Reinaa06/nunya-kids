# NUNYA KIDS — Bilan complet, guide de tests et trame du document final

État au 8 décembre 2026 au soir · commit `b88fce9` · démo : https://nunya-kids.vercel.app (mot de passe `demo1234`).

**Comment ce bilan a été établi :**
- lecture du code ;
- historique Git : 23 commits du 3 au 8 décembre ;
- tests automatisés relancés ;
- parcours automatisés rejoués **sur le site en ligne** :
  - les 6 étapes des nouveautés ;
  - la demande de suivi d'un parent jusqu'à la sage-femme ;
  - 17 écrans à 390 px.

Rien n'est cité ici sans exister dans le code.

**Légende des statuts**

| Statut | Sens |
|---|---|
| **Vérifié** | Dans le code, couvert par des tests et/ou rejoué sur la démo en ligne |
| **Partiel / démo** | Fonctionne, mais simulé, fictif ou incomplet par rapport à la demande |
| **À faire / à vérifier** | Pas fait, ou jamais vérifié sur un vrai appareil |

---

## 0. À corriger ou à savoir avant la démo (trouvé pendant ce bilan)

| # | Écart constaté | Effet pendant la démo | Correction possible |
|---|---|---|---|
| 1 | **Aucune vidéo d'éveil n'est un fichier** : les 15 vidéos de la démo sont sur YouTube. Le bouton « Garder sans internet » n'apparaît donc sur aucune (vérifié en ligne). | Le guide (§ 12 et étape 9) demande de montrer une vidéo gardée en mode avion : **impossible tel quel**. | (a) Ajouter aux données de démo une vidéo en fichier .mp4 libre de droits, hébergée sur un site qui autorise la lecture depuis un autre domaine (CORS). (b) Ou retirer ce geste du fil et dire : « le mécanisme est prêt ; nos vidéos actuelles sont sur YouTube, qui demande internet ». Une vidéo ajoutée à la main par l'admin disparaît avec « Réinitialiser la démo ». |
| 2 | **Ama (`akouvi`) n'a pas de lieu de vie** après « Réinitialiser la démo ». Le bouton « Signaler un déménagement » n'apparaît qu'une fois le lieu enregistré (vérifié en ligne). | Étape 8 du guide et étape 6 de NOTES_DEPOT : le bouton manque. | Enregistrer d'abord Lomé / Tokoin (15 s), ou donner un lieu à Ama dans les données de démo. Pour que des services soient **prévenus**, il faut aussi une structure de suivi (« Mon enfant y est déjà suivi »). |
| 3 | « Accepter le suivi » ouvre une **confirmation « Valider »**. | Le guide et NOTES_DEPOT ne la mentionnent pas. | Ajouter « → Valider » au texte. |
| 4 | Dans la démo, **seule la « Maternité du centre de santé (démo) » a un compte sage-femme**. | Une demande de suivi envoyée à une autre structure (clinique Espoir, CMS de Kara…) n'arrive chez personne. | En démo, toujours viser cette maternité. |
| 5 | `akouvi` n'a que « Mon enfant y est déjà suivi », jamais « Demander un suivi ». | Pour tester une demande de suivi, utiliser `kafui` (vérifié en ligne). | — |
| 6 | Le guide (§ 2) parle de « 18 vidéos » : la démo en compte 15. | Aucun. | Corriger le chiffre. |

**Corrigé le 8 décembre au soir** dans le guide, NOTES_DEPOT.txt, le README et le plan de la finale :
- Écarts 2 à 6 : le guide et les notes décrivent maintenant le bon geste.
- Écart 1 : le fil de démo ne promet plus de vidéo lue en mode avion ; il montre le message « demande internet ».

**Écart 1 résolu** (8 décembre au soir) : la démo contient maintenant une vidéo d'éveil en fichier, « Les girafes au zoo » (52 s, sans paroles ; Uusijani, Wikimedia Commons, licence CC0). Vérifié en ligne : « Garder sans internet », puis lecture en mode avion. Le guide et les notes montrent de nouveau ce geste.

---

# PARTIE 1 — Inventaire de ce qui est réalisé

## 1.1 Design et expérience utilisateur

| Élément | Ce qui existe dans le code | Statut |
|---|---|---|
| Refonte visuelle (4 décembre) | Nouvelle interface Angular, composants partagés (`shared/ui.ts`), icônes, page d'accueil v3 (8 acteurs, parcours de la grossesse à l'état civil, chiffres sourcés UNICEF Data) | Vérifié |
| Mobile d'abord | Barre de navigation basse sur téléphone ; tableaux professionnels en **cartes sous 640 px** ; contrôle à **390 px** de 17 écrans, dont les nouveaux, sur le site en ligne : aucun débordement de page | Vérifié |
| Accessibilité | Contrastes WCAG 2.2 AA calculés pour **4 thèmes** (clair, sombre, contraste élevé, confort) par `npm run check:contrast` ; texte de 100 à 150 % ; espacement augmenté ; animations réduites ; focus visible ; lien « Aller au contenu » ; cibles tactiles ≥ 44 px ; information jamais portée par la seule couleur | Vérifié (calcul automatique) ; **audit Lighthouse non fait** |
| Langage | Français simple, sans mot anglais, accords corrigés (« d'Ama », pluriels) | Vérifié |
| Mentions | Bandeau « Données fictives » ; « (démo) » sur les noms ; aucune affirmation « contenus validés » | Vérifié |

## 1.2 Fonctionnalités métiers et parcours

| Élément | Ce qui existe dans le code | Statut |
|---|---|---|
| **Parcours 0–6 ans** | Grossesse (mois ou date prévue) → naissance (le même dossier devient celui de l'enfant) → parcours type en 6 phases jusqu'à « Préparer l'entrée au primaire » ; jumeaux et triplés | Vérifié |
| Agenda et rappels | Rendez-vous avec heure, lieu, importance ; « Je serai présent·e », « Demander un report » ; rappel discret la veille (sans prénom ni motif) ; événements « à régulariser » (jamais « manqué ») | Vérifié ; SMS simulés |
| **Ville → Quartier → Commune** | Sélecteur guidé (`shared/place-picker.ts`) : la ville filtre les quartiers, et un quartier situé dans une seule commune la donne directement. Il sert pour le lieu de vie, le lieu de naissance, le déménagement et un nouveau profil. Ville portée par les profils, les demandes et les structures. Jamais d'adresse. | Vérifié |
| Lieu de naissance | Commune de naissance, reconnue à partir de la structure qui déclare la naissance, ou indiquée par le parent | Vérifié |
| **Signalement de déménagement** | Nouveau lieu → les services qui suivent l'enfant sont **prévenus** (historique « Prévenus : … ») et décident du relais | Vérifié (voir écart 2) |
| **Hôpitaux, cliniques, CMS** | Page « Établissements de santé » : filtres ville / quartier / commune / type ; dans « Mon quartier et mon suivi », groupes « Dans votre quartier / commune / ville / Ailleurs » | Vérifié ; établissements **fictifs** |
| Choix de la structure de suivi | « Demander un suivi » (structures avec sage-femme) ou « J'y suis déjà suivie / Mon enfant y est déjà suivi » ; « Ma structure n'est pas dans la liste » | Vérifié |
| **Notes et avis** | Un avis par parent et par structure, note de 1 à 5, commentaire de 500 caractères au plus, numéros et e-mails refusés, auteur affiché « Un parent », envoi au retour du réseau, masquage par l'administration, inclus dans l'export des données | Vérifié ; avis **fictifs** ; détection des données personnelles = contrôle simple |
| **Suivi par une sage-femme** | La demande arrive **anonyme** (notification « Un parent a envoyé une demande de suivi… ») → seule une sage-femme peut accepter (confirmation « Valider ») → identité, lieu et message révélés → message au parent : « … prise en charge par Marie Mensah… » → la patiente apparaît dans **Mes patientes** → fin de suivi avec relais | Vérifié en ligne de bout en bout (DEM-004 et une nouvelle demande de `kafui`) |
| **Planification automatique** | Créneaux libres : journée 07:00–17:00, durée de 30 à 90 min, **15 min de battement**, dimanche fermé, au plus 6 propositions sur 14 jours, le premier pré-rempli. Un chevauchement est refusé par le serveur avec le prochain créneau libre. Exemple testé : occupé 06:00–07:00 → premier créneau 07:15–08:15. | Vérifié (11 tests API + 5 tests frontend + en ligne) ; horaires **fixes**, pas réglables par sage-femme |
| **Mairie** | Naissance déclarée par le centre de santé → la mairie ne voit que la référence (« Détails visibles après acceptation… ») → **« Accepter le dossier »** → détails révélés, « Dossier suivi par M. Koffi » → statut **« En cours de traitement »** → message au parent avec le nom et le rappel « pas un acte officiel » → complément, confirmation, clôture | Vérifié en ligne ; **pas un acte officiel**, aucun registre connecté |
| **Autres institutions** (service social, crèche, préscolaire) | Demandes : « Accuser réception » → « Prendre en charge » → statut **« En cours »** et message au parent avec le nom de la personne → « Marquer traitée » → « Clôturer ». Orientations : le professionnel ne voit que « Enfant n° 014 · 14 mois » | **Partiel** : nom et « En cours » **oui** ; **pas** de masquage des détails avant acceptation (réservé au suivi sage-femme et à la mairie) |
| Orientations entre structures | Consentement du parent vérifié avant toute orientation, retirable ; accusé de réception, prise en charge, clôture ; parcours mis à jour | Vérifié |
| Protection | Informations + demande d'orientation vers le service social | Vérifié ; **pas un signalement officiel** |
| Messagerie | Conversations famille ↔ structure ; la sage-femme ajoute un rendez-vous depuis la conversation | Vérifié ; pas de notification push |
| Deuxième parent | Invitation par code | Mode serveur seulement |
| Administration | Comptes pros (mot de passe provisoire), rôles, journal d'accès en français, validation des contenus, structures et lieux (avec ville), modération des avis, vidéos (public enfant ou grossesse), voix, collecte, indicateurs d'impact | Vérifié |
| Indicateurs d'impact | 5 dimensions (santé, nutrition, préscolaire, protection, éveil), rendez-vous honorés, orientations et délai, naissances transmises, inclusion | Vérifié ; calculés sur **données fictives** |

## 1.3 Inclusion, langues locales et médias

| Élément | Ce qui existe dans le code | Statut |
|---|---|---|
| Assistant NUNYA | Phrases fixes tirées de l'application, 10 cartes questions (sans savoir lire, sans micro), signe d'alerte → centre de santé uniquement, réponse lue en français | Vérifié |
| **Éwé et kabyè** | Choix de la langue, cartes avec pictogrammes, dates en grand. Mécanisme complet d'enregistrement, d'écoute et de publication de voix humaines (`core/voices.py`) | **Partiel** : **aucune phrase traduite ni enregistrée** (`public/audio/ee/textes.json` et `kbp/textes.json` sont vides). L'assistant le dit et répond en français à l'écrit. Fiches de conseils éwé et kabyè = textes « en cours de traduction ». |
| **Don de voix** | Clic sur Éwé ou Kabyè → proposition → accord explicite (18 ans ou plus, usage dans l'assistant ; IA facultative) → **micro affiché seulement après l'accord** → 30 s au plus, réécoute, recommencer → gardé sur le téléphone (IndexedDB) → envoyé une seule fois au retour du réseau → écouté par l'administration avant publication ; copie et effacement avec le compte | Vérifié ; en démo, la voix reste dans le navigateur |
| « Prêter ma voix » | Page publique de collecte, validation par deux avis d'autres participants, export des envois consentis | Vérifié ; en démo, reste dans le navigateur |
| SMS / USSD *123# | Écran « Téléphone simple » (prochain rendez-vous, acte de naissance, rappel par un agent) et aperçu du SMS | **Simulé** ; envoi réel codé pour deux fournisseurs togolais, jamais essayé avec un compte |
| **Vidéos d'enfants hors connexion** | « Garder sans internet » pour une vidéo en fichier (.mp4 / .webm), rangée à part (`shared/video-cache.ts`), messages « pas encore téléchargée » | Vérifié en ligne avec « Les girafes au zoo » (52 s, sans paroles ; Uusijani, Wikimedia Commons, licence CC0) ; les 15 autres vidéos sont sur YouTube ; format WebM, lecture sur iPhone à vérifier |
| **Vidéos grossesse** | 3 vidéos YouTube de sages-femmes, vérifiées le 8 décembre, avec titre, intervenante ou source et thème ; filtres par thème ; avertissement « ne remplacent pas une consultation » + signes d'urgence ; message clair hors connexion | Vérifié ; vidéos **tournées en France** ; YouTube demande internet |
| Assistant IA générative (Groq) | Facultatif, activé par la famille, prénoms et numéros retirés avant envoi | Mode serveur seulement, absent de la démo |

## 1.4 Architecture technique, hors connexion et qualité

| Élément | Ce qui existe dans le code | Statut |
|---|---|---|
| Frontend | Angular 22 : composants autonomes, signaux, PWA installable | Vérifié |
| Backend | Django 5.2 + DRF ; modules `accounts`, `sessions`, `sms`, `reminders`, `ussd`, `assistant`, `privacy`, `family`, `impact`, `voices`, `collect`, `sync`, `scheduling` ; 15 migrations | Vérifié |
| Deux modes | Mode API (Django + PostgreSQL ou SQLite) et mode démo sans serveur (`demo-db.ts`, mêmes règles) | Vérifié ; parité maintenue |
| Service worker | Application ouverte en mode avion après une visite en ligne ; données déjà vues lisibles | Vérifié en navigateur automatisé ; **pas sur un vrai téléphone Android** |
| File d'attente hors ligne | `nunya.outbox`, en-tête `X-Client-Id`, `POST /api/sync/batch/`, rejeu sans doublon, conflit 409 (la décision du professionnel l'emporte), compteur, page « À synchroniser », bouton « Simuler hors connexion » | Vérifié |
| Sécurité | Accès par rôle vérifié par le serveur ; blocage après 5 échecs ; limitation par IP ; sessions qui expirent ; code SMS pour les pros (si fournisseur) ; HTTPS/HSTS en production ; journal des accès | Vérifié (tests) |
| Données personnelles | Collecte minimale, consentement, export JSON, effacement, durées de conservation (`purge_data`), dossier IPDCP à compléter | Vérifié ; déclaration IPDCP **à faire** |
| Tests | **204 tests API** (dont 11 nouveaux), **36 tests frontend** (assistant 22, voix locales 9, créneaux 5), contrastes, builds démo et production | Vérifié le 8 décembre |
| Déploiement | Vercel (démo), `demo-statique/` identique, Dockerfile + docker-compose | Vérifié ; Netlify = ancienne version |

---

# PARTIE 2 — Guide de tests

## A. Tests automatisés et builds

À lancer depuis la racine du dépôt.

| # | Commande | Résultat attendu |
|---|---|---|
| 1 | `cd backend && python manage.py test core` | `Ran 204 tests` puis `OK` (5 à 7 min). Les messages « Modèle de langage : OSError / ValueError / KeyError » sont normaux : pannes simulées. |
| 2 | `cd backend && python manage.py makemigrations --check` | `No changes detected` |
| 3 | `cd frontend && npm run test:assistant` | 36 tests, `fail 0` |
| 4 | `cd frontend && npm run check:contrast` | Aucun échec, pour les 4 thèmes |
| 5 | `cd frontend && npx ng build --configuration demo` | « Application bundle generation complete », sans erreur |
| 6 | `cd frontend && npx ng build` | Idem (version serveur) |
| 7 | `cd backend && python manage.py check --deploy` (avec `DJANGO_DEBUG=0`) | Signale seulement les informations obligatoires manquantes (responsable des données, hébergeur) |

## B. Scénarios manuels pas à pas

**Avant chaque scénario :** Menu → **« Réinitialiser la démo »**. Connexion par `#/connexion?compte=…`, mot de passe `demo1234`.

### Scénario 1 — Parcours parent

| # | Compte | Action | À vérifier à l'écran |
|---|---|---|---|
| 1.1 | `kafui` | Menu → Mon quartier et mon suivi → 1. Ville **Lomé** → 2. Quartier **Tokoin** → Enregistrer | « Commune reconnue : Commune B (démo) » ; lieu affiché « Tokoin, Commune B (démo), Lomé, Togo » |
| 1.2 | `kafui` | Même page, « Ma structure de suivi » | Groupes « Dans votre quartier / Dans votre commune / Dans votre ville / Ailleurs » ; type (CMS, hôpital, clinique) ; note en étoiles ; filtres Tous / CMS / Hôpitaux / Cliniques privées |
| 1.3 | `kafui` | « Demander un suivi » sur **Maternité du centre de santé (démo)** → « Envoyer la demande » | Modale « Votre demande part à Maternité du centre de santé (démo) » ; message « Demande envoyée. Vous recevrez un message dès qu'une sage-femme l'accepte. » |
| 1.4 | `kafui` | (après le scénario 2) Messages | « Votre demande « Suivi de l'enfant » (DEM-005) est prise en charge par Marie Mensah, sage-femme (démo)… » |
| 1.5 | `efua` | Menu → Établissements de santé | 7 établissements ; Ville Kara → 1 seul ; Lomé + Bè → commune C proposée, Clinique privée Espoir |
| 1.6 | `efua` | Sur la maternité du centre de santé : « Lire ou donner un avis » | 4,5/5, 2 avis signés « Un parent », marqués « (avis fictif) » |
| 1.7 | `efua` | Donner 4 étoiles, écrire « appelez le 90 00 00 00 » | Refus : « Retirez les numéros de téléphone et adresses e-mail… » |
| 1.8 | `efua` | Écrire un commentaire normal → publier | « Merci : votre avis est publié, sans votre nom. » ; résumé 4,3/5 · 3 avis ; « Retirer mon avis » possible |
| 1.9 | `akouvi` | Mon quartier et mon suivi : enregistrer Lomé / Tokoin, puis « Mon enfant y est déjà suivi » sur la maternité | « Lieu enregistré », « Structure de suivi enregistrée » |
| 1.10 | `akouvi` | « Signaler un déménagement » → Lomé → Bè → envoyer | Commune C reconnue ; historique « Déménagements signalés : Bè, Commune C (démo), Lomé, Togo · Avant : … · Prévenus : Maternité du centre de santé (démo) » |

### Scénario 2 — Parcours sage-femme

| # | Compte | Action | À vérifier à l'écran |
|---|---|---|---|
| 2.1 | `sagefemme` | Accueil | Carte « Nouvelles demandes de suivi » : « Un parent a envoyé une demande de suivi… », sans nom |
| 2.2 | `sagefemme` | Voir les demandes | DEM-004 (et DEM-005 si le scénario 1 est fait) : « Un parent a envoyé cette demande. Son nom et ses informations s'afficheront quand vous l'accepterez. » Aucun nom, contact, message ni lieu |
| 2.3 | `sagefemme` | « Accepter le suivi » → **Valider** | « DEM-004 : suivi accepté pour Parent 1 (démo)… » ; la ligne montre nom, grossesse n° 027, lieu, message, « Pris en charge par Marie Mensah » |
| 2.4 | `sagefemme` | Mes patientes | La nouvelle patiente est dans la liste |
| 2.5 | `sagefemme` | Planifier | « Prochains créneaux libres » : jusqu'à 6, jamais un dimanche, le premier pré-rempli ; « Journée 07:00 – 17:00, 15 min de battement… » |
| 2.6 | `sagefemme` | Durée 90 min, puis changer la date | Les créneaux se recalculent ; « Créneaux libres ce jour-là » + « Déjà pris : … » |
| 2.7 | `sagefemme` | « Ajouter à l'agenda de la famille » | « Rendez-vous ajouté à l'agenda de la famille. Rappel programmé la veille. » |
| 2.8 | `sagefemme` | Planifier à nouveau, même date, heure 30 min après le premier | Refus : « Ce créneau touche un rendez-vous déjà fixé (… – …) : il faut 15 min de battement… Prochain créneau libre ce jour-là : … » |
| 2.9 | `sagefemme` | Choisir un dimanche | « Pas de rendez-vous proposé le dimanche. » |

### Scénario 3 — Mairie et autres institutions

| # | Compte | Action | À vérifier à l'écran |
|---|---|---|---|
| 3.1 | `mairie` | Accueil (Naissances à enregistrer) | Carte « Nouvelles demandes » ; NAI-003 : « Détails visibles après acceptation du dossier par un agent habilité », seule action « Accepter le dossier » |
| 3.2 | `mairie` | « Accepter le dossier » | « NAI-003 accepté : vous en êtes responsable. La famille est prévenue (statut « En cours ») » ; détails visibles (Yawo, date, lieu, parent) ; « Dossier suivi par M. Koffi, état civil (démo) » ; « En cours de traitement » |
| 3.3 | `sante` puis `mairie` | Naissances → n° 025 → déclarer, transmettre ; puis la mairie accepte | Même comportement pour le nouveau dossier |
| 3.4 | `efua` | Messages | « M. Koffi, état civil (démo)… est en charge de votre dossier de naissance… Statut : en cours de traitement. Ce suivi n'est pas un acte officiel d'état civil… » |
| 3.5 | `mairie` | « Confirmer l'enregistrement » puis « Clôturer la demande » | Statuts « Enregistrement confirmé », « Demande clôturée » |
| 3.6 | `akouvi` puis `social` | Services sociaux → envoyer une demande ; `social` → « Accuser réception » → « Prendre en charge » | Statut « En cours » ; message à la famille « … est prise en charge par … ». Ici les détails sont visibles **dès l'arrivée** (voir partie 1) |
| 3.7 | `sante` puis `social` | Orientation de l'enfant 014 vers le service social ; `social` → accuser réception → confirmer | Le pro voit « Enfant n° 014 · 14 mois » ; `akouvi` voit la prise en charge avec le nom |

### Scénario 4 — Langues et don de voix

| # | Compte | Action | À vérifier à l'écran |
|---|---|---|---|
| 4.1 | `akouvi` | Assistant → toucher **Éwé** | Panneau « Vous parlez éwé ? Donnez votre voix » ; **pas de micro** |
| 4.2 | `akouvi` | Cocher les deux cases obligatoires → « Oui, je donne ma voix » | Le micro apparaît, avec la phrase en français à dire |
| 4.3 | `akouvi` | Enregistrer 3 à 5 s → réécouter → « Envoyer ma voix » | Durée affichée ; « Envoyée » (ou « En attente du réseau » hors connexion) |
| 4.4 | `akouvi` | Refuser le micro dans le navigateur | « Le micro est bloqué » + « Choisir un audio du téléphone » |
| 4.5 | `admin` | Voix éwé et kabyè → Dons des familles | Écouter, écarter ou « Préparer pour publication » ; aucun nom de famille |
| 4.6 | `akouvi` | Assistant en éwé → une carte question | L'assistant indique qu'aucune voix n'est encore enregistrée et répond en français à l'écrit |
| 4.7 | aucun | `#/preter-ma-voix` | Accords séparés, écriture et lecture de phrases, vérification des envois d'autres participants |

### Scénario 5 — Médias et hors connexion

| # | Compte | Action | À vérifier à l'écran |
|---|---|---|---|
| 5.1 | `efua` | Vidéos grossesse | Avertissement « Information générale : ces vidéos ne remplacent pas une consultation » ; 3 vidéos avec intervenante ou source et thème ; filtres par thème ; mention « tournées en France » |
| 5.2 | `efua` | « Simuler hors connexion » → Vidéos grossesse → ouvrir une vidéo | « Cette vidéo YouTube a besoin d'internet : elle se lira au retour du réseau… » |
| 5.3 | `akouvi` | Univers d'éveil | « Les girafes au zoo » : « Garder sans internet » → badge « Sans internet » ; « Simuler hors connexion » ou mode avion → la vidéo se lit. Les 15 vidéos YouTube portent « Demande internet » |
| 5.4 | `akouvi` | « Simuler hors connexion » → Agenda → « Je serai présent·e » | « En attente d'envoi » ; compteur « À synchroniser » = 1 |
| 5.5 | `efua` | Hors connexion → donner un avis | Avis mis en attente ; envoyé au retour du réseau |
| 5.6 | tous | Rétablir le réseau | Les actions partent **une seule fois** ; la page « À synchroniser » se vide |
| 5.7 | tous | Vrai mode avion sur un téléphone Android (app installée, ouverte une fois en ligne 30 s) | L'app s'ouvre et se parcourt ; **à faire par l'équipe, jamais fait** |
| 5.8 | `akouvi` | Téléphone simple (*123#) | Menus 1, 2, 3 ; bandeau « Simulation » ; aperçu du SMS |

### Scénario 6 — Mobile, conformité, non-régression

| # | Vérification | Attendu |
|---|---|---|
| 6.1 | Ouvrir la démo à 390 px (outils du navigateur ou vrai téléphone) : tableau de bord, suivi, établissements, vidéos grossesse, assistant, demandes, Mes patientes et Planifier, mairie, admin | Aucune page plus large que l'écran ; puces filtrables en défilement horizontal ; tableaux pros en cartes |
| 6.2 | Bandeau « Données fictives » | Visible sur chaque écran ; noms marqués « (démo) », avis « (avis fictif) » |
| 6.3 | Textes de conformité | Mairie : « pas un acte officiel » ; Protection : « pas un signalement officiel » ; vidéos : « ne remplacent pas une consultation » ; aucune date de vaccination non fixée par un pro |
| 6.4 | Consentement (non-régression v1) | `akouvi` retire le consentement de partage → `sante` tente une orientation pour 014 → refus |
| 6.5 | Assistant et alerte | Écrire « mon bébé a de la fièvre » → seule réponse : aller au centre de santé |
| 6.6 | Journal d'accès | `admin` → Journal : actions des pros tracées, en français |
| 6.7 | Thèmes et taille | Bouton « Affichage » → contraste élevé, texte 150 % : tout reste lisible |
| 6.8 | Les 12 comptes | Chaque identifiant se connecte par lien direct et par saisie |

---

# PARTIE 3 — Trame du document final (alignée sur la grille sur 100 points)

## 1. Le problème (sert le critère A)
- Au Togo, une famille peut manquer une consultation, une activité d'éveil ou un accompagnement parce que l'information est **dispersée** entre maternité, centre de santé, mairie, services sociaux et structures préscolaires.
- Chiffres à citer **avec leur source** (UNICEF Data, profil Togo, affichés sur l'accueil de l'application) :
  - 23 % des moins de 5 ans en retard de croissance (estimation modélisée) ;
  - 20 % des 36–59 mois dans un programme d'éducation de la petite enfance ;
  - 19 % des 24–59 mois avec au moins quatre activités de stimulation précoce.
- Ne citer aucun autre chiffre.

## 2. La solution
- NUNYA KIDS (« Nunya » : « savoir » en éwé) relie la famille et **8 acteurs**, de la grossesse à 6 ans, dans une seule application installable, qui marche **sans internet**.
- Le parcours en une phrase : choisir sa structure près de chez soi → être suivie par une sage-femme → déclarer la naissance → suivre la démarche à la mairie → orientations vers les services → éveil et préscolaire jusqu'au primaire.
- Ce que NUNYA KIDS **ne fait pas** :
  - aucun diagnostic ;
  - aucun conseil médical personnalisé ;
  - aucune date de vaccination inventée ;
  - aucun acte officiel.

## 3. Critère A — Impact social (30 points)
- **Les 5 dimensions** de la petite enfance (santé, nutrition, éducation préscolaire, protection, éveil), reliées aux domaines du développement (physique, cognitif, langage, socio-émotionnel), selon le cadre « Nurturing Care » (OMS, UNICEF, Banque mondiale, 2018). L'application soutient l'accès aux services ; elle ne mesure pas le développement.
- **Continuité** : un seul dossier de la grossesse à 6 ans ; plus de « rendez-vous manqué » mais « à régulariser ».
- **Personne n'est perdu** :
  - choix de la structure près de chez soi, avec les avis des parents ;
  - chaque prise en charge annoncée avec le nom de la personne ;
  - déménagement signalé aux services qui suivent l'enfant.
- **Inclusion** :
  - cartes questions sans savoir lire ;
  - éwé et kabyè par des voix humaines données par les familles ;
  - *123# pour les téléphones simples ;
  - agents communautaires qui relaient les rappels ;
  - mode avion.
- **Mesure** : indicateurs d'impact par dimension, déjà codés (données fictives aujourd'hui).

## 4. Critère B — Innovation (20 points)
- **Voix humaines plutôt que traduction automatique** : collecte par les familles depuis l'assistant et sur « Prêter ma voix », avec accord explicite, validation communautaire et écoute avant publication.
- **Confidentialité dès la conception** : demande de suivi anonyme jusqu'à l'acceptation ; dossier minimal pour la mairie jusqu'à l'acceptation par un agent ; le professionnel voit « Enfant n° 014 · 14 mois ».
- **Même profil de la grossesse à l'état civil**, relié aux acteurs.
- **Planification automatique** : créneaux sans chevauchement, avec battement.
- **Hors connexion réel** : actions gardées puis envoyées une seule fois, conflits arbitrés.

## 5. Critère C — Faisabilité technique (20 points)
- **Architecture** : Angular 22 (PWA) + Django 5.2 / DRF + PostgreSQL, Docker ; même application sur téléphone, tablette et ordinateur.
- **Hors connexion en trois couches** :
  - application (service worker) ;
  - lecture (cache) ;
  - écriture (file d'attente, `X-Client-Id`, rejeu sans doublon, conflit 409).
- **Qualité** :
  - 204 tests API et 36 tests frontend ;
  - contrastes AA sur 4 thèmes ;
  - contrôle à 390 px ;
  - parcours automatisés rejoués sur le site en ligne.
- **Sécurité et données** :
  - rôles vérifiés par le serveur ;
  - journal des accès ;
  - blocage des connexions ;
  - export et effacement ;
  - durées de conservation ;
  - dossier IPDCP préparé.
- **Démo sans serveur** avec les mêmes règles que l'API.

## 6. Critère D — Viabilité et passage à l'échelle (20 points)

Reprendre `docs/VIABILITE.md` :
1. Le principe : gratuit pour les familles.
2. Les postes de coût : hébergement, SMS, USSD, maintenance, contenus, formation. Ce que le code fait déjà pour réduire la facture. **Montants à chiffrer sur devis.**
3. Les financements **visés** : bailleurs de la petite enfance, ministères, collectivités, tarif social des opérateurs.
4. Déploiement par étapes : validation terrain → district pilote → évaluation avec les indicateurs codés → région.
5. Réplication sans code : structures, lieux, contenus, voix, vidéos depuis l'administration.
6. Intégration aux institutions **sur accord formel uniquement**.
7. Pérennité : code ouvert, documenté, testé ; reprise par une équipe désignée, à organiser.
8. Risques et parades.

## 7. Critère E — Présentation (10 points)
- Une seule histoire : Efua et sa sage-femme, la naissance jusqu'à la mairie, puis Akouvi.
- Déroulé de 20 minutes et fil de démo en 10 étapes : `GUIDE_EQUIPE_ET_PITCH.md`, § 13 et 14.
- Questions-réponses courtes et honnêtes : guide, § 15. Les mots justes : guide, § 16.

## 8. Limites assumées
- Données, établissements, avis, quartiers et communes **fictifs** (sauf les noms de villes).
- **Langues** :
  - aucune phrase éwé ou kabyè encore traduite ni enregistrée ;
  - fiches de conseils en langues locales à traduire.
- **Vidéos** :
  - YouTube demande internet ;
  - les vidéos grossesse viennent de France ;
  - une seule vidéo d'éveil en fichier (les girafes) ; les autres sont sur YouTube.
- **Créneaux** : horaires fixes, pas réglables par sage-femme ; liste des créneaux en ligne seulement en mode serveur.
- **Autres institutions** : nom et « En cours » oui, masquage des détails avant acceptation non.
- **Simulé ou non essayé** :
  - SMS et USSD simulés ;
  - aucun opérateur ni registre d'état civil connecté ;
  - mairie : suivi, pas acte officiel ;
  - Protection : pas un signalement officiel.
- **Non fait** :
  - audit Lighthouse ;
  - test en mode avion sur un vrai téléphone Android ;
  - Netlify pas à jour.

## 9. Perspectives
- Enregistrer les premières voix éwé et kabyè avec des locuteurs natifs, puis les publier.
- Produire ou faire valider des vidéos de sages-femmes du Togo, en fichier pour le hors connexion.
- Horaires de consultation réglables par structure et par sage-femme.
- Étendre l'anonymat jusqu'à l'acceptation aux autres services (social, crèche).
- Accord avec un opérateur SMS / USSD ; référentiel officiel des communes et des structures avec les autorités.
- Contenus de santé validés et datés par des professionnels ; liste des signes d'alerte validée.
- Pilote dans un district, tests utilisateurs avec un petit groupe volontaire.
