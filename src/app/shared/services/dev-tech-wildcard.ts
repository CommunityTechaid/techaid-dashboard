/**
 * The `dev:tech` permission (Auth0 role DEVELOPER): near-full access for developers in local and
 * UAT builds, nothing extra in production. Mirrors `DevTechWildcard` in techaid-server
 * SecurityConfig.kt, which grants the same on the API when AUTH_DEV_TECH_WILDCARD is on.
 *
 * The dashboard expands it only when the build's `dev_tech_wildcard` environment flag is true
 * (never in environment.prod.ts). It only decides which screens show; the server still enforces.
 * dev-tech-wildcard-ui.spec.ts fails if the app checks a permission that is in neither list.
 *
 * No imports, so the e2e spec can load it directly.
 */
export const DEV_TECH_PERMISSION = 'dev:tech';

/** Every permission the dashboard checks, except user management. */
export const DEV_TECH_UI_PERMISSIONS: readonly string[] = [
  'app:admin',
  'app:bulkedit',
  'read:content',
  'write:content',
  'read:donorParents',
  'write:donorParents',
  'delete:donorParents',
  'read:donors',
  'write:donors',
  'delete:donors',
  'admin:donors',
  'read:kits',
  'write:kits',
  'delete:kits',
  'admin:kits',
  'read:organisations',
  'write:organisations',
  'delete:organisations',
  'admin:organisations',
  'read:requests',
  'write:requests',
  'delete:requests',
  'read:referees',
  'write:referees',
  'delete:referees',
  'admin:referees',
  'read:emails',
];

/**
 * Deliberately left out, as on the server (which also excludes write/delete of users): the Auth0
 * tenant is shared by every environment, so user management in UAT can change production roles.
 * Only permissions the dashboard actually checks belong here (staff-permissions-coverage.spec.ts
 * scans for them).
 */
export const DEV_TECH_EXCLUDED: readonly string[] = ['read:users'];

/** The permissions a token grants once `dev:tech` is expanded (when `wildcard` is on). */
export function expandDevTech(permissions: readonly string[], wildcard: boolean): string[] {
  if (!wildcard || !permissions.includes(DEV_TECH_PERMISSION)) return [...permissions];
  return [...new Set([...permissions, ...DEV_TECH_UI_PERMISSIONS])];
}
