import { environment } from '@env/environment';
import { expandDevTech } from './dev-tech-wildcard';

/**
 * The permissions an Auth0 access token grants in this build: its `permissions` claim, with
 * `dev:tech` expanded when the environment's `dev_tech_wildcard` flag is on (see
 * dev-tech-wildcard.ts). An unreadable token degrades to "no permissions".
 *
 * The one place the dashboard reads permissions from a token; UserState and the route guards
 * all use it, so they cannot disagree.
 */
export function permissionsFromToken(token: string): string[] {
  let claim: string[];
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    claim = Array.isArray(payload?.permissions) ? payload.permissions : [];
  } catch {
    return [];
  }
  return expandDevTech(claim, !!environment.dev_tech_wildcard);
}
