# NUNYA KIDS — Viabilité, passage à l'échelle et pérennité

Critère D de la grille Hack4Children (20 points). Document du 7 décembre 2026.

> **Règle de lecture.** Rien ici n'est acquis. Les partenaires, les financements et les accords sont **visés, à valider**. Les coûts sont donnés **par poste** : les montants viendront de devis réels (opérateur, hébergeur), jamais d'une estimation inventée. Les cases « à chiffrer » sont à remplir par l'équipe avant de citer un montant.

## 1. Le principe

- **Gratuit pour les familles, toujours.** Aucun abonnement, aucune publicité, aucune revente de données.
- **NUNYA KIDS ne remplace aucun service :** il relie ceux qui existent (sage-femme, centre de santé, mairie, préscolaire, service social, agents communautaires). Le carnet de santé officiel reste la référence.
- **Un seul outil pour les 5 dimensions** (santé, nutrition, éducation préscolaire, protection, éveil). Un ministère ou un bailleur finance un parcours entier, et non cinq applications séparées.

## 2. Ce qui coûte, et ce que le code fait déjà pour réduire la facture

| Poste | Ce qui le fait varier | Ce qui est déjà fait pour le réduire | Montant |
|---|---|---|---|
| Hébergement de l'API et de la base | Nombre de familles, durée de conservation | Une seule image Docker (`docker-compose.yml`, profil `pilote`) ; PostgreSQL ; effacement automatique des données arrivées à leur terme (`purge_data`) | à chiffrer (devis hébergeur, de préférence au Togo) |
| Nom de domaine et certificat HTTPS | — | Certificat gratuit possible (Let's Encrypt) | à chiffrer |
| SMS de rappel | Nombre de rendez-vous fixés par famille | SMS **seulement** si la famille l'a demandé (`sms_reminders`) et a vérifié son numéro ; un rappel la veille du rendez-vous, texte court et discret ; rappel dans l'application sinon | à chiffrer (tarif opérateur × rappels par famille et par an) |
| USSD *123# | Nombre de sessions | Menu court (3 choix) : une session suffit pour la question la plus fréquente | à négocier avec l'opérateur |
| Données mobiles des familles | Taille de l'application | Application web installable (pas de magasin d'applications) ; une fois ouverte, elle fonctionne sans internet ; vidéos gardées sur le téléphone une seule fois | coût pour la famille, à mesurer pendant le pilote |
| Maintenance et support | Nombre de structures, mises à jour | 193 tests automatiques de l'API et 31 de l'assistant ; réglages de production prêts ; code documenté (README, ce guide) | à chiffrer (temps de développeur par mois) |
| Contenus (conseils, voix, vidéos) | Nombre de langues et de fiches | Validation et date par un professionnel dans l'outil d'administration ; collecte des voix par lien, au téléphone, sans studio (« Prêter ma voix ») | à chiffrer (temps des professionnels relecteurs, défraiement des locuteurs) |
| Formation | Nombre d'agents et de professionnels | Un espace par rôle, qui ne montre que les tâches utiles ; guides courts à produire | à chiffrer |
| Conformité des données | — | Dossier IPDCP préparé (`docs/DOSSIER_IPDCP.md`) ; minimisation, consentement, journal des accès | à chiffrer (temps juridique) |
| Licences logicielles | — | Aucune : Angular, Django, PostgreSQL sont libres | aucun |

La formule à remplir pour le pilote : **coût annuel = hébergement + domaine + (SMS par famille × familles) + sessions USSD + maintenance + formation + contenus.** On ne cite pas de total avant d'avoir les devis.

## 3. Qui pourrait financer (visé, à valider)

| Source visée | Pour quoi | Statut |
|---|---|---|
| Prix et accompagnement Hack4Children | Prototype → validation sur le terrain | candidature en cours |
| Bailleurs et programmes de la petite enfance | Pilote dans un district, évaluation | visé, aucun contact engagé |
| Ministères concernés (santé, action sociale, éducation) | Intégration au service public, puis financement récurrent | visé, à présenter |
| Collectivités (mairies) | Suivi des déclarations de naissance | visé |
| Opérateurs téléphoniques | Tarif social pour les SMS et l'USSD, accès gratuit au site | visé, à négocier |

Aucune source n'est acquise. La recherche de financement commence après la finale, en s'appuyant sur le pilote.

## 4. Déploiement par étapes

Chaque étape ne commence que si la précédente a été validée avec les partenaires concernés.

1. **Aujourd'hui — prototype fonctionnel** : 8 rôles, parcours de la grossesse à 6 ans, hors connexion, simulation SMS/USSD, données fictives.
2. **Valider sur le terrain** : entretiens avec des familles, des sages-femmes, des agents communautaires, des structures préscolaires et des services sociaux ; essais avec un petit groupe volontaire. Contenus de santé et signes d'alerte relus et validés par des professionnels. Premières voix éwé et kabyè enregistrées.
3. **Pilote dans un district** : quelques structures volontaires, après accords formels et déclaration à l'IPDCP. Responsable des données désigné, hébergement choisi, opérateur SMS/USSD retenu.
4. **Évaluer** avec les indicateurs déjà calculés par l'application (page « Indicateurs d'impact », sans donnée nominative) : rendez-vous honorés, rappels envoyés, orientations confirmées et délai de prise en charge, naissances transmises à la mairie, familles sans smartphone accompagnées, parents en langue locale, couverture des 5 dimensions. Les seuils de réussite sont fixés **avec** les partenaires avant le pilote.
5. **Étendre** à une région, puis plus loin, si l'évaluation le justifie.

## 5. Répliquer ailleurs : ce qui se configure sans toucher au code

| Élément | Comment | Où |
|---|---|---|
| Structures, communes, quartiers | L'administration les crée et les modifie | Administration → « Structures et lieux » |
| Comptes des professionnels | Créés par l'administration, mot de passe provisoire, double authentification par SMS si un fournisseur de SMS est configuré | Administration → « Nouveau compte professionnel » |
| Conseils | Rédigés, validés et datés par un professionnel avant publication | Administration → « Contenus à valider » |
| Parcours type (étapes proposées selon l'âge) | Modifiable par l'administration | Administration → « Parcours type » |
| Voix dans une langue locale | Lien de collecte, écoute, publication | Administration → « Voix éwé et kabyè » |
| Vidéos | Lien YouTube ou fichier vidéo, gardé sur le téléphone | Administration → « Vidéos pour les enfants » |
| SMS, USSD, hébergement | Variables d'environnement, sans modification du code | README § 3 |

**Ce qui demande du code :** ajouter une langue (mina, tem…) à la liste des langues, et brancher une passerelle d'opérateur au format exact de cet opérateur. Ce sont des changements courts et localisés.

## 6. S'intégrer aux institutions sans les contourner

- **Aucun accès** au système d'une structure sans accord formel. Aucune interconnexion n'existe aujourd'hui.
- Les rôles de l'application **reprennent les missions existantes** : la sage-femme accepte un suivi, le centre de santé fixe les vaccinations selon le calendrier officiel, la mairie confirme l'enregistrement (suivi de la démarche, **pas un acte officiel**), le service social reçoit une orientation (**pas un signalement officiel**).
- Pistes, à décider avec les institutions : export **agrégé et anonyme** des indicateurs par district vers les systèmes nationaux ; échange avec l'état civil seulement dans un cadre légal défini.

## 7. Pérennité et appropriation

- **Par les familles** : français, éwé, kabyè ; cartes questions sans lecture ; fonctionne sans internet ; *123# et agents communautaires pour celles qui n'ont pas de smartphone.
- **Par les communautés** : les voix en langue locale viennent de locuteurs volontaires (« Prêter ma voix »), écoutées avant publication.
- **Par les professionnels** : chacun ne voit que ce qui le concerne ; peu de saisie ; les rendez-vous qu'il fixe arrivent directement chez la famille.
- **Par une équipe de maintenance** : code ouvert, tests automatiques, documentation, déploiement en une commande. La reprise par une équipe nationale fait partie du plan, à organiser avec le porteur institutionnel.
- **Gouvernance** visée : un comité avec le ministère et les structures du pilote, qui décide des contenus, des données et des évolutions.

## 8. Risques et parades

| Risque | Parade prévue |
|---|---|
| Familles sans smartphone ou sans réseau | Hors connexion, *123#, agents communautaires, rappels de vive voix |
| Contenu de santé erroné | Validation et date par un professionnel ; aucun diagnostic ; signe d'alerte → centre de santé |
| Fuite de données d'enfants | Minimum de données, accès par rôle vérifié par le serveur, journal des accès, effacement à la demande, IPDCP |
| Arrêt du financement | Coûts réduits au minimum, logiciels libres, données exportables par la famille |
| Faible adoption par les professionnels | Co-conception pendant l'étape 2, formation, outil limité à leurs tâches |

## 9. Ce qui reste à faire avant de citer un chiffre

- [ ] Demander un devis SMS et USSD à un opérateur, et un devis d'hébergement.
- [ ] Estimer le temps de maintenance et de formation pour un district.
- [ ] Identifier un district pilote et des structures volontaires (rien n'est engagé).
- [ ] Faire relire les contenus et les signes d'alerte par des professionnels de santé.
