"""v3 : synchronisation hors connexion (dates de modification, actions déjà traitées) et kabyè."""
import django.db.models.deletion
import django.utils.timezone
from django.conf import settings
from django.db import migrations, models

LANGUAGES = [("FR", "Français"), ("EWE", "Éwé"), ("KBP", "Kabyè")]


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0002_grossesse_naissance_messagerie"),
    ]

    operations = [
        migrations.AlterField(model_name="user", name="preferred_language",
                              field=models.CharField(choices=LANGUAGES, default="FR", max_length=3)),
        migrations.AlterField(model_name="content", name="language",
                              field=models.CharField(choices=LANGUAGES, default="FR", max_length=3)),
        migrations.AddField(model_name="journeystep", name="updated_at",
                            field=models.DateTimeField(auto_now=True, default=django.utils.timezone.now),
                            preserve_default=False),
        migrations.AddField(model_name="reminder", name="updated_at",
                            field=models.DateTimeField(auto_now=True, default=django.utils.timezone.now),
                            preserve_default=False),
        migrations.AddField(model_name="referral", name="updated_at",
                            field=models.DateTimeField(auto_now=True, default=django.utils.timezone.now),
                            preserve_default=False),
        migrations.CreateModel(
            name="ProcessedAction",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("client_id", models.CharField(max_length=64, unique=True)),
                ("method", models.CharField(max_length=8)),
                ("path", models.CharField(max_length=200)),
                ("status_code", models.PositiveSmallIntegerField()),
                ("response", models.JSONField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="+",
                                           to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ["-created_at"]},
        ),
    ]
