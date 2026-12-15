import { Injectable, afterNextRender } from '@angular/core';
// Type-only: the SDK itself (~240 kB) is loaded with a dynamic import() so it lands in its own
// lazy chunk instead of the eagerly-loaded main bundle.
import type { ApplicationInsights, IExceptionTelemetry } from '@microsoft/applicationinsights-web';
import { Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs/operators';

declare const window: Window & { __env?: { appInsightsConnectionString?: string } };

type Telemetry = (ai: ApplicationInsights) => void;

const CLOUD_ROLE = 'techaid-dashboard';

/** Upper bound on calls buffered while the SDK loads, so a stuck import cannot grow without limit. */
const MAX_PENDING = 100;

/**
 * Application Insights, loaded lazily.
 *
 * The SDK is only fetched when `window.__env.appInsightsConnectionString` is set (deploy-time
 * `assets/env.js`), and only once the first render is done. Page views and
 * exceptions that happen before it is ready are buffered and sent once it loads, so the first
 * navigation is still tracked. A failed import is logged and telemetry is dropped; it never breaks
 * the app.
 */
@Injectable({ providedIn: 'root' })
export class AppInsightsService {
  private appInsights: ApplicationInsights | null = null;
  private pending: Telemetry[] | null = null;

  constructor(private router: Router) {
    const connectionString = window.__env?.appInsightsConnectionString;
    if (!connectionString) {
      return;
    }
    this.pending = [];

    // Subscribe now, not when the SDK arrives, so the first NavigationEnd is not missed.
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd)
    ).subscribe((event: NavigationEnd) => {
      this.send(ai => ai.trackPageView({ uri: event.urlAfterRedirects }));
    });

    // Straight after the first render, not on idle: the SDK only records API calls made once it
    // has patched fetch/XHR, and a visitor who leaves within the idle wait would lose their
    // landing page view. The import is async, so it still does not block that first render.
    afterNextRender(() => void this.load(connectionString));
  }

  /** `properties` become custom dimensions on the exception row (`Properties` in Log Analytics). */
  trackException(error: Error, properties?: Record<string, string>): void {
    const exception: IExceptionTelemetry = { exception: error, properties };
    this.send(ai => ai.trackException(exception));
  }

  private send(call: Telemetry): void {
    if (this.appInsights) {
      call(this.appInsights);
    } else if (this.pending && this.pending.length < MAX_PENDING) {
      this.pending.push(call);
    }
  }

  private async load(connectionString: string): Promise<void> {
    try {
      const { ApplicationInsights } = await import('@microsoft/applicationinsights-web');
      const ai = new ApplicationInsights({
        config: {
          connectionString,
          enableAutoRouteTracking: false,
          // Don't download Microsoft's remote SDK config (js.monitor.azure.com). The SDK obeys it,
          // so Microsoft can switch on new behaviour in our app: on 2026-12-14 it turned on SDK
          // stats calls to *.stats.monitor.azure.com, which our CSP blocks (#471). blkCdnCfg is the
          // CfgSync plugin's switch that skips the fetch.
          extensionConfig: { AppInsightsCfgSyncPlugin: { blkCdnCfg: true } }
        }
      });
      ai.loadAppInsights();
      // Label browser rows (`AppRoleName` in Log Analytics): production shares its resource with
      // the API, whose rows are `techaid-api`; without this the dashboard's role name is empty.
      ai.addTelemetryInitializer(item => {
        item.tags = item.tags ?? [];
        item.tags['ai.cloud.role'] = CLOUD_ROLE;
      });
      this.appInsights = ai;
      const queued = this.pending ?? [];
      this.pending = null;
      queued.forEach(call => call(ai));
    } catch (err) {
      this.pending = null;
      console.warn('Application Insights failed to load; telemetry is disabled for this session.', err);
    }
  }
}
