import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ConfigService } from './config.service';

/** Set once Cloudflare Access has refused a request; AppComponent then asks the user to reload. */
@Injectable({ providedIn: 'root' })
export class AccessSessionService {
  readonly expired = signal(false);
}

/**
 * Where the API is served from the dashboard's own host (a relative graphql_endpoint), that host may
 * be behind Cloudflare Access, whose session can end while a page is open. Only a page load can
 * renew it.
 *
 * `X-Requested-With` makes Access answer 401 instead of a cross-origin redirect to its login page,
 * which a background request can't follow. Its 401 is told apart from the API's by
 * `WWW-Authenticate: Cloudflare-Access` and passed on as a 403: the Auth0 session is not what
 * expired, so the 401 handling in graphql.module.ts must not send the user to Auth0 and lose the
 * page.
 */
export const accessSessionInterceptor: HttpInterceptorFn = (request, next) => {
  const endpoint = inject(ConfigService).environment.graphql_endpoint;
  if (request.url !== endpoint || !endpoint.startsWith('/')) {
    return next(request);
  }
  const session = inject(AccessSessionService);
  return next(request.clone({ setHeaders: { 'X-Requested-With': 'XMLHttpRequest' } })).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && err.status === 401
        && err.headers.get('WWW-Authenticate')?.startsWith('Cloudflare-Access')) {
        session.expired.set(true);
        return throwError(() => new HttpErrorResponse({
          status: 403, statusText: 'Access session expired', url: err.url ?? undefined, headers: err.headers,
        }));
      }
      return throwError(() => err);
    }),
  );
};
