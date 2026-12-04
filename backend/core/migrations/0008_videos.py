from django.db import migrations, models

# Première sélection (vidéos publiques, lisibles au Togo et sur un autre site). L'administration peut la modifier.
# Même liste dans frontend/src/app/core/demo/demo-db.ts.
VIDEOS = [
    ("Bingo", "x5gan1pR_co", "CHANSON", "FR"),
    ("La Rumba 1, 2, 3", "5cGpPs05W8A", "CHIFFRES", "FR"),
    ("Mes 10 petits doigts", "GNqPZJsdQ4w", "CHIFFRES", "FR"),
    ("La chanson de l'alphabet", "YkFXGlHCn_o", "LETTRES", "FR"),
    ("La chanson des couleurs", "BQXUWkcgbDk", "COULEURS", "FR"),
    ("Tête, épaules, genoux et pieds", "4Hieb4Oti8k", "CORPS", "FR"),
    ("Je me lave les mains", "fQC_oU0NbFA", "CORPS", "FR"),
    ("Les jours de la semaine", "E38o7eQ4fOc", "CHANSON", "FR"),
    ("Les enfants de Denouvimé", "DKgKjgsOjY8", "CHANSON", "FR"),
    ("Soukoulou, l'école", "Q-Dy77rn9Jo", "CHANSON", "GEJ"),
    ("Vivina", "l2OEREjKXw0", "CHANSON", "GEJ"),
    ("Ekpon le lion est malade", "QVNPMg1GLpw", "CHANSON", "GEJ"),
    ("Tutu Gbovi", "Sxd2pA2lahc", "CHANSON", "EWE"),
    ("Toboli", "_ysQF5B_7gI", "CHANSON", "EWE"),
    ("Brille, petite étoile", "UdiX2K5YxZ0", "CHANSON", "EWE"),
]


def load(apps, schema_editor):
    Video = apps.get_model("core", "Video")
    Video.objects.bulk_create(
        [Video(title=t, youtube_id=y, category=c, language=lang) for t, y, c, lang in VIDEOS])


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0007_donnees_personnelles"),
    ]

    operations = [
        migrations.CreateModel(
            name="Video",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("title", models.CharField(max_length=80)),
                ("youtube_id", models.CharField(max_length=11, unique=True)),
                ("category", models.CharField(choices=[
                    ("CHANSON", "Chansons"), ("CHIFFRES", "Chiffres"), ("LETTRES", "Lettres"),
                    ("COULEURS", "Couleurs"), ("CORPS", "Corps et hygiène")], default="CHANSON", max_length=10)),
                ("language", models.CharField(choices=[
                    ("FR", "Français"), ("EWE", "Éwé"), ("KBP", "Kabyè"), ("GEJ", "Mina")], default="FR", max_length=3)),
            ],
            options={"ordering": ["id"]},
        ),
        migrations.RunPython(load, migrations.RunPython.noop),
    ]
