from django.db import migrations

# Conseils aux femmes enceintes : vidéos publiques vérifiées le 8 décembre 2026 (titre et chaîne lus sur YouTube).
# L'intervenant n'est indiqué que lorsque le titre le nomme. Vidéos tournées en France : informations générales,
# elles ne remplacent jamais une consultation. L'administration peut les retirer.
# Même liste dans frontend/src/app/core/demo/demo-db.ts.
VIDEOS = [
    ("Le suivi de grossesse par une sage-femme", "pRvJ_OQ0kyA", "Sage-femme du centre hospitalier de Haguenau",
     "Coopération Hospitalière Nord Alsace (France)", "Suivi de grossesse"),
    ("Le suivi par la sage-femme, pendant et après la grossesse", "dVDUuACbopI", "",
     "CPAM du Val-de-Marne, Assurance maladie (France)", "Rôle de la sage-femme"),
    ("Grossesse : exercices et conseils", "RdT93olNiwc", "Céline Rumi, sage-femme", "Doctoome (France)",
     "Exercices et bien-être"),
]


def load(apps, schema_editor):
    Video = apps.get_model("core", "Video")
    for title, yid, speaker, source, theme in VIDEOS:
        if not Video.objects.filter(youtube_id=yid).exists():
            Video.objects.create(title=title, youtube_id=yid, category="GROSSESSE", language="FR", audience="GROSSESSE",
                                 speaker=speaker, source=source, theme=theme)


def unload(apps, schema_editor):
    apps.get_model("core", "Video").objects.filter(youtube_id__in=[v[1] for v in VIDEOS]).delete()


class Migration(migrations.Migration):
    dependencies = [("core", "0014_villes_avis_creneaux_mairie")]
    operations = [migrations.RunPython(load, unload)]
