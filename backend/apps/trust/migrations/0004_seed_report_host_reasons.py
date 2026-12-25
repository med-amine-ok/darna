"""Add the reasons for reporting a host; reasons already in the catalogue are left as they are."""

from django.db import migrations


def seed(apps, schema_editor):
    """Create the ``report_host`` rows of ``apps.trust.reason_data.REASONS`` that are missing."""
    from apps.trust.reason_data import REASONS

    model = apps.get_model("trust", "ReasonCode")
    for order, (action, code, labels, _texts) in enumerate(REASONS):
        if action == "report_host":
            model.objects.get_or_create(action=action, code=code, defaults={
                "label_en": labels[0], "label_fr": labels[1], "label_ar": labels[2], "sort_order": order,
            })


class Migration(migrations.Migration):
    """Data migration: ``report_host`` reasons in English, French and Arabic."""

    dependencies = [("trust", "0003_host_report")]

    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
