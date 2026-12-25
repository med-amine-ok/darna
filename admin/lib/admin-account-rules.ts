/** Rules of a new admin account, the same as the backend's (apps/accounts/serializers.py StaffCreateSerializer). */
export const ADMIN_USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$/;
export const ADMIN_PASSWORD_MIN = 12;
export const ADMIN_PASSWORD_MAX = 256;
