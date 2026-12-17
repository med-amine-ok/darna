"""
Add the ``users.edit`` staff permission (PATCH /admin/users/{id}) and grant it to the admin role (BR-STF-01).
"""

from django.db import migrations

CODE = "users.edit"
DESCRIPTION = "Correct a user's profile and contact details."


def seed(apps, schema_editor):
    """Create the permission and give it to the admin role."""
    StaffPermission = apps.get_model("accounts", "StaffPermission")
    StaffRolePermission = apps.get_model("accounts", "StaffRolePermission")
    permission, _ = StaffPermission.objects.update_or_create(code=CODE, defaults={"description": DESCRIPTION})
    StaffRolePermission.objects.get_or_create(role="admin", permission=permission)


def unseed(apps, schema_editor):
    """Remove the permission (reverse migration)."""
    apps.get_model("accounts", "StaffPermission").objects.filter(code=CODE).delete()


class Migration(migrations.Migration):
    """Data migration: users.edit staff permission."""

    dependencies = [("accounts", "0010_session_country")]

    operations = [migrations.RunPython(seed, unseed)]
