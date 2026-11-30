from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0029_vendorquestionnairelink")]

    operations = [
        migrations.CreateModel(
            name="QuestionNote",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("question_id", models.CharField(max_length=100, unique=True)),
                ("text", models.TextField(blank=True)),
                ("updated_by", models.CharField(blank=True, max_length=150)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
        ),
    ]
