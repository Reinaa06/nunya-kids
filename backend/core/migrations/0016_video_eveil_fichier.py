from django.db import migrations, models

# Première vidéo d'éveil en fichier : la famille peut la garder sur son téléphone et la regarder sans internet.
# « Giraffes at Artis » (girafes au zoo Artis d'Amsterdam, 52 s, sans paroles), par Uusijani, Wikimedia Commons,
# licence CC0 (domaine public, aucune attribution obligatoire), vérifiée le 8 décembre 2026 :
# https://commons.wikimedia.org/wiki/File:Giraffes_at_Artis.ogv
# Version allégée 480p (WebM VP9, 5,5 Mo) servie par Wikimedia, qui autorise la lecture depuis un autre site (CORS).
# Même vidéo dans frontend/src/app/core/demo/demo-db.ts.
FILE_URL = ("https://upload.wikimedia.org/wikipedia/commons/transcoded/e/ec/Giraffes_at_Artis.ogv/"
            "Giraffes_at_Artis.ogv.480p.vp9.webm")


def load(apps, schema_editor):
    Video = apps.get_model("core", "Video")
    if not Video.objects.filter(file_url=FILE_URL).exists():
        Video.objects.create(title="Les girafes au zoo (sans paroles)", file_url=FILE_URL, category="ANIMAUX",
                             language="FR", audience="ENFANT", source="Uusijani, Wikimedia Commons (CC0)")


def unload(apps, schema_editor):
    apps.get_model("core", "Video").objects.filter(file_url=FILE_URL).delete()


class Migration(migrations.Migration):
    dependencies = [("core", "0015_videos_grossesse")]
    operations = [
        migrations.AlterField(
            model_name="video",
            name="category",
            field=models.CharField(choices=[("CHANSON", "Chansons"), ("CHIFFRES", "Chiffres"), ("LETTRES", "Lettres"),
                                            ("COULEURS", "Couleurs"), ("CORPS", "Corps et hygiène"), ("ANIMAUX", "Animaux"),
                                            ("GROSSESSE", "Grossesse")], default="CHANSON", max_length=10),
        ),
        migrations.RunPython(load, unload),
    ]
