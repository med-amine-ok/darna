"""
Split the staff role in two: super admins and admins (BR-STF-01).

- ``super_admin`` gets every permission.
- ``admin`` loses ``team.manage`` (admin accounts) and ``audit.view`` (activity log).
- The staff active today had every permission, so they become super admins:
  nobody who runs the team is locked out. Accounts made later are admins.
"""

from django.db import migrations

SUPER_ADMIN_ONLY = ["team.manage", "audit.view"]


def split(apps, schema_editor):
    """Grant the permissions of both roles and promote the active staff."""
    StaffPermission = apps.get_model("accounts", "StaffPermission")
    StaffRolePermission = apps.get_model("accounts", "StaffRolePermission")
    StaffProfile = apps.get_model("accounts", "StaffProfile")
    for permission in StaffPermission.objects.all():
        StaffRolePermission.objects.get_or_create(role="super_admin", permission=permission)
    StaffRolePermission.objects.filter(role="admin", permission_id__in=SUPER_ADMIN_ONLY).delete()
    StaffProfile.objects.filter(role="admin", status="active", user__is_staff=True).update(role="super_admin")


def merge(apps, schema_editor):
    """Back to one role, admin, with every permission (reverse migration)."""
    StaffPermission = apps.get_model("accounts", "StaffPermission")
    StaffRolePermission = apps.get_model("accounts", "StaffRolePermission")
    StaffProfile = apps.get_model("accounts", "StaffProfile")
    for code in SUPER_ADMIN_ONLY:
        permission = StaffPermission.objects.filter(code=code).first()
        if permission is not None:
            StaffRolePermission.objects.get_or_create(role="admin", permission=permission)
    StaffProfile.objects.filter(role="super_admin").update(role="admin")
    StaffRolePermission.objects.filter(role="super_admin").delete()


class Migration(migrations.Migration):
    """Data migration: super admin and admin roles."""

    dependencies = [("accounts", "0012_staff_super_admin_username")]

    operations = [migrations.RunPython(split, merge)]
