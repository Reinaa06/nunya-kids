"""Numéros de profil tirés au hasard avec chiffre de contrôle (les numéros existants restent valables)."""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0003_hors_connexion_langues"),
    ]

    operations = [
        migrations.AlterField(model_name="child", name="code",
                              field=models.CharField(max_length=10, unique=True, verbose_name="numéro de profil")),
    ]
