import { Component, OnInit, OnDestroy, ChangeDetectionStrategy, signal } from '@angular/core';
import { ActivatedRoute, Router, NavigationEnd, RouterOutlet } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { RouterNavigation } from '@ngxs/router-plugin';
import { Store, Actions, ofAction } from '@ngxs/store';
import { Subscription } from 'rxjs';
import { APP_VERSION } from '@env/version';
import { Title } from '@angular/platform-browser';
import { filter, map, switchMap, take } from "rxjs/operators";
import { Apollo } from 'apollo-angular';
import gql from 'graphql-tag';
import { AppInsightsService } from '@app/shared/services/app-insights.service';
import { ConfigService } from '@app/shared/services/config.service';
import { NgProgressbar } from 'ngx-progressbar';
import { NgProgressRouter } from 'ngx-progressbar/router';
import { NgProgressHttp } from 'ngx-progressbar/http';
import { AppSidebar } from './components/app-sidebar/app.sidebar.component';
import { AppHeader } from './components/app-header/app.header.component';
import { BackendStatusService, BackendStatus } from '@app/shared/services/backend-status.service';
import { AuthenticationService } from '@app/shared/services/authentication.service';
import { LayoutService } from '@app/shared/services/layout.service';
import { AccessSessionService } from '@app/shared/services/access-session.interceptor';

interface ApiBuildInfo {
  version: string | null;
  commit: string | null;
  time: string | null;
}

const BUILD_INFO_QUERY = gql`
  query buildInfo {
    buildInfo {
      version
      commit
      time
    }
  }
`;

/** '6.3.0 (abc1234) 2026-12-18', or 'unavailable' when the server sent no version. */
export function formatApiVersion(info: ApiBuildInfo | null | undefined): string {
  if (!info?.version) return 'unavailable';
  const commit = info.commit ? ` (${info.commit})` : '';
  const time = info.time ? ' ' + info.time.replace(/T.*/, '') : '';
  return `${info.version}${commit}${time}`;
}

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrls: ['./app.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgProgressbar, NgProgressRouter, NgProgressHttp, AppSidebar, AppHeader, RouterOutlet]
})
export class AppComponent implements OnInit, OnDestroy {
  private actionSub: Subscription;
  version = APP_VERSION;
  // Signals: written from subscriptions and a timer, so they repaint without zone.js (#115).
  readonly apiVersion = signal('');
  readonly backendStatus = signal<BackendStatus>('checking');
  readonly authLoading = signal(true);
  readonly showInterstitial = signal(false);
  private interstitialTimer: any;
  private readonly INTERSTITIAL_GRACE_MS = 1000;

  constructor(
    private toastr: ToastrService,
    private store: Store,
    private actions: Actions,
    private titleService: Title,
    private router: Router,
    private activatedRoute: ActivatedRoute,
    private appInsights: AppInsightsService,
    private config: ConfigService,
    readonly backendStatusService: BackendStatusService,
    private authService: AuthenticationService,
    private layout: LayoutService,
    private apollo: Apollo,
    readonly accessSession: AccessSessionService
  ) {
    titleService.setTitle("TaDa");

    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd),
      map(() => {
          let child = this.activatedRoute.firstChild;
          while (child) {
              if (child.firstChild) {
                  child = child.firstChild;
              } else if (child.snapshot.data && child.snapshot.data['title']) {
                  return child.snapshot.data['title'];
              } else {
                  return null;
              }
          }
          return null;
      })
    ).subscribe( (data: any) => {
        if (data) {
            this.titleService.setTitle('TaDa - ' + data);
        }
    });
  }

  ngOnInit() {
    this.layout.init();
    this.actionSub = this.actions.pipe(ofAction(RouterNavigation)).subscribe(({ event }) => this.handleAction(event));

    this.actionSub.add(
      this.authService.isLoading$.subscribe(loading => {
        this.authLoading.set(loading);
        this.updateInterstitial();
      })
    );

    this.actionSub.add(
      this.backendStatusService.status$.subscribe(status => {
        this.backendStatus.set(status);
        if (status === 'error' && !this.apiVersion()) this.apiVersion.set('unavailable');
        this.updateInterstitial();
      })
    );

    // The API version for the footer's "Version Info" tooltip. Asked for only once signed in, with
    // the token: the server gives anonymous callers an empty BuildInfo, so the public cannot read
    // the exact build. The anonymous readiness probe (BackendStatusService) asks for no version.
    this.actionSub.add(
      this.authService.isAuthenticated$.pipe(
        filter(Boolean),
        take(1),
        switchMap(() => this.apollo.query<{ buildInfo: ApiBuildInfo | null }>({ query: BUILD_INFO_QUERY, fetchPolicy: 'network-only' })),
      ).subscribe({
        next: result => this.apiVersion.set(formatApiVersion(result.data?.buildInfo)),
        error: () => this.apiVersion.set('unavailable'),
      })
    );

    this.backendStatusService.startCheck();
  }

  reload() {
    window.location.reload();
  }

  scrollToTop(event: Event) {
    event.preventDefault();
    this.layout.scrollToTop();
  }

  handleAction(action) {
    if (action.state && action.state.root && action.state.root.queryParams.advanced) {
      const html = `
        <small>
          <p>We trust you have received the usual lecture from the System Administrator.</p>
          <hr />
          <p>With great power comes great responsibility</p>
        </small>
      `;
      this.toastr.warning(html, 'Advanced Mode Activated', {
        enableHtml: true,
        timeOut: 15000
      });
    }
  }

  ngOnDestroy() {
    if (this.actionSub) {
      this.actionSub.unsubscribe();
    }
    clearTimeout(this.interstitialTimer);
    this.backendStatusService.cleanup();
  }

  private updateInterstitial() {
    const loading = this.authLoading() || this.backendStatus() === 'checking';
    if (loading) {
      if (!this.showInterstitial() && !this.interstitialTimer) {
        this.interstitialTimer = setTimeout(() => {
          this.interstitialTimer = null;
          this.showInterstitial.set(true);
        }, this.INTERSTITIAL_GRACE_MS);
      }
    } else {
      clearTimeout(this.interstitialTimer);
      this.interstitialTimer = null;
      this.showInterstitial.set(false);
    }
  }

}
