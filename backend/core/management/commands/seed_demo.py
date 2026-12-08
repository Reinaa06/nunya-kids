"""Charge le jeu de données FICTIF de la démonstration.

    python manage.py seed_demo          # ajoute si la base est vide
    python manage.py seed_demo --reset  # efface et recharge

Toutes les dates sont relatives au jour du lancement pour que la démo reste
cohérente quel que soit le jour de la présentation.
"""
from datetime import date, datetime, time, timedelta

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from core.models import (AccessLog, BirthRecord, Category, Child, CommunityTask, Content, Conversation, JourneyStep,
                         Message, Referral, Reminder, Role, ServiceRequest, Structure, StructureReview, User)
from core.services import (add_history, add_years, advance_birth, advance_request, build_default_journey, create_referral,
                           create_request, jour_ouvre, record_birth, schedule_reminder, transmit_birth)

PASSWORD = "demo1234"

CONTENTS = [
    # (titre, résumé, corps, catégorie, langue, âge min, âge max, validé, audio[, public])
    ("Bien nourrir son enfant", "Repères simples, à confirmer avec votre centre de santé.",
     "Proposer des repas réguliers et variés, adaptés à l'âge de l'enfant.\n"
     "Se laver les mains avant de préparer le repas et avant de nourrir l'enfant.\n"
     "Demander conseil au centre de santé pour les quantités et l'introduction de nouveaux aliments.\n"
     "En cas de doute ou si l'enfant refuse de manger plusieurs jours, consulter un professionnel.",
     "NUTRITION", "FR", 6, 60, True, True),
    ("Jeux d'éveil à la maison", "Chanter, parler, jouer avec des objets du quotidien.",
     "Parler à l'enfant pendant les gestes du quotidien : le bain, le repas, le marché.\n"
     "Chanter des comptines et taper des mains en rythme.\n"
     "Proposer des objets sûrs à manipuler : gobelets, calebasses, boîtes à empiler.\n"
     "Regarder des images ensemble et nommer ce que l'on voit.",
     "EVEIL", "FR", 0, 60, True, True),
    ("Se laver les mains, un geste simple", "Quand et comment, avec des images faciles à suivre.",
     "Quand : avant de cuisiner, avant de manger, après être allé aux toilettes, après avoir changé l'enfant.\n"
     "Comment : mouiller, savonner paumes, dos des mains et entre les doigts, rincer, sécher.\n"
     "Apprendre le geste à l'enfant en le faisant ensemble, comme un jeu.",
     "HYGIENE", "FR", 0, 72, True, False),
    ("Lire et raconter des histoires", "Des moments courts chaque jour, même sans livre.",
     "Raconter des contes de la famille ou du quartier.\n"
     "Laisser l'enfant montrer, répéter, inventer la suite.\n"
     "Quelques minutes par jour suffisent : la régularité compte plus que la durée.",
     "EVEIL", "FR", 12, 72, True, True),
    ("Préparer l'entrée au préscolaire", "Ce qu'il est utile de prévoir avec la structure d'accueil.",
     "Se renseigner auprès de la structure sur les modalités et la période d'inscription.\n"
     "Visiter les lieux avec l'enfant avant le premier jour.\n"
     "Parler à l'enfant de ce qui va se passer : les autres enfants, les jeux, l'éducatrice.",
     "SERVICES", "FR", 24, 72, True, False),
    ("Un environnement sûr pour l'enfant", "Prévenir les accidents domestiques les plus fréquents.",
     "Ranger produits ménagers, médicaments et objets coupants hors de portée.\n"
     "Surveiller l'enfant près de l'eau, du feu et de la route.\n"
     "En cas d'inquiétude pour la sécurité d'un enfant, s'adresser au service social ou de protection.",
     "PROTECTION", "FR", 0, 72, True, False),
    ("Où trouver de l'aide près de chez vous", "Centre de santé, relais communautaire, services sociaux.",
     "Le centre de santé de votre quartier assure les consultations et la vaccination.\n"
     "L'agent de santé communautaire peut vous accompagner et relayer les rappels.\n"
     "Le service social peut appuyer les démarches de la famille.",
     "SERVICES", "FR", 0, 72, False, False),
    ("Jeux d'éveil à la maison (Éwé)", "Version en Éwé en cours de traduction et de validation.",
     "Traduction à réaliser par un locuteur natif puis à valider par un professionnel.\n"
     "Texte de référence : version française « Jeux d'éveil à la maison ».",
     "EVEIL", "EWE", 0, 60, False, True),
    ("Bien nourrir son enfant (Éwé)", "Version en Éwé en cours de traduction et de validation.",
     "Traduction à réaliser par un locuteur natif puis à valider par un professionnel.\n"
     "Texte de référence : version française « Bien nourrir son enfant ».",
     "NUTRITION", "EWE", 6, 60, False, True),
    ("Jeux d'éveil à la maison (Kabyè)", "Version en kabyè en cours de traduction et de validation.",
     "Traduction à réaliser par un locuteur natif puis à valider par un professionnel.\n"
     "Texte de référence : version française « Jeux d'éveil à la maison ».",
     "EVEIL", "KBP", 0, 60, False, True),
    # --- grossesse (public « GROSSESSE ») : informations générales, à valider par des professionnels
    ("Bien manger pendant ma grossesse", "Varier les aliments chaque jour, avec des produits locaux.",
     "Chaque jour, essayer d'associer : une céréale (maïs, mil, sorgho, riz), une légumineuse (haricots, niébé, soja, arachides), "
     "des légumes (feuilles vertes comme le gboma ou l'adémè, gombo, tomate) et un fruit de saison.\n"
     "Ajouter quand c'est possible une source animale : poisson (frais ou fumé), œufs, viande, lait.\n"
     "Boire régulièrement de l'eau potable.\n"
     "Les compléments, les quantités et les aliments à éviter sont à voir avec la sage-femme ou le centre de santé.",
     "NUTRITION", "FR", 0, 0, True, True, "GROSSESSE"),
    ("Idées de repas avec des aliments locaux", "Des exemples simples, selon le budget de la famille.",
     "Petit budget : bouillie de mil ou de maïs enrichie d'arachide ; haricots (niébé) et gari ; pâte de maïs avec sauce gombo et un peu de poisson fumé.\n"
     "Budget moyen : riz et sauce arachide aux légumes ; akoumé avec sauce feuilles et œuf ; igname avec sauce tomate et poisson.\n"
     "En collation : fruits de saison (orange, papaye, mangue, banane), arachides grillées.\n"
     "Ces exemples sont indicatifs : ils ne remplacent pas les conseils de la sage-femme.",
     "NUTRITION", "FR", 0, 0, True, False, "GROSSESSE"),
    ("Hygiène des aliments pendant la grossesse", "Des gestes simples pour éviter les infections.",
     "Se laver les mains avant de cuisiner et de manger.\n"
     "Bien laver les fruits et légumes avec de l'eau potable.\n"
     "Bien cuire la viande, le poisson et les œufs.\n"
     "Conserver les aliments couverts et au frais quand c'est possible.",
     "HYGIENE", "FR", 0, 0, True, True, "GROSSESSE"),
    ("Préparer l'arrivée de bébé", "Ce qu'il est utile de prévoir avec la sage-femme.",
     "Choisir avec la sage-femme le lieu de l'accouchement et le moyen d'y aller.\n"
     "Préparer les documents qui seront utiles pour déclarer la naissance à la mairie.\n"
     "Prévoir une personne de confiance pour vous accompagner.\n"
     "En cas de saignement, de maux de tête intenses, de fièvre ou si le bébé bouge moins : aller sans attendre au centre de santé.",
     "SERVICES", "FR", 0, 0, True, True, "GROSSESSE"),
    # --- nutrition de l'enfant
    ("L'allaitement et l'alimentation des premiers mois", "Repères généraux, à confirmer avec le centre de santé.",
     "Les recommandations officielles et le centre de santé indiquent comment nourrir le bébé pendant les premiers mois.\n"
     "Allaiter à la demande, dans un endroit calme, et se reposer quand c'est possible.\n"
     "En cas de difficulté (douleur, bébé qui tète peu ou perd du poids), demander de l'aide à la sage-femme ou au centre de santé.",
     "NUTRITION", "FR", 0, 6, True, True),
    ("Repas de famille adaptés aux petits", "Des plats locaux à adapter à l'âge de l'enfant.",
     "Écraser ou mixer les aliments selon l'âge : bouillie de mil ou de maïs enrichie d'arachide, purée de haricots, igname écrasée.\n"
     "Ajouter des légumes et, quand c'est possible, poisson émietté sans arêtes ou œuf bien cuit.\n"
     "Proposer des fruits de saison écrasés.\n"
     "Le centre de santé indique à quel âge introduire chaque aliment.",
     "NUTRITION", "FR", 6, 36, True, False),
]


def months_ago(n, today):
    m = today.month - n
    y = today.year + (m - 1) // 12
    m = (m - 1) % 12 + 1
    return today.replace(year=y, month=m, day=min(today.day, 28))


class Command(BaseCommand):
    help = "Charge les données fictives de démonstration NUNYA KIDS"

    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true")

    @transaction.atomic
    def handle(self, *args, **opts):
        if opts["reset"]:
            for m in (AccessLog, Message, Conversation, ServiceRequest, BirthRecord, Reminder, JourneyStep, Referral,
                      CommunityTask, Child, Content):
                m.objects.all().delete()
            User.objects.all().delete()
            Structure.objects.all().delete()
        elif User.objects.exists():
            self.stdout.write("Base déjà initialisée (utilisez --reset pour recharger).")
            return

        today = date.today()
        now = timezone.now()

        S = Structure.Kind
        cs = Structure.objects.create(name="Centre de santé du quartier (démo)", kind=S.SANTE, area="Quartier A",
                                      address_hint="Près du marché, ouvert du lundi au samedi (démo)")
        eveil = Structure.objects.create(name="Centre d'éveil de Tokoin (démo)", kind=S.PRESCOLAIRE, area="Tokoin",
                                         address_hint="Rue de l'école, accueil le matin (démo)")
        social = Structure.objects.create(name="Service social (démo)", kind=S.SOCIAL, area="Quartier B",
                                          address_hint="Bâtiment de la mairie, 1er étage (démo)")
        nutri = Structure.objects.create(name="Service de nutrition (démo)", kind=S.NUTRITION, area="Quartier A",
                                         address_hint="Dans l'enceinte du centre de santé (démo)")
        relais = Structure.objects.create(name="Relais communautaire Quartier A (démo)", kind=S.COMMUNAUTAIRE,
                                          area="Quartier A")
        maternite = Structure.objects.create(name="Maternité du centre de santé (démo)", kind=S.MATERNITE, area="Quartier A",
                                             address_hint="Bâtiment B du centre de santé, consultations le matin (démo)")
        mairie_st = Structure.objects.create(name="Mairie de Lomé · état civil (démo)", kind=S.MAIRIE, area="Centre-ville",
                                             address_hint="Service de l'état civil, rez-de-chaussée (démo)")
        Structure.objects.filter(pk=eveil.pk).update(
            in_directory=True, age_range="3 à 5 ans", services="Jardin d'enfants, éveil musical, lecture partagée",
            conditions="Inscription d'octobre à décembre ; carnet de santé à présenter", hours="7 h 30 – 12 h 30")
        petits_pas = Structure.objects.create(
            name="Crèche Les Petits Pas (démo)", kind=S.CRECHE, area="Bè", in_directory=True, age_range="6 mois à 3 ans",
            services="Accueil de jour, repas, sieste, jeux d'éveil", conditions="Places limitées ; entretien avec la famille",
            hours="7 h – 17 h 30", address_hint="Près de la place du marché de Bè (démo)")
        Structure.objects.create(
            name="Jardin d'enfants Soleil (démo)", kind=S.PRESCOLAIRE, area="Adidogomé", in_directory=True, age_range="3 à 5 ans",
            services="Préscolaire, activités artistiques, cour de jeux", conditions="Inscription toute l'année selon les places",
            hours="7 h 30 – 16 h", address_hint="Route de Kpalimé, après la pharmacie (démo)")
        Structure.objects.create(
            name="Crèche communautaire de Tokoin (démo)", kind=S.CRECHE, area="Tokoin", in_directory=True, age_range="1 à 3 ans",
            services="Accueil le matin, éveil, repas", conditions="Priorité aux familles du quartier",
            hours="7 h – 13 h", address_hint="Derrière l'école primaire publique (démo)")

        # Localisation fictive : communes de démonstration (le vrai référentiel viendra des autorités).
        A, B, C = "Commune A (démo)", "Commune B (démo)", "Commune C (démo)"
        F = Structure.Facility
        for st, commune, facility in [(cs, A, F.CMS), (eveil, B, ""), (social, A, ""), (nutri, A, ""), (relais, A, ""),
                                      (maternite, A, F.CMS), (mairie_st, B, ""), (petits_pas, C, "")]:
            st.commune, st.facility = commune, facility
            st.save(update_fields=["commune", "facility"])
        Structure.objects.filter(name__in=["Jardin d'enfants Soleil (démo)"]).update(commune=C)
        Structure.objects.filter(name__in=["Crèche communautaire de Tokoin (démo)"]).update(commune=B)
        # Établissements où exercent des sages-femmes : CMS, hôpital, cliniques privées (tous fictifs)
        for name, area, commune, facility, hint, hours in [
            ("Maternité du CMS de Tokoin (démo)", "Tokoin", B, F.CMS, "Près du rond-point, consultations prénatales le matin (démo)", "7 h – 15 h"),
            ("Hôpital de district · maternité (démo)", "Centre-ville", B, F.HOPITAL, "Bâtiment de la maternité, entrée principale (démo)", "Consultations du lundi au vendredi"),
            ("Clinique privée Espoir (démo)", "Bè", C, F.CLINIQUE, "Rue de la plage, à côté de la pharmacie (démo)", "8 h – 18 h"),
            ("Clinique privée La Source (démo)", "Quartier B", A, F.CLINIQUE, "Derrière le marché du quartier (démo)", "8 h – 17 h"),
        ]:
            Structure.objects.create(name=name, kind=S.MATERNITE, area=area, commune=commune, facility=facility,
                                     address_hint=hint, hours=hours)
        # Ville → quartier → commune : toutes ces structures fictives sont à Lomé, sauf une à Kara (pour le filtre par ville).
        Structure.objects.update(ville="Lomé")
        Structure.objects.create(name="Maternité du CMS de Kara (démo)", kind=S.MATERNITE, ville="Kara", area="Tomdè",
                                 commune="Commune D (démo)", facility=F.CMS, hours="7 h – 15 h",
                                 address_hint="Près du marché, consultations prénatales le matin (démo)")

        def mk(username, role, name, structure=None, **kw):
            u = User(username=username, role=role, display_name=name, structure=structure,
                     terms_version=settings.PRIVACY_VERSION, terms_at=timezone.now(), **kw)
            u.set_password(PASSWORD)
            u.save()
            return u

        akouvi = mk("akouvi", Role.PARENT, "Akouvi", phone="+228 90 00 00 00", sms_reminders=True, preferred_language="EWE")
        sante = mk("sante", Role.SANTE, "Centre de santé (démo)", cs)
        agent = mk("agent", Role.AGENT, "Agent A (démo)", relais)
        presco = mk("prescolaire", Role.PRESCOLAIRE, "Structure d'éveil (démo)", eveil)
        soc = mk("social", Role.SOCIAL, "Service social (démo)", social)
        mk("nutrition", Role.SANTE, "Service de nutrition (démo)", nutri)
        sagefemme = mk("sagefemme", Role.SAGE_FEMME, "Marie Mensah, sage-femme (démo)", maternite)
        mairie = mk("mairie", Role.MAIRIE, "M. Koffi, état civil (démo)", mairie_st)
        mk("creche", Role.PRESCOLAIRE, "Crèche Les Petits Pas (démo)", petits_pas)
        efua = mk("efua", Role.PARENT, "Efua", phone="+228 91 00 00 00")
        kafui = mk("kafui", Role.PARENT, "Kafui", phone="+228 92 00 00 00", sms_reminders=True, preferred_language="KBP")
        mk("admin", Role.ADMIN, "Administration (démo)", is_staff=True, is_superuser=True)
        other_parents = [mk(f"parent{i}", Role.PARENT, f"Parent {i} (démo)") for i in range(1, 7)]

        W = lambda d: jour_ouvre(d, today)  # noqa: E731 — aucun rendez-vous un dimanche

        def at(d, hour=10):
            """Date d'un événement passé, à heure de bureau (horodatages réalistes)."""
            return timezone.make_aware(datetime.combine(d, time(hour, 0)))

        # ---- Ama, 14 mois : l'enfant de la démonstration (profil créé par sa maman quelques jours après la naissance)
        ama_birth = months_ago(14, today)
        ama_created = W(ama_birth + timedelta(days=1))
        ama = Child.objects.create(parent=akouvi, code="014", first_name="Ama",
                                   birth_date=ama_birth, consent_sharing=True, consent_date=at(ama_created))
        Child.objects.filter(pk=ama.pk).update(created_at=at(ama_created))
        J = JourneyStep.Status
        JourneyStep.objects.bulk_create([
            JourneyStep(child=ama, title="Profil créé", category=Category.PROFIL, status=J.DONE,
                        date=ama_created, note="Profil minimal, consentement enregistré"),
            JourneyStep(child=ama, title="Consultation de suivi", category=Category.CONSULTATION, status=J.DONE,
                        date=W(today - timedelta(days=31)), place=cs.name, note="Confirmée par le professionnel",
                        confirmed_by_professional=True, created_by=sante),
            JourneyStep(child=ama, title="Activité d'éveil à la maison", category=Category.EVEIL, status=J.TO_PLAN,
                        note="Suggérée dans la bibliothèque de conseils"),
            JourneyStep(child=ama, title="Entrée au préscolaire", category=Category.PRESCOLAIRE, status=J.LATER,
                        date=W(add_years(ama.birth_date, 3)), note="Étape à anticiper avec la famille"),
            JourneyStep(child=ama, title="Préparer l'entrée au primaire", category=Category.PRESCOLAIRE, status=J.LATER,
                        date=W(add_years(ama.birth_date, 5)), note="Inscription à l'école primaire, vers 6 ans"),
        ])
        vacc = JourneyStep.objects.create(
            child=ama, title="Vaccination selon le calendrier officiel", category=Category.VACCINATION,
            status=J.UPCOMING, date=W(today + timedelta(days=6)), place=cs.name, note="Rappel la veille",
            confirmed_by_professional=True, created_by=sante)
        schedule_reminder(vacc, Reminder.Channel.SMS)
        Reminder.objects.create(child=ama, remind_on=today - timedelta(days=1), channel=Reminder.Channel.APP,
                                message="Nouveau conseil disponible dans NUNYA KIDS : jeux d'éveil.")

        # ---- autres enfants fictifs (vus uniquement par numéro par les professionnels)
        others = {}
        for parent, code, months, name in zip(other_parents, ["003", "007", "009", "016", "018", "021"],
                                              [62, 26, 38, 50, 13, 8], ["Komi", "Abla", "Edem", "Sena", "Mawuli", "Afi"]):
            created = W(today - timedelta(days=40 + 5 * int(code)))
            c = Child.objects.create(parent=parent, code=code, first_name=name,
                                     birth_date=months_ago(months, today), consent_sharing=True, consent_date=at(created))
            Child.objects.filter(pk=c.pk).update(created_at=at(created))
            build_default_journey(c)
            JourneyStep.objects.filter(child=c, title="Profil créé").update(date=created)
            others[code] = c

        # ---- orientations (de ORI-009 à ORI-015)
        R = Referral.Status
        plan = [
            ("003", cs, social, "Accompagnement de la famille dans ses démarches.", 18, R.CONFIRMED, sante),
            ("016", cs, eveil, "Inscription à une activité d'éveil recommandée.", 12, R.CONFIRMED, sante),
            ("007", cs, social, "Appui aux démarches familiales.", 16, R.CONFIRMED, sante),
            ("021", cs, nutri, "Conseils nutritionnels proposés à la famille.", 11, R.CONFIRMED, sante),
            ("009", cs, eveil, "Préparation à l'entrée au préscolaire.", 8, R.CREATED, sante),
            ("014", cs, eveil, "Activité d'éveil recommandée.", 6, R.RECEIVED, sante),
            ("018", cs, social, "Appui aux démarches familiales.", 5, R.RECEIVED, sante),
        ]
        Referral.objects.all().delete()
        for i, (code, frm, to, reason, days, st, by) in enumerate(plan, start=9):
            child = ama if code == "014" else others[code]
            r = create_referral(child=child, from_structure=frm, to_structure=to, reason=reason, user=by)
            created = now - timedelta(days=days)
            r.reference = f"ORI-{i:03d}"
            r.created_at = created
            r.status = st
            if st in (R.RECEIVED, R.CONFIRMED):
                r.received_at = created + timedelta(days=1)
            if st == R.CONFIRMED:
                r.confirmed_at = created + timedelta(days=3)
                r.step.status = J.DONE
                r.step.date = W((created + timedelta(days=3)).date())
                r.step.note = "Prise en charge confirmée par le service destinataire"
                r.step.save()
            r.save()
            if code == "014":
                r.step.date = W(today + timedelta(days=9))
                r.step.note = "Fiche reçue par le service · prise en charge à confirmer"
                r.step.save()

        # ---- rendez-vous du jour au centre de santé
        for code, title, cat in [("018", "Consultation de suivi", Category.CONSULTATION),
                                 ("021", "Vaccination selon le calendrier officiel", Category.VACCINATION)]:
            st = others[code].steps.filter(category=cat).first()
            st.status, st.date, st.place = J.UPCOMING, W(today), cs.name
            st.confirmed_by_professional, st.created_by = True, sante
            st.save()

        # ---- tâches de l'agent communautaire
        T = CommunityTask
        for fam, task, place, kind, st in [
            ("F-021", "Rappeler le rendez-vous de suivi", "Quartier A (démo)", "RAPPEL", T.Status.TODO),
            ("F-009", "Visite d'accompagnement", "Quartier B (démo)", "VISITE", T.Status.PLANNED),
            ("F-014", "Faire écouter un conseil audio", "Quartier A (démo)", "AUDIO", T.Status.DONE),
            ("F-007", "Aider à retrouver le centre d'éveil", "Quartier C (démo)", "AIDE", T.Status.TODO),
            ("F-018", "Relayer le rappel de consultation (famille sans smartphone)", "Quartier A (démo)",
             "RAPPEL", T.Status.TODO),
            ("F-003", "Visite de suivi après orientation", "Quartier B (démo)", "VISITE", T.Status.TODO),
        ]:
            T.objects.create(agent=agent, family_label=fam, task=task, place=place, kind=kind,
                             due_date=W(today), status=st)

        # ---- contenus
        admin_user = User.objects.get(username="admin")
        for row in CONTENTS:
            title, summary, body, cat, lang, a, b, ok, audio = row[:9]
            audience = row[9] if len(row) > 9 else "ENFANT"
            Content.objects.create(
                title=title, summary=summary, body=body, category=cat, language=lang, min_age_months=a,
                max_age_months=b, has_audio=audio, is_demo=True, audience=audience,
                status=Content.Status.VALIDATED if ok else Content.Status.DRAFT,
                validated_by=admin_user if ok else None, validated_at=now if ok else None,
            )

        # ---- Akouvi : un rendez-vous passé non confirmé, à régulariser (ton bienveillant)
        nutri_user = User.objects.get(username="nutrition")
        JourneyStep.objects.create(
            child=ama, title="Séance conseil nutrition", category=Category.NUTRITION, status=J.UPCOMING,
            date=W(today - timedelta(days=3)), time=time(9, 30), place=nutri.name, structure=nutri,
            note="Fixée par le service de nutrition", confirmed_by_professional=True, created_by=nutri_user)
        Child.objects.filter(pk=ama.pk).update(first_name="Ama")
        JourneyStep.objects.filter(child=ama, category=Category.VACCINATION).update(time=time(8, 30), structure=cs,
                                                                                   priority=JourneyStep.Priority.HAUTE)
        # Naissance d'Ama déjà enregistrée à la mairie (dossier clôturé dans les semaines qui ont suivi la naissance)
        rec_ama = BirthRecord.objects.create(
            reference="NAI-001", child=ama, health_structure=cs, mairie=mairie_st, birth_date=ama.birth_date,
            birth_place=cs.name, parent_name="Akouvi", status=BirthRecord.Status.CLOSED, created_by=sante,
            handled_by=mairie, created_at=at(W(ama_birth + timedelta(days=1))))
        for st_, note, days in [("REGISTERED", "Fiche créée par le centre de santé", 1),
                                ("SENT", f"Transmise à {mairie_st.name}", 2), ("RECEIVED", "", 6),
                                ("CONFIRMED", "Enregistrement confirmé", 15), ("CLOSED", "", 19)]:
            add_history(rec_ama, st_, sante if st_ in ("REGISTERED", "SENT") else mairie, note,
                        at=at(W(ama_birth + timedelta(days=days)), 9 + days % 6))
        rec_ama.save()
        BirthRecord.objects.filter(pk=rec_ama.pk).update(updated_at=at(W(ama_birth + timedelta(days=19))))
        JourneyStep.objects.filter(child=ama, category=Category.VACCINATION).update(date=W(today + timedelta(days=6)))

        # ---- Efua : enceinte (7e mois déclaré), suivie par la sage-femme
        efua_declared = W(today - timedelta(days=120))
        efua_g = Child.objects.create(parent=efua, code="025", stage=Child.Stage.GROSSESSE, first_name="",
                                      expected_date=today + timedelta(days=75), consent_sharing=True,
                                      consent_date=at(efua_declared))
        Child.objects.filter(pk=efua_g.pk).update(created_at=at(efua_declared), commune=A, quartier="Quartier A",
                                                  followed_structure=maternite, midwife=sagefemme,
                                                  midwife_since=at(W(efua_declared + timedelta(days=3))))
        build_default_journey(efua_g, created_by=efua)
        JourneyStep.objects.filter(child=efua_g, title="Grossesse déclarée").update(date=efua_declared)
        JourneyStep.objects.create(child=efua_g, title="Consultation prénatale", category=Category.PRENATAL, status=J.DONE,
                                   date=W(today - timedelta(days=28)), time=time(10, 0), place=maternite.name, structure=maternite,
                                   note="Confirmée par la sage-femme", confirmed_by_professional=True, created_by=sagefemme)
        conv = Conversation.objects.create(parent=efua, structure=maternite, child=efua_g, subject="Prochaine consultation",
                                           created_at=now - timedelta(days=2), updated_at=now - timedelta(hours=3))
        Message.objects.create(conversation=conv, sender=efua, from_family=True, created_at=now - timedelta(days=2),
                               read_at=now - timedelta(days=2), body="Bonjour, je suis au 7e mois. Quand dois-je revenir pour ma consultation ?")
        Message.objects.create(conversation=conv, sender=sagefemme, from_family=False, created_at=now - timedelta(days=1, hours=20),
                               read_at=now - timedelta(days=1), body="Bonjour Efua, je regarde les disponibilités et je vous propose un rendez-vous ici très vite.")
        Message.objects.create(conversation=conv, sender=efua, from_family=True, created_at=now - timedelta(hours=3),
                               body="Merci. Je suis disponible le matin. Que dois-je apporter ?")

        # ---- Kafui : nouveau-né (20 jours), dossier de naissance en attente d'informations à la mairie
        kossi_birth = today - timedelta(days=20)
        kossi_declared = W(kossi_birth - timedelta(days=200))
        kossi = Child.objects.create(parent=kafui, code="022", stage=Child.Stage.GROSSESSE, first_name="",
                                     expected_date=kossi_birth, consent_sharing=True, consent_date=at(kossi_declared))
        Child.objects.filter(pk=kossi.pk).update(created_at=at(kossi_declared))
        build_default_journey(kossi, created_by=kafui)
        JourneyStep.objects.filter(child=kossi, title="Grossesse déclarée").update(date=kossi_declared)
        rec = record_birth(child=kossi, birth_date=kossi_birth, first_name="Kossi", birth_place=cs.name,
                           user=sante, mairie=mairie_st)
        advance_birth(rec, "receive", mairie)
        advance_birth(rec, "request_info", mairie,
                      note="Merci de présenter la pièce d'identité d'un parent au service de l'état civil (démonstration).")
        # Dossier déclaré le lendemain de la naissance, puis traité par la mairie les jours suivants
        offsets = {"REGISTERED": (1, 9), "SENT": (1, 10), "RECEIVED": (3, 11), "INCOMPLETE": (5, 15)}
        rec.history = [{**h, "at": at(W(kossi_birth + timedelta(days=offsets[h["status"]][0])), offsets[h["status"]][1]).isoformat()}
                       if h["status"] in offsets else h for h in rec.history]
        rec.save()
        BirthRecord.objects.filter(pk=rec.pk).update(created_at=at(W(kossi_birth + timedelta(days=1)), 9),
                                                     updated_at=at(W(kossi_birth + timedelta(days=5)), 15))

        # ---- Demandes de familles
        r1 = create_request(parent=other_parents[2], to_structure=social, kind=ServiceRequest.Kind.SOCIAL,
                            category="Difficultés administratives", child=others["009"],
                            message="Besoin d'aide pour constituer un dossier.", contact="Rappeler le matin")
        advance_request(r1, "progress", soc, reply="Nous vous recevons jeudi matin au service social (démo).")
        create_request(parent=other_parents[3], to_structure=Structure.objects.get(name="Jardin d'enfants Soleil (démo)"),
                       kind=ServiceRequest.Kind.INSCRIPTION, category="Inscription en petite section", child=others["016"],
                       message="Enfant de 4 ans, la famille habite Adidogomé.")
        create_request(parent=other_parents[4], to_structure=petits_pas, kind=ServiceRequest.Kind.INSCRIPTION,
                       category="Accueil en crèche", child=others["018"], message="Accueil souhaité le matin.")
        # Demande de suivi en attente : la sage-femme l'accepte pendant la démonstration
        mawu = Child.objects.create(parent=other_parents[0], code="027", stage=Child.Stage.GROSSESSE, first_name="",
                                    expected_date=today + timedelta(days=150), consent_sharing=True, consent_date=now,
                                    commune=A, quartier="Quartier B")
        build_default_journey(mawu, created_by=other_parents[0])
        create_request(parent=other_parents[0], to_structure=maternite, kind=ServiceRequest.Kind.SUIVI,
                       category="Suivi de grossesse", child=mawu,
                       message="Je souhaite être suivie près de chez moi, de préférence le matin.")

        # Naissance transmise à la mairie, pas encore acceptée : la mairie ne voit qu'une demande minimale
        # (référence, centre de santé) ; un agent l'accepte pendant la démonstration.
        yawo = Child.objects.create(parent=other_parents[1], code="030", stage=Child.Stage.GROSSESSE, first_name="",
                                    expected_date=today - timedelta(days=3), consent_sharing=True, consent_date=now,
                                    commune=A, quartier="Quartier A")
        build_default_journey(yawo, created_by=other_parents[1])
        record_birth(child=yawo, birth_date=today - timedelta(days=3), first_name="Yawo", birth_place=cs.name,
                     user=sante, mairie=mairie_st)
        Child.objects.exclude(commune="").update(ville="Lomé")
        Child.objects.exclude(birth_commune="").update(birth_ville="Lomé")

        # Notes et avis de familles sur les établissements de santé (tous fictifs, rédigés pour la démonstration)
        hopital = Structure.objects.get(name="Hôpital de district · maternité (démo)")
        espoir = Structure.objects.get(name="Clinique privée Espoir (démo)")
        for author, st, rating, comment in [
            (other_parents[2], maternite, 5, "Accueil chaleureux, les consultations commencent à l'heure (avis fictif)."),
            (other_parents[3], maternite, 4, "Sages-femmes à l'écoute ; il faut venir tôt le matin (avis fictif)."),
            (other_parents[4], hopital, 3, "Personnel accueillant mais longue attente (avis fictif)."),
            (other_parents[5], espoir, 4, ""),
        ]:
            StructureReview.objects.create(structure=st, author=author, rating=rating, comment=comment)

        for u, action, res, ref in [(sante, "list", "referral", ""), (presco, "view", "referral", "ORI-014"),
                                    (soc, "list", "referral", ""), (akouvi, "login", "session", "")]:
            AccessLog.objects.create(user=u, action=action, resource=res, object_ref=ref)
        # Journal réaliste : les accès sont étalés sur les 7 derniers jours, aux heures de bureau.
        logs = list(AccessLog.objects.order_by("id"))
        for i, log in enumerate(logs):
            day = W(today - timedelta(days=7 - (i * 7) // max(len(logs), 1)))
            AccessLog.objects.filter(pk=log.pk).update(
                created_at=timezone.make_aware(datetime.combine(day, time(8 + (i * 3) % 9, (i * 17) % 60))))
        User.objects.filter(username="akouvi").update(last_login=AccessLog.objects.filter(user=akouvi).order_by("-created_at")
                                                      .values_list("created_at", flat=True).first())

        self.stdout.write(self.style.SUCCESS(
            f"Données fictives chargées. Mot de passe commun : {PASSWORD} "
            "(akouvi, efua, kafui, sante, sagefemme, mairie, agent, prescolaire, creche, social, nutrition, admin)"))
