import { inject } from '@angular/core';
import { CanActivateFn } from '@angular/router';
import { map } from 'rxjs/operators';
import { ConfigService } from './config.service';
import { FeatureFlagService, PUBLIC_PAGES_MOVED_FLAG } from './feature-flag.service';

/**
 * Retires the dashboard's own public pages (/organisation-device-request, /delivery-booking) once
 * the `public-pages-moved` flag is on: the visitor is sent to the same path and query on the
 * standalone public app (`public_app_url`, request.communitytechaid.org.uk in production). Old
 * links, bookmarks and the Wix iframe keep working. Flag off, a failed flag read, or no URL
 * configured: the page shows as before.
 *
 * A full-page `location.replace`, not a router navigation: the target is another site, and the
 * replaced history entry means Back does not bounce the visitor straight into the redirect again.
 */
export const publicPagesMovedGuard: CanActivateFn = (_route, state) => {
  const flags = inject(FeatureFlagService);
  const target = inject(ConfigService).environment.public_app_url;
  return flags.isEnabled(PUBLIC_PAGES_MOVED_FLAG).pipe(
    map((moved) => {
      if (!moved || !target) return true;
      window.location.replace(target.replace(/\/$/, '') + state.url);
      return false;
    }),
  );
};
