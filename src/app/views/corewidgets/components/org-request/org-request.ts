import {
  AfterViewChecked,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Renderer2,
  ViewChild, OnInit, OnDestroy,
  ChangeDetectionStrategy,
  signal
} from '@angular/core';
import { concat, from, Observable, of, Subject, Subscription } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { toastError } from '@app/shared/utils/error-toast';
import gql from 'graphql-tag';
import { Apollo } from 'apollo-angular';
// import { FormGroup } from '@angular/forms';
import { catchError, debounceTime, distinctUntilChanged, switchMap, tap } from 'rxjs/operators';
import { errorText, graphQLErrorCodes, graphQLErrorMessages, isNetworkError } from '@app/shared/utils';
import { AbstractControl, UntypedFormGroup, ReactiveFormsModule } from '@angular/forms';
import { FormlyFieldConfig, FormlyFormOptions, FormlyModule } from '@ngx-formly/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Select } from '@ngxs/store';
import { UserState } from '@app/state/state.module';
import { User } from '@app/state/user/user.state';

import { AppLocalCSS } from './app-local-css.component';
import { PostcodeLocationStepComponent } from './postcode-location-step.component';
import { MembershipNoticeComponent } from './membership-notice.component';
import { MembershipBadgesComponent } from '@app/shared/membership/membership-badges.component';
import {
  MEMBERSHIP_FLAG, MEMBERSHIP_LIMIT_MARKERS, MEMBERSHIP_PUBLIC_SELECTION, MEMBERSHIP_SELECTION, MembershipNotice,
  MembershipOverLimitMode, MembershipPublic, membershipNotice,
} from '@app/shared/membership/membership';
import { FeatureFlagService, NATIVE_EQUALITIES_FLAG } from '@app/shared/services/feature-flag.service';
import { EqualitiesFormComponent } from '../equalities-form/equalities-form.component';
import { Borough, CORE_BOROUGHS } from '@app/shared/utils/boroughs';
import {
  availabilityNote,
  BoroughAvailability,
  BoroughAvailabilityService,
  narrowToAvailability,
} from '@app/shared/services/borough-availability.service';

declare let window: any;

const TYPEFORM_EMBED_JS = 'https://embed.typeform.com/next/embed.js';
const TYPEFORM_WIDGET_CSS = 'https://embed.typeform.com/next/css/widget.css';
let typeformEmbedPromise: Promise<void> | null = null;

/**
 * Loads the Typeform embed (script + stylesheet) once, only when the public request form needs it.
 * Typeform's evergreen embed script mutates upstream, so SRI pinning is not possible; script-src
 * CSP allowlisting is the compensating control. Do NOT set a crossorigin attribute: Typeform's CDN
 * sends no CORS headers, so adding it makes the browser block the resource entirely.
 */
function loadTypeformEmbed(): Promise<void> {
  if (typeformEmbedPromise) {
    return typeformEmbedPromise;
  }
  typeformEmbedPromise = new Promise<void>((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = TYPEFORM_WIDGET_CSS;
    document.head.appendChild(link);

    const script = document.createElement('script');
    script.src = TYPEFORM_EMBED_JS;
    script.onload = () => resolve();
    script.onerror = () => {
      typeformEmbedPromise = null;
      script.remove();
      link.remove();
      console.warn('Typeform embed failed to load');
      reject(new Error('Typeform embed failed to load'));
    };
    document.head.appendChild(script);
  });
  return typeformEmbedPromise;
}

/** What the server tells us when it refuses a request for exceeding the referrer's cap. */
export interface RequestLimitDetail {
  /** Null when the figure comes from the pre-form lookup, which deliberately does not expose the count. */
  open: number | null;
  /** The borough group the cap was counted against, or 'overall' for the ungrouped fallback. */
  scope: string;
  limit: number;
}

/**
 * These templates are interpolated straight into Formly `template` strings, which Angular renders
 * as raw HTML. The borough group name is admin-entered, so it is escaped rather than trusted.
 */
const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * The refusal shown to a referrer who is already at their open-request limit.
 *
 * This page used to say "It looks like you already have 3 open requests", with the three written
 * into the page. That number was correct only while the cap was a flat figure counted across every
 * borough. Since #179 the cap is set per borough group and can be overridden per organisation, so
 * a Tower Hamlets referrer (limit 1) was told they already had three requests when they had one.
 *
 * The numbers therefore come from the server's own error, which is the only place that knows what
 * was actually resolved — it has already applied the borough group and any organisation-level
 * exception, neither of which this page can see.
 *
 * `detail` of null means that error could not be parsed, and the copy then names no number at all.
 * That is deliberate: a refusal screen stating a false count is worse than one stating none, so a
 * change to the server's wording degrades to vague rather than to wrong.
 */
const requestLimitCopy = (detail: RequestLimitDetail | null): string => {
  const tail = 'Please wait for these to be fulfilled before making another.';
  // Same alert styling as membership-notice.component.ts.
  const banner = (paragraph: string) =>
    `<div class="cta-alert cta-alert-danger mb-3" role="alert">` +
    `<i class="fas fa-exclamation-triangle" aria-hidden="true"></i><div>${paragraph}</div></div>`;
  if (!detail) {
    return banner(`<p class="">It looks like you already have the maximum number of open requests for this area.</br> ${tail}</p>`);
  }
  if (detail.open === null) {
    // Pre-form lookup: only the verdict and the limit are public, never the count.
    return banner(`<p class="">It looks like you already have the maximum number of open requests for this area. The limit is ${detail.limit}.</br> ${tail}</p>`);
  }
  const requests = detail.open === 1 ? 'request' : 'requests';
  // 'overall' is the server's own word for the ungrouped fallback; naming it would read as a place.
  const where = detail.scope && detail.scope !== 'overall' ? ` for ${escapeHtml(detail.scope)}` : '';
  return banner(`<p class="">It looks like you already have ${detail.open} open ${requests}${where}. The limit is ${detail.limit}.</br> ${tail}</p>`);
};

const QUERY_CONTENT = gql`
  query findContent {
    post(where: {slug: {_eq: "/organisation-device-request"}}){
      id
      content
    }
  }`;


const AUTOCOMPLETE_REFERRING_ORGANISATION = gql`
  query findAutocompleteReferringOrgs($term: String) {
    referringOrganisationsPublic(where: {
      name: {
        _contains: $term
      },
      archived: {
        _eq: false
      }
    }){
      id
      name
    }
  }
`;

// techaid-server#336: the verdict (and the limit) only, never the open count. The legacy query is
// what an older server that lacks requestLimitStatus is sent. It is a separate document, not the
// same one with the field blanked out, because it must not declare $borough either: an unused
// variable makes the whole document invalid (graphql-java NoUnusedVariables), which would defeat
// the fallback. (graphql:check expands each interpolation independently, so a shared template
// with a conditional declaration cannot be validated.)
const findOrganisationContact = (membership: string) => gql`
  query findOrganisationContact($email: String, $refOrgId: Long, $borough: String) {
    referringOrganisationContactsPublic( where: {
      email: { _ilike: $email }
      referringOrganisation: { id: { _eq: $refOrgId } }
      archived: { _eq: false }
    }){
      id
      fullName
      ${membership}
      requestLimitStatus(borough: $borough) { atLimit limit }
    }
  }
`;

const findOrganisationContactLegacy = (membership: string) => gql`
  query findOrganisationContact($email: String, $refOrgId: Long) {
    referringOrganisationContactsPublic( where: {
      email: { _ilike: $email }
      referringOrganisation: { id: { _eq: $refOrgId } }
      archived: { _eq: false }
    }){
      id
      fullName
      ${membership}
    }
  }
`;

const createDeviceRequest = (membership: string) => gql`
  mutation createDeviceRequest($data: CreateDeviceRequestInput!) {
    createDeviceRequest(data: $data){
      id,
      correlationId
      ${membership}
    }
  }
`;

// Membership fields (techaid-server#311) are requested only while the membership flag is on.
// The allowance hangs off the referee lookup, which already requires the email to belong to the
// chosen organisation; that match is what lets an anonymous visitor see it.
const FIND_ORGANISATION_CONTACT = findOrganisationContact('');
const FIND_ORGANISATION_CONTACT_MEMBERSHIP = findOrganisationContact(MEMBERSHIP_PUBLIC_SELECTION);
// Fallbacks without the field, for a server that predates #336 and would reject the query.
const FIND_ORGANISATION_CONTACT_LEGACY = findOrganisationContactLegacy('');
const FIND_ORGANISATION_CONTACT_MEMBERSHIP_LEGACY = findOrganisationContactLegacy(MEMBERSHIP_PUBLIC_SELECTION);
const CREATE_DEVICE_REQUEST = createDeviceRequest('');
const CREATE_DEVICE_REQUEST_MEMBERSHIP = createDeviceRequest('membershipGraceIndex');

// Read separately from QUERY_ADMIN_CONFIG, which doubles as the cold-start health check and
// must keep working against a server without these fields.
const QUERY_MEMBERSHIP_CONFIG = gql`
  query findMembershipConfig {
    adminConfig {
      membershipOverLimitMode
      membershipGraceRequests
    }
  }
`;

// Admin form only (signed-in staff): the organisation's staff-facing allowance and contacts.
// #345: a narrow server query (name, allowance, membership contact names) readable with
// write:requests, so the hint does not need read:organisations.
const QUERY_ORG_MEMBERSHIP = gql`
  query findOrganisationMembership($id: ID!) {
    referringOrganisationMembershipHint(id: $id) {
      id
      name
      ${MEMBERSHIP_SELECTION}
      membershipContacts { id fullName }
    }
  }
`;

const QUERY_ADMIN_CONFIG = gql`
  query {
    adminConfig {
      canPublicRequestSIMCard
      canPublicRequestLaptop
      canPublicRequestPhone
      canPublicRequestBroadbandHub
      canPublicRequestTablet
      canPublicRequestDesktop
    }
  }
`;

@Component({
    selector: 'org-request',
    styleUrls: ['./org-request.scss'],
    templateUrl: './org-request.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [AppLocalCSS, ReactiveFormsModule, FormlyModule, PostcodeLocationStepComponent, MembershipNoticeComponent, MembershipBadgesComponent, EqualitiesFormComponent]
})

export class OrgRequestComponent implements AfterViewChecked, OnInit, OnDestroy {
  sub: Subscription;
  form: UntypedFormGroup = new UntypedFormGroup({});
  options: FormlyFormOptions = {};
  submitting = false;
  // Template state written from Apollo/flag/timer callbacks lives in signals so it repaints
  // without zone.js (#115). model, fields and options are formly's and stay plain.
  readonly content = signal<any>({});
  model: any = {
    showErrorState: false,
  };
  submited = false;
  readonly wardSubmitted = signal(false);
  responseId = null;
  public user: User;
  @Select(UserState.user) user$: Observable<User>;
  readonly isOrgAdmin = signal(false);

  //TODO: not the ideal way to refresh the form, but it'll do for now
  reloadCurrentPage() {
    window.location.reload();
  }


  isOrganisationExists = true;
  newOrganisationName = ""
  readonly showTypeform = signal(false);
  readonly typeformUnavailable = signal(false);
  /** The native-equalities-form flag. False until the flags load, and on any flag read failure. */
  readonly nativeEqualities = signal(false);
  /** Set when the native equalities form is showing: the created request's correlationId. */
  readonly equalitiesCorrelationId = signal<string | null>(null);
  borough = "";
  ward = "";
  unsupported = false;

  /** The accepted boroughs, from the flags. Passed to the postcode step so it can decide
   *  whether a resolved borough is one we actually take referrals from. */
  readonly supportedBoroughList = signal<Borough[]>([...CORE_BOROUGHS]);

  /** Every device type the admin config permits, before any borough narrowing. */
  private allDeviceOptions: { value: string; label: string }[] = [];

  /** Amber note shown when the confirmed borough offers fewer device types than usual. */
  readonly deviceAvailabilityNote = signal<string | null>(null);

  /**
   * Set once the request has been refused for hitting the referrer's open-request limit.
   *
   * The limit page replaces the form's field groups but leaves the surrounding page intact, so
   * without this the amber "in Tower Hamlets we can currently offer laptops only" note stayed
   * above it — telling someone what they can request on the very screen that has just told them
   * they cannot request anything. A flag rather than clearing the note itself, so a later
   * applyDeviceAvailability() cannot quietly bring it back.
   */
  readonly requestLimitReached = signal(false);

  /** Membership flag (techaid-server#311); off means nothing below is queried or shown. */
  readonly membershipEnabled = signal(false);
  /** Server config: what happens over the allowance. null until read, or if the read fails. */
  readonly membershipOverLimitMode = signal<MembershipOverLimitMode | null>(null);
  readonly membershipGraceRequests = signal<number | null>(null);
  /** The organisation's allowance, from the referee lookup. */
  readonly membershipAllowance = signal<MembershipPublic | null>(null);
  /** Staff form only: the organisation's membership record, for its name and contacts. */
  readonly adminOrgMembership = signal<any>(null);
  /** Set when the server refused the submit for the allowance, whatever the pre-check said. */
  readonly membershipServerBlocked = signal(false);
  /** The request page (Your client's needs) is showing. */
  readonly onRequestPage = signal(false);

  get membershipNoticeKind(): MembershipNotice {
    if (this.membershipServerBlocked()) {
      return 'block';
    }
    return membershipNotice(this.membershipAllowance(), this.membershipOverLimitMode());
  }

  /** Disables the request fieldset and Submit. Seam for a future staff override. */
  get membershipBlocked(): boolean {
    return this.membershipEnabled() && this.membershipNoticeKind === 'block';
  }

  get selectedOrganisationName(): string | null {
    if (this.adminOrgMembership()?.name) {
      return this.adminOrgMembership().name;
    }
    return this.selectedOrganisationLabel();
  }

  private readonly selectedOrganisationLabel = signal<string | null>(null);

  get selectedContactIsMembershipContact(): boolean {
    const id = this.referringContactIdField.formControl?.value;
    return !!this.adminOrgMembership()?.membershipContacts?.some((c: any) => c.id == id);
  }

  get membershipContactName(): string | null {
    return this.adminOrgMembership()?.membershipContacts?.[0]?.fullName ?? null;
  }

  /**
   * Server-resolved availability, keyed by normalised borough name. Empty until it loads, and
   * empty if the read fails — a borough with no entry is treated as unrestricted, so a failed
   * request cannot hide every device type from every referrer.
   */
  private availabilityByBorough: Record<string, BoroughAvailability> = {};
  pendingCorrelationId: null;
  deviceRequestId: any;

  @ViewChild('tfForm') tfForm: ElementRef | undefined;

  readonly backendStatus = signal<'checking' | 'ready' | 'error'>('checking');
  private readonly backendCheckAttempt = signal(0);
  private readonly BACKEND_MAX_ATTEMPTS = 15;
  private readonly BACKEND_POLL_INTERVAL_MS = 4000;
  private backendPollTimer: any;

  get backendStatusMessage(): string {
    if (this.backendCheckAttempt() < 3) {
      return 'Starting up… this usually takes about 30 seconds.';
    } else if (this.backendCheckAttempt() < 8) {
      return 'Still warming up… almost there.';
    }
    return 'Taking a bit longer than usual, please hang on…';
  }

  startBackendHealthCheck() {
    this.backendStatus.set('checking');
    this.backendCheckAttempt.set(0);
    this.pollBackend();
  }

  private pollBackend() {
    this.apollo.query({
      query: QUERY_ADMIN_CONFIG,
      fetchPolicy: 'network-only'
    }).toPromise().then(res => {
      if (res && res.data) {
        this.processAdminConfig(res.data['adminConfig']);
        this.loadPageContent();
        this.loadFeatureFlags();
        this.backendStatus.set('ready');
        this.changeDetectorRef.detectChanges();
      } else {
        this.scheduleBackendRetry();
      }
    }).catch(() => {
      this.scheduleBackendRetry();
    });
  }

  private scheduleBackendRetry() {
    this.backendCheckAttempt.update(n => n + 1);
    if (this.backendCheckAttempt() >= this.BACKEND_MAX_ATTEMPTS) {
      this.backendStatus.set('error');
      this.changeDetectorRef.detectChanges();
      return;
    }
    this.backendPollTimer = setTimeout(() => this.pollBackend(), this.BACKEND_POLL_INTERVAL_MS);
  }

  /**
   * Read the feature flags — deliberately only once the backend has answered.
   *
   * This API cold-starts, which is the entire reason startBackendHealthCheck() retries fifteen
   * times over roughly a minute. The flags come from the same GraphQL endpoint but over a plain
   * HttpClient POST with no retry, and FeatureFlagService used to cache whatever it got — including
   * the empty map it falls back to on error — for the rest of the page load (no longer, since #326).
   *
   * Reading them during ngOnInit therefore raced the cold start and lost: the flags POST failed,
   * `{}` was cached, every flag read false, and the visitor got the legacy github.io iframe with
   * Tower Hamlets rejected as out of area — silently, with both flags switched on. Waiting for
   * the health check means the backend is known to be up before we ask.
   */
  private loadFeatureFlags(): void {
    // Typeform is only fetched when it will be used: with the native form on, the third-party
    // script never runs on this page (it would share the page with the equalities answers).
    this.flagsSub.add(
      this.featureFlags.isEnabled(NATIVE_EQUALITIES_FLAG).subscribe(enabled => {
        this.nativeEqualities.set(enabled);
        if (!enabled) {
          // Warm the Typeform embed in the background so it is ready by the time the user
          // submits. A failure is logged and retried by displayTypeForm.
          loadTypeformEmbed().catch(() => undefined);
        }
      })
    );

    this.flagsSub.add(
      this.featureFlags.isEnabled(MEMBERSHIP_FLAG).subscribe(enabled => {
        this.membershipEnabled.set(enabled);
        if (enabled) {
          this.loadMembershipConfig();
        }
      })
    );

    this.flagsSub.add(
      this.featureFlags.supportedBoroughs().subscribe(boroughs => {
        this.supportedBoroughList.set(boroughs);
      })
    );

    // Which device types each borough offers. Read here for the same reason as the flags: it is
    // an anonymous request against the same cold-starting endpoint, and the cached failure would
    // last the whole page load. Arrives well before it is needed — nothing consults it until a
    // borough has been confirmed, which is several steps away.
    this.flagsSub.add(
      this.boroughAvailability.all().subscribe(availability => {
        this.availabilityByBorough = availability;
        // The borough may already be confirmed if the visitor moved quickly, so re-apply rather
        // than assuming this landed first.
        this.applyDeviceAvailability();
      })
    );
  }

  private loadMembershipConfig(): void {
    this.apollo.query({
      query: QUERY_MEMBERSHIP_CONFIG,
      fetchPolicy: 'network-only'
    }).toPromise().then(res => {
      const config = res?.data?.['adminConfig'];
      this.membershipOverLimitMode.set(config?.membershipOverLimitMode ?? null);
      this.membershipGraceRequests.set(config?.membershipGraceRequests ?? null);
    }).catch(err => {
      // No mode means no pre-emptive notice at the limit; the server still decides on submit.
      console.warn('Could not read membership config:', err);
    });
  }

  private processAdminConfig(config: any) {
    const options = [];
    if (config.canPublicRequestLaptop) {
      options.push({ value: 'laptops', label: 'Laptop' });
    }
    if (config.canPublicRequestDesktop) {
      options.push({ value: 'desktops', label: 'Desktop' });
    }
    if (config.canPublicRequestTablet) {
      options.push({ value: 'tablets', label: 'Tablet' });
    }
    if (config.canPublicRequestPhone) {
      options.push({ value: 'phones', label: 'Smartphone' });
    }
    if (config.canPublicRequestSIMCard) {
      options.push({ value: 'commsDevices', label: 'SIM card (6 months, 20GB data, unlimited UK calls)' });
    }
    if (config.canPublicRequestBroadbandHub) {
      options.push({ value: 'broadbandHubs', label: 'Broadband Hub' });
    }
    this.allDeviceOptions = options;
    // The two add-on fields are shown by applyDeviceAvailability() rather than here, so that
    // borough narrowing applies to them too — see the comment there.
    this.applyDeviceAvailability();
  }

  /**
   * Narrow the offered device types to those available in the confirmed borough.
   *
   * Runs both when the admin config arrives and when a borough is confirmed, because the two
   * happen in either order — the config is fetched during the health check, the borough arrives
   * whenever the visitor finishes the location step.
   *
   * Restrictions come from the server, via BoroughAvailabilityService — the same config the
   * Borough Availability admin tab edits. This is the one read path: the device list and the
   * amber note below are both derived from it here, so the copy cannot claim one thing while the
   * list shows another. Note it only ever narrows what the global admin config already permits.
   */
  private applyDeviceAvailability(): void {
    const availability = this.borough
      ? (this.availabilityByBorough[this.borough.trim().toLowerCase()] ?? null)
      : null;
    const available = narrowToAvailability(availability, this.allDeviceOptions);
    const previous = (this.deviceTypesPublic.templateOptions.options ?? []) as { value: string }[];
    const changed =
      previous.length !== available.length ||
      previous.some((option, i) => option.value !== available[i]?.value);

    this.deviceTypesPublic.templateOptions.options = available;
    this.deviceAvailabilityNote.set(availabilityNote(this.borough, availability, this.allDeviceOptions));

    // The SIM and broadband hub add-ons are separate fields with their own controls, and they
    // feed setDeviceRequestItems() independently of the device-type radio group. Narrowing only
    // the radio options would leave a Tower Hamlets referrer reading "we can currently offer
    // laptops only" above a live SIM Card checkbox they could still submit against.
    const offered = new Set(available.map(option => option.value));
    this.additionalSimRequestPublic.hideExpression = !offered.has('commsDevices');
    this.additionalBroadbandHubRequestPublic.hideExpression = !offered.has('broadbandHubs');

    // If the options changed while the form was already on screen, rebuild the field tree.
    //
    // Formly's radio type is OnPush and its options pipe is pure, so writing
    // templateOptions.options in place does not repaint an already-rendered field — the amber
    // note (plain interpolation, default change detection) WOULD update, so the page could end
    // up saying "laptops only" above a full list of device types. Reassigning `fields` is the
    // reliable way to make formly re-read them.
    //
    // Only reached when availability lands after the location step, which needs a slow cold
    // start. The user has just confirmed a postcode and has not filled anything in yet, so a
    // rebuild costs nothing here.
    if (changed && this.wardSubmitted()) {
      this.fields = [...this.fields];
      // fields is a plain formly input and this can run from the availability subscription (#115).
      this.changeDetectorRef.markForCheck();
    }
  }

  private loadPageContent() {
    this.apollo.query({
      query: QUERY_CONTENT
    }).toPromise().then(res => {
      if (res.data) {
        this.content.set(res.data['post']);
      }
    });
  }

  //Review and remove
  referringOrgs$: Observable<any>;
  referringOrgInput = new Subject<string>();
  referringOrgLoading = false;
  referringOrgField: FormlyFieldConfig = {
    key: 'organisationId',
    type: 'choice',
    className: 'col-md-12',
    hooks: {
      onInit: (field) => {
        this.sub.add(field.formControl.valueChanges.subscribe(v => {

          this.referringOrganisationContactsDropDown.fieldGroup[0].templateOptions['options'] = []
          this.referringOrganisationContactsDropDown.hide = true;
          this.createNewOrganisationContactPrompt.hide = true;
          if (this.isOrganisationExists) {
            this.referringOrgIdField.formControl.setValue(v)
          }
          // Keep the chosen name now: the field is cleared when it is hidden on the way to the
          // request page, so it can't be read back later.
          if (v != null) {
            const items: { label: string; value: any }[] = this.referringOrgField.templateOptions?.['items'] || [];
            this.selectedOrganisationLabel.set(items.find(i => i.value == v)?.label ?? null);
          }
        }));
      }
    },
    templateOptions: {
      label: 'Organisation Name',
      description: 'Type at least three letters of the name of your organisation',
      loading: this.referringOrgLoading,
      typeahead: this.referringOrgInput,
      placeholder: 'Start typing the name of your organisation',
      multiple: false,
      searchable: true,
      items: [],
      required: false
    },
  };


  //hidden field for ID of the referringOrganisation
  referringOrgIdField: FormlyFieldConfig = {
    key: 'referringOrganisationId',
    defaultValue: null,
    templateOptions: {
      label: '',
      required: true,
      hidden: true
    }
  }

  //hidden field for the ID of the referringContact
  referringContactIdField: FormlyFieldConfig = {
    key: 'referringOrganisationContactId',
    defaultValue: null,
    templateOptions: {
      label: '',
      required: true,
      hidden: true
    }
  }

  /**
   * NEW REFERRING ORGANISATION CONTACT
   * These fields collect details of a new organisation contact and is displayed only
   * if the contact with the entered name and email ID cannot be found
   */

  referringOrganisationContactProceedButton: FormlyFieldConfig = {

    hide: true,
    type: 'button',
    templateOptions: {
      text: 'Proceed',
      onClick: () => {
        this.proceedForContact(this.referringContactIdField.formControl?.value);
      }
    },

  }

  referringOrganisationContactsDropDown: FormlyFieldConfig = {
    hide: true,
    fieldGroup: [
      {
        type: 'select',
        className: 'col-md-12',
        templateOptions: {
          label: 'Choose your name from the list below',
          options: [],
          required: false
        },
        hooks: {
          onInit: (field) => {
            this.sub.add(field.formControl.valueChanges.subscribe(v => {
              this.referringOrganisationContactProceedButton.hide = false;
              this.referringContactIdField.formControl.setValue(v)
            }));
          }
        }
      },
      this.referringOrganisationContactProceedButton
    ]

  }

  /**
   * REFERRING ORGANISATION CONTACT FULL NAME AND EMAIL
   */
  fullNameField: FormlyFieldConfig = {
    key: 'referringOrganisationContact.fullName',
    type: 'input',
    className: 'col-md-12',
    defaultValue: '',
    templateOptions: {
      label: '',
      placeholder: 'Please enter your full name eg: John Doe',
      required: true
    },
    hooks: {
      onInit: (field) => {
        this.sub.add(field.formControl.valueChanges.subscribe(v => {
          if (this.isOrganisationExists) {
            this.refContactSubmitButton.hideExpression = false
          }
        }));
      }
    },
    validation: {
      show: false
    },
    expressionProperties: {
      'validation.show': (model) => !!model?.showErrorState,
    }
  }
  emailField: FormlyFieldConfig = {
    key: 'referringOrganisationContact.email',
    type: 'input',
    className: 'col-md-10',
    defaultValue: '',
    templateOptions: {
      label: '',
      type: 'email',
      placeholder: 'Your email address',
      pattern: /^(([^<>()\[\]\\.,;:\s@"]+(\.[^<>()\[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/,
      required: true
    },
    validation: {
      show: false
    },
    expressionProperties: {
      'validation.show': (model) => !!model?.showErrorState,
    }
  }

  refContactSubmitButton: FormlyFieldConfig = {
    hideExpression: !this.isOrganisationExists,
    className: 'col-md-2',
    type: 'button',
    templateOptions: {
      text: 'Find Email',
      className: 'btn btn-info btn-sm p-2',
      onClick: () => this.getRefContact(),
    },
  }

  /**
   * COLLECTION OF ALL THE FIELDS OF REFERRING ORGANISATION CONTACT
   *
   */

  createNewOrganisationContactPrompt: FormlyFieldConfig = {
    hide: true,
    className: 'col-md-12',
    template: `<div class="border-bottom-danger card mb-3 p-3">
<p>The email you entered isn’t in our system. Please double-check the address for accuracy. If this is your first request, use <a class="btn btn-primary" role="button" href="https://ghjngk6ao4g.typeform.com/to/Qz4rILeN" target="_blank">this link</a> to provide your details so we can register you.</p>
<p>For any questions, contact <a href="mailto:distributions@communitytechaid.org.uk">distributions@communitytechaid.org.uk</a></p>
</div>`
  }

  refContactPage: FormlyFieldConfig = {
    hideExpression: true,
    fieldGroup: [
      {
        className: 'col-md-12',
        template: '<h6 class="m-0 fw-bold text-primary">About you</h6>'
      },
      {
        fieldGroupClassName: 'row',
        fieldGroup: [
          this.emailField,
          this.refContactSubmitButton,
        ]
      },
      this.referringOrganisationContactsDropDown,
      this.createNewOrganisationContactPrompt
    ]
  };

  /**
   * Question to filter out non Lambeth requests
   *
   */
  isLambethErrorMessage: FormlyFieldConfig = {
    hideExpression: true,
    className: 'col-md-12',
    template: `<div class="border-bottom-info card mb-3 p-3">
<p>Unfortunately, we can only support people in Lambeth and Southwark currently.</p>
<p>For any questions, contact <a href="mailto:distributions@communitytechaid.org.uk">distributions@communitytechaid.org.uk</a></p>
</div>`
  }

  isLambethPage: FormlyFieldConfig = {
    hideExpression: false,
    fieldGroup: [
      {
        type: 'radio',
        className: '',
        hooks: {
          onInit: (field) => {
            this.sub.add(field.formControl.valueChanges.subscribe(v => {
              if (v) {
                this.refOrganisationPage.hide = false;
                this.isLambethErrorMessage.hide = true;
              } else {
                this.refOrganisationPage.hide = true;
                this.isLambethErrorMessage.hide = false;
              }
              this.options.detectChanges?.(this.fields[0]);
            }));
          }
        },
        templateOptions: {
          label: 'Does your client live in either Lambeth or Southwark?',
          options: [
            { value: true, label: 'Yes' },
            { value: false, label: 'No' }
          ],
          required: true
        },
        validators: {
          mustBeTrue: {
            expression: (c: AbstractControl) => c.value,
            message: (error: any, field: FormlyFieldConfig) => ''
          }
        }
      },
      this.isLambethErrorMessage
    ]
  }


  /**
   * COLLECTION OF ALL THE FIELDS OF REFERRING ORGANISATION
   *
   */
  createNewOrganisationPrompt: FormlyFieldConfig = {
    hideExpression: true,
    className: 'col-md-12',
    template: `<div class="border-bottom-danger card mb-3 p-3">
<p>It looks like your organisation isn't listed in our system. Please use <a class="btn btn-primary" role="button" href="https://ghjngk6ao4g.typeform.com/to/Qz4rILeN" target="_blank">this link</a> to provide your details. If you think your organisation should be listed, try typing the first three letters again.</p>
<p>For any questions, contact <a href="mailto:distributions@communitytechaid.org.uk">distributions@communitytechaid.org.uk</a></p>
</div>`
  }

  refOrganisationPage: FormlyFieldConfig = {
    hideExpression: false,
    fieldGroup: [
      {
        className: 'col-md-12',
        template: '<h6 class="m-0 fw-bold text-primary">About your organisation</h6>'
      },
      this.referringOrgField,
      this.createNewOrganisationPrompt
    ]
  }

  deviceRequestCreateButton: FormlyFieldConfig = {
    type: 'button',
    templateOptions: {
      text: 'Next',
      disabled: this.submitting,
      onClick: () => {

        if (this.submitting) {
          return
        }

        this.submitting = true;

        this.createNewDeviceRequest()
          .then((success: boolean) => {
            if (success) {
              this.submitting = false;
              //this.showThankYouPage()
            }
          })
          .finally(() => {
            // The host state createNewDeviceRequest writes is in signals, but keep this mark: the
            // Typeform widget is created in ngAfterViewChecked, which only runs when the view is
            // checked through its parent, and a signal-only update does not do that (#115).
            this.changeDetectorRef.markForCheck();
            this.submitting = false;
            this.deviceRequestCreateButton.templateOptions.disabled = this.submitting
          })
          ;
      }
    },
  }

  /**
   * COLLECTION OF ALL THE FIELDS OF DEVICE REQUESTS
   *
   */
  deviceTypesAdmin: FormlyFieldConfig = {
    key: 'deviceRequestItems',
    type: 'radio',
    className: 'col-md-6',
    hooks: {
      onInit: (field) => {
        // Changing the choice answers the message, so take it down at once.
        this.sub.add(field.formControl.valueChanges.subscribe(() => this.setDeviceTypeNotOffered(false)));
      }
    },
    templateOptions: {
      label: 'Please select the item your client needs. *',
      //description: 'If your client needs a SIM card in addition to a device, select the main device above and check the below box. If they just need a SIM card, only select the box below.',
      options: [
        // TODO: find some way to derive these from requestedItems so it's
        // all defined in one place
        { value: 'laptops', label: 'Laptop' },
        { value: 'desktops', label: 'Desktop computer' },
        { value: 'phones', label: 'Smartphone' },
        { value: 'commsDevices', label: 'SIM card (6 months, 20GB data, unlimited UK calls)' },
        { value: 'tablets', label: 'Tablet' },
        { value: 'broadbandHubs', label: 'Broadband Hub' },
        { value: 'other', label: 'Other' }
      ],
      required: false
    }
  }

  deviceTypesPublic: FormlyFieldConfig = {
    key: 'deviceRequestItems',
    type: 'radio',
    className: 'col-md-6',
    hooks: {
      onInit: (field) => {
        // Changing the choice answers the message, so take it down at once.
        this.sub.add(field.formControl.valueChanges.subscribe(() => this.setDeviceTypeNotOffered(false)));
      }
    },
    templateOptions: {
      label: 'Please select the item your client needs. *',
      options: [

      ],
      required: false
    }
  }

  /**
   * Shown by the device-type choice when the server refuses the request because that type is not
   * currently offered (`DEVICE_TYPE_NOT_OFFERED`, techaid-server#369). A static template toggled
   * through `hide` (the isLambethErrorMessage pattern), so it needs no Formly string expression,
   * and it has no key, so it adds nothing to the model and `resetOnHide` has nothing to reset.
   */
  deviceTypeNotOfferedMessage: FormlyFieldConfig = {
    hide: true,
    className: 'col-md-12',
    template: `<div class="alert alert-warning border-left-warning" role="alert">
This device type is not currently being offered. Please choose a different item.
</div>`
  }

  private setDeviceTypeNotOffered(show: boolean) {
    if (this.deviceTypeNotOfferedMessage.hide === !show) {
      return;
    }
    this.deviceTypeNotOfferedMessage.hide = !show;
    this.options.detectChanges?.(this.requestPage);
    this.changeDetectorRef.markForCheck();
  }

  /** True (and the inline message is showing) when the server refused the device type. */
  private handleDeviceTypeNotOffered(error: unknown): boolean {
    if (!graphQLErrorCodes(error).includes('DEVICE_TYPE_NOT_OFFERED')) {
      return false;
    }
    this.setDeviceTypeNotOffered(true);
    return true;
  }

  additionalSimRequestPublic: FormlyFieldConfig = {
    hideExpression: true,
    fieldGroup: [
      {
        className: 'col-md-12',
        template: `<div class="text-secondary">
        <span>If your client needs a SIM card in addition to a device, select the main device above and check the below box.</span>
        <p>If they just need a SIM card, only select the box below.</p>
        </div>`
      },

      {
        key: 'isSimNeeded',
        type: 'checkbox',
        className: 'col-md-12',
        templateOptions: {
          label: 'SIM Card',
          required: false,
          defaultValue: false,
          indeterminate: false
        }

      }
    ]
  }

  additionalBroadbandHubRequestPublic: FormlyFieldConfig = {
    hideExpression: true,
    fieldGroup: [
      {
        className: 'col-md-12',
        template: `<div class="text-secondary">
        <span>If your client needs a Broadband Hub in addition to a device, select the main device above and check the below box.</span>
        <p>If they just need a Broadband Hub card, only select the box below.</p>
        </div>`
      },

      {
        key: 'isBroadbandHubNeeded',
        type: 'checkbox',
        className: 'col-md-12',
        templateOptions: {
          label: 'Broadband Hub',
          required: false,
          defaultValue: false,
          indeterminate: false
        }

      }
    ]
  }

  requestPage: FormlyFieldConfig = {
    hideExpression: true,
    fieldGroup: [
      {
        className: 'col-md-12',
        template: '<h6 class="m-0 fw-bold text-primary">Your client\'s needs</h6>'
      },/*
      {
        className: 'col-md-12',
        template: '<p class="m-0">Please select the item your client needs. *</p>'
      }, */
      {
        fieldGroupClassName: 'row',
        fieldGroup: [
          this.deviceTypesPublic,
          this.deviceTypesAdmin,
          this.deviceTypeNotOfferedMessage,
        ]
      },
      this.additionalSimRequestPublic,
      this.additionalBroadbandHubRequestPublic,
      {
        key: 'details',
        type: 'textarea',
        className: 'col-md-12 device-request-details',
        defaultValue: '',
        templateOptions: {
          label: 'In order to support you as best as possible, please provide us with a brief overview of who this request is for, why they need a device and what they hope to do with it. Please do not include any identifiable details such as names or addresses but any background you can provide would be extremely helpful.',
          placeholder: 'Please do not include any identifiable details',
          rows: 3,
          required: true
        }
      },
      {
        key: 'clientRef',
        type: 'input',
        className: 'col-md-3',
        defaultValue: '',
        templateOptions: {
          label: 'For your records, enter your client\'s initials or a client reference',
          // TODO: should this be required
          required: true
        }
      },
      // {
      //   key: 'deviceRequestNeeds.hasInternet',
      //   type: 'radio',
      //   className: '',
      //   templateOptions: {
      //     label: 'Does your client have access to the internet at home?',
      //     options: [
      //       { value: true, label: 'Yes' },
      //       { value: false, label: 'No' },
      //       { value: null, label: 'Don\'t know' }
      //     ],
      //     required: false
      //   }
      // },
      // {
      //   key: 'deviceRequestNeeds.hasMobilityIssues',
      //   type: 'radio',
      //   className: '',
      //   templateOptions: {
      //     label: 'Does your client have mobility issues, such as not being able to leave their home, or finding it difficult to do so?',
      //     options: [
      //       { value: true, label: 'Yes' },
      //       { value: false, label: 'No' },
      //       { value: null, label: 'Don\'t know' }
      //     ],
      //     required: false
      //   }
      // },
      // {
      //   key: 'deviceRequestNeeds.needQuickStart',
      //   type: 'radio',
      //   className: '',
      //   templateOptions: {
      //     label: 'Does your client need a Quickstart session or other training in basic use of a computer, phone, or tablet?',
      //     options: [
      //       { value: true, label: 'Yes' },
      //       { value: false, label: 'No' },
      //       { value: null, label: 'Don\'t know' }
      //     ],
      //     required: false
      //   }
      // },
      this.deviceRequestCreateButton,
      {
        className: 'col-md-12',
        template: '<div class="text-secondary"><span>* By submitting this form, I confirm that I have obtained the necessary permission to share the information provided.</span></div>'
      }
    ]
  }

  thankYouPage: FormlyFieldConfig = {
    hideExpression: true,
    fieldGroup: [
      {
        className: 'row',
        template: '<h3 class="fw-bold text-primary">Thank You</h3>'
      },
      {
        className: 'row',
        template: '<p class="">You will receive an email confirmation of your request shortly with the next steps. </p><p>If you haven’t received any email, or need to amend any details, please get in touch:</p>'
      },
      {
        className: 'row',
        template: '<p class="text-primary">020 3488 7742<br>distributions@communitytechaid.org.uk</p><p>Requests typically take 4-6 weeks to fulfill</p>'
      }
    ]
  }

  /**
   * Built with the number-free wording, which is the right answer until the server's error has
   * been read — and remains the right answer if it cannot be parsed. applyRequestLimitCopy()
   * replaces the second row just before the page is revealed.
   */
  moreThanThreeRequestsPage: FormlyFieldConfig = {
    hideExpression: true,
    fieldGroup: [
      {
        className: 'row',
        template: '<h3 class="fw-bold text-primary">Oops!</h3>'
      },
      {
        className: 'row',
        template: requestLimitCopy(null)
      }
    ]
  }



  fields: FormlyFieldConfig[] = [
    {
      fieldGroup: [
        this.refOrganisationPage,
        this.refContactPage,
        this.requestPage,
        this.thankYouPage,
        this.moreThanThreeRequestsPage
      ]
    },
    this.referringOrgIdField,
    this.referringContactIdField
  ];

  constructor(
    private toastr: ToastrService,
    private apollo: Apollo,
    private elementRef: ElementRef,
    private renderer: Renderer2,
    private changeDetectorRef: ChangeDetectorRef,
    private route: ActivatedRoute,
    private router: Router,
    private featureFlags: FeatureFlagService,
    private boroughAvailability: BoroughAvailabilityService
  ) {

  }

  private flagsSub: Subscription;


  organisationName(data) {
    return `${data.name || ''}||${data.id || ''}`
      .split('||')
      .filter(f => f.trim().length)
      .join(' / ')
      .trim();
  }

  ngOnInit() {
    this.startBackendHealthCheck();

    // Which boroughs we accept depends on two flags, and the answer drives the out-of-area
    // copy. Read once here: the out-of-area page cannot be reached before the user has
    // interacted with the location step, so this has long resolved by then, and the
    // default already reads correctly if it never does.
    this.flagsSub = new Subscription();

    const orgRef = this.apollo
      .watchQuery({
        query: AUTOCOMPLETE_REFERRING_ORGANISATION,
        variables: {}
      });

    this.referringOrgs$ = concat(
      of([]),
      this.referringOrgInput.pipe(
        debounceTime(200),
        distinctUntilChanged(),
        tap(() => {
          this.referringOrgLoading = true;
        }
        ),
        switchMap(term => {
          if (term && term.length >= 3) {
            return from(orgRef.refetch({
              term: term
            })).pipe(
              catchError(() => {
                this.toastr.error('Failed to load referring organisations for filter');
                return of([]);
              }),
              tap(() => this.referringOrgLoading = false),
              switchMap(res => {
                const data = res['data']['referringOrganisationsPublic'].map(v => {
                  return {
                    label: v.name, value: v.id
                  };
                });

                if (data.length == 0) {
                  this.hideNewOrganisationField(false);
                  this.referringOrgField.formControl.setValue(null)

                } else {
                  this.hideNewOrganisationField(true);
                  this.showContactPage();
                }
                return of(data);
              })
            )
          }
          return []
        })
      )
    );

    this.sub = this.referringOrgs$.subscribe(data => {
      this.referringOrgField.templateOptions['items'] = data;
    });

    this.sub.add(
      this.user$.subscribe((user) => {
        console.log('getting user');
        this.isOrgAdmin.set((user && user.authorities && user.authorities['write:requests']));
        this.deviceTypesPublic.hide = this.isOrgAdmin();
        this.deviceTypesAdmin.hide = !this.isOrgAdmin();

        console.log(this.isOrgAdmin(), this.deviceTypesPublic.hide, this.deviceTypesAdmin.hide);
      })
    );


  }


  /**
   * The streamlined step's answer to the same question the iframe's postMessage answers.
   *
   * Deliberately identical to the tail of messageEvent() below: same fields, same order, same
   * flag. Nothing downstream of here can tell which location step ran, which is the whole
   * requirement of running the two implementations side by side.
   */
  onLocationConfirmed(location: { borough: string; ward: string }) {
    this.ward = location.ward;
    this.borough = location.borough;
    this.wardSubmitted.set(true);
    // The borough is only known now, and it narrows which device types are on offer.
    this.applyDeviceAvailability();
  }

  getRefContact() {

    if (this.emailField.formControl.errors) {
      this.emailField.validation.show = true;
      return;
    }

    this.referringOrganisationContactsDropDown.fieldGroup[0].templateOptions['options'] = []
    this.referringOrganisationContactsDropDown.hide = true;
    this.createNewOrganisationContactPrompt.hide = true;
    this.options.detectChanges?.(this.fields[0]);

    this.membershipAllowance.set(null);
    this.membershipServerBlocked.set(false);
    this.contactLimitStatus.clear();
    const variables = {
      email: this.emailField.formControl.value.trim(),
      refOrgId: this.referringOrgIdField.formControl.value,
      // The borough chosen at the postcode step; null when unknown (the server then uses its overall cap).
      borough: this.borough || null,
    };
    const lookup = (query: any, vars: Record<string, unknown> = variables) => this.apollo.query({ query, variables: vars }).toPromise();
    lookup(this.membershipEnabled() ? FIND_ORGANISATION_CONTACT_MEMBERSHIP : FIND_ORGANISATION_CONTACT).catch(error => {
      // An older server rejects the unknown requestLimitStatus field outright; look up without it
      // and carry on as before (the submit-time check still applies).
      const text = [...graphQLErrorMessages(error), errorText(error)].join(' ');
      if (!text.includes('requestLimitStatus')) throw error;
      // No borough: the legacy document does not declare it.
      const legacyVariables = { email: variables.email, refOrgId: variables.refOrgId };
      return lookup(this.membershipEnabled() ? FIND_ORGANISATION_CONTACT_MEMBERSHIP_LEGACY : FIND_ORGANISATION_CONTACT_LEGACY, legacyVariables);
    }).then(res => {
      const data = res["data"]["referringOrganisationContactsPublic"];
      (data || []).forEach(r => {
        const status = r.requestLimitStatus;
        // Absent or null (old server): fall through to today's behaviour.
        if (status && typeof status.atLimit === 'boolean') this.contactLimitStatus.set(String(r.id), status);
      });
      // Organisation-level, so every matching contact carries the same allowance.
      this.membershipAllowance.set((data && data[0] && data[0].membershipAllowance) || null);

      if (data && data.length > 1) {
        const contacts = data.map((r) => {
          return { label: r.fullName, value: r.id };
        });

        this.referringOrganisationContactProceedButton.hide = true;
        this.referringOrganisationContactsDropDown.hide = false;
        this.referringOrganisationContactsDropDown.fieldGroup[0].templateOptions['options'] = contacts;

      } else if (data && data.length == 1) {
        this.referringContactIdField.formControl.setValue(data[0].id);
        this.proceedForContact(data[0].id);
      } else {
        this.createNewOrganisationContactPrompt.hide = false;
      }
      this.options.detectChanges?.(this.fields[0]);
    }).catch(error => {
      console.warn('Error looking up contact:', error);
      this.toastr.warning('Could not look up your email. Please check your connection and try again.');
      this.referringOrganisationContactsDropDown.hide = true;
      this.createNewOrganisationContactPrompt.hide = true;
      this.options.detectChanges?.(this.fields[0]);
    });

  }

  /** Pre-form limit verdicts from the contact lookup, by contact id (techaid-server#336). */
  private contactLimitStatus = new Map<string, { atLimit: boolean; limit: number }>();

  /** Shows the cap page straight away for a referee already at their limit; otherwise the request form. */
  private proceedForContact(contactId: unknown): void {
    const status = contactId == null ? undefined : this.contactLimitStatus.get(String(contactId));
    if (status?.atLimit) {
      this.showMoreThanThreeRequestsPage({ open: null, scope: '', limit: status.limit });
      return;
    }
    this.showRequestPage();
  }

  showThankYouPage() {
    this.content.set({});
    this.refOrganisationPage.hide = true;
    this.refContactPage.hide = true;
    this.requestPage.hide = true;
    this.thankYouPage.hide = false;
    this.options.detectChanges?.(this.fields[0]);
  }

  showMoreThanThreeRequestsPage(detail: RequestLimitDetail | null = null) {
    // Rewrite before unhiding: lazyRender builds
    // the field fresh on reveal, so this is the last moment the template can still change what
    // the user sees.
    this.applyRequestLimitCopy(detail);
    this.content.set({});
    this.requestLimitReached.set(true);
    this.refOrganisationPage.hide = true;
    this.refContactPage.hide = true;
    this.requestPage.hide = true;
    this.moreThanThreeRequestsPage.hide = false;
    this.options.detectChanges?.(this.fields[0]);
  }

  private applyRequestLimitCopy(detail: RequestLimitDetail | null): void {
    const group = this.moreThanThreeRequestsPage.fieldGroup;
    if (!group) return;
    group[1].template = requestLimitCopy(detail);
  }


  showRequestPage() {
    this.onRequestPage.set(true);
    this.loadAdminOrgMembership();
    this.isLambethPage.hide = true;
    this.referringOrgField.hide = true;
    this.refOrganisationPage.hide = true;
    this.refContactPage.hide = true;
    this.requestPage.hide = false;
    this.options.detectChanges?.(this.fields[0]);
  }

  private loadAdminOrgMembership(): void {
    const id = this.referringOrgIdField.formControl?.value;
    if (!this.membershipEnabled() || !this.isOrgAdmin() || !id) {
      return;
    }
    this.apollo.query({
      query: QUERY_ORG_MEMBERSHIP,
      variables: { id },
      fetchPolicy: 'network-only'
    }).toPromise().then(res => {
      this.adminOrgMembership.set(res?.data?.['referringOrganisationMembershipHint'] ?? null);
    }).catch(err => console.warn('Could not read organisation membership:', err));
  }

  private isMembershipLimitError(error: unknown): boolean {
    const haystack = [
      ...graphQLErrorMessages(error),
      errorText(error),
      JSON.stringify((error as any)?.errors ?? ''),
    ].join(' ');
    return MEMBERSHIP_LIMIT_MARKERS.some(m => haystack.includes(m));
  }

  showOrganisationPage() {
    this.referringOrgField.hideExpression = false;
  }

  showContactPage() {

    this.refContactPage.hideExpression = false;

    this.refContactSubmitButton.hideExpression = false;
  }

  hideNewOrganisationField(hide: boolean) {
    this.isOrganisationExists = hide;
    this.createNewOrganisationPrompt.hideExpression = hide;
    this.refContactPage.hideExpression = !this.isOrganisationExists;
  }

  ngOnDestroy() {
    if (this.sub) {
      this.sub.unsubscribe();
    }
    if (this.flagsSub) {
      this.flagsSub.unsubscribe();
    }
    if (this.backendPollTimer) {
      clearTimeout(this.backendPollTimer);
    }
  }

  setDeviceRequestItems(deviceRequestItem: any, isSimNeeded: any, isBroadbandHubNeeded: any) {


    const payload: any = {};


    if (deviceRequestItem) {
      payload[deviceRequestItem] = 1;
    }

    if (isSimNeeded === true) {
      payload['commsDevices'] = 1
    }

     if (isBroadbandHubNeeded === true) {
      payload['broadbandHubs'] = 1
    }

   return payload;
  }

  private readonly THREE_REQUEST_LIMIT_MARKER = 'Could not create new requests. This user already has';

  /**
   * Pulls the real figures out of the server's refusal, which reads
   * "Could not create new requests. This user already has 1 requests open in Tower Hamlets (limit 1)".
   *
   * Matching the whole shape rather than just the leading number is what makes a wording change
   * fail closed: a partial match yields null and the page falls back to copy that names no number.
   */
  private readonly REQUEST_LIMIT_DETAIL_RE =
    /This user already has (\d+) requests? open in (.+?) \(limit (\d+)\)/;
  // GraphQL emits this boilerplate alongside any non-nullable mutation that returns null.
  // It's noisy and unhelpful; strip it before showing anything to the user.
  /**
   * Messages of a request that never got an HTTP response: Angular's "Http failure response for
   * /graphql: 0 Unknown Error" (status 0, which apollo-angular rethrows as a plain Error) and the
   * browser's own fetch / CORS wording.
   */
  private readonly TRANSPORT_FAILURE_RE = /network|fetch|cors|Http failure response for .*: 0 /i;

  private readonly NULL_BUBBLE_RE =
    /\s*The field at path '[^']*' was declared as a non null type[\s\S]*?within parent type '[^']*'\.?\s*/g;

  private parseApolloError(error: unknown): {
    isLimit: boolean;
    isNetwork: boolean;
    message: string;
    limit: RequestLimitDetail | null;
  } {
    // graphQLErrorMessages reads Apollo v4's own error classes and recovers the messages from a
    // non-200 body too, so the two v3 lookups this used to do collapse into one call.
    const gqlMessages: string[] = graphQLErrorMessages(error);
    const rawMessage: string = errorText(error);

    const sources = [...gqlMessages, rawMessage].filter(Boolean);
    const haystack = sources.join(' || ');

    if (haystack.includes(this.THREE_REQUEST_LIMIT_MARKER)) {
      const detail = this.REQUEST_LIMIT_DETAIL_RE.exec(haystack);
      return {
        isLimit: true,
        isNetwork: false,
        message: '',
        limit: detail
          ? { open: Number(detail[1]), scope: detail[2].trim(), limit: Number(detail[3]) }
          : null,
      };
    }

    // A transport failure with no GraphQL body is the API waking up (or briefly unreachable), so
    // the caller retries it. This must be decided before the message check below: errorText is
    // never empty for a transport failure ("Http failure response for ...: 0 Unknown Error"), so
    // checking messages first meant isNetwork was never true and the retry never ran.
    // A refused or dropped connection (status 0) is not an HttpErrorResponse by the time it gets
    // here: apollo-angular's HttpLink turns it into a plain Error carrying Angular's message, so
    // that message shape is matched too.
    if (gqlMessages.length === 0 && (isNetworkError(error) || this.TRANSPORT_FAILURE_RE.test(rawMessage))) {
      return {
        isLimit: false,
        isNetwork: true,
        message: "We couldn't reach the server. Please check your connection and try again in a moment.",
        limit: null,
      };
    }

    const cleaned = sources
      .map(m => m.replace(this.NULL_BUBBLE_RE, ' ').replace(/\s{2,}/g, ' ').trim())
      .filter(Boolean);

    if (cleaned.length > 0) {
      return { isLimit: false, isNetwork: false, message: cleaned[0], limit: null };
    }
    return {
      isLimit: false,
      isNetwork: false,
      message: this.SUBMIT_FAILED_TEXT,
      limit: null,
    };
  }

  /**
   * The toast for a failed submit that is not a limit or device-type refusal (#381): the server's
   * own words when they are meant for people, this form's friendly copy otherwise, plus the error
   * ref, as plain text. Limit detection above still reads the raw message (parseApolloError).
   */
  private showSubmitError(error: unknown): void {
    toastError(this.toastr, error, '', { unexpected: this.SUBMIT_FAILED_TEXT });
  }

  private readonly SUBMIT_FAILED_TEXT =
    'Something went wrong while saving your request. Please try again, or contact distributions@communitytechaid.org.uk if it persists.';

  private async probeBackendReady(timeoutMs = 45000): Promise<boolean> {
    const start = Date.now();
    const intervalMs = 3000;
    while (Date.now() - start < timeoutMs) {
      try {
        const res = await this.apollo.query({
          query: QUERY_ADMIN_CONFIG,
          fetchPolicy: 'network-only'
        }).toPromise();
        if (res && res.data) {
          return true;
        }
      } catch {
        // swallow and retry until timeout
      }
      await new Promise(r => setTimeout(r, intervalMs));
    }
    return false;
  }

  private submitDeviceRequest(data: any) {
    return this.apollo.mutate({
      mutation: this.membershipEnabled() ? CREATE_DEVICE_REQUEST_MEMBERSHIP : CREATE_DEVICE_REQUEST,
      variables: { data }
    }).toPromise();
  }

  async createNewDeviceRequest(): Promise<boolean> {
    if (this.membershipBlocked) {
      return false;
    }
    this.deviceRequestCreateButton.templateOptions.disabled = true;
    const deviceRequest: any = this.requestPage.formControl.value;

    let isValid = true
    for (const field of this.requestPage.fieldGroup) {
      if (field.formControl.errors) {
        isValid = false;
        field.validation.show = true
      }
    }

    if (!deviceRequest.clientRef) {
      this.toastr.error("Please fill in a client reference");
      return false;
    }

    const requestItems = this.setDeviceRequestItems(deviceRequest.deviceRequestItems, deviceRequest.isSimNeeded, deviceRequest.isBroadbandHubNeeded)

    if (Object.keys(requestItems).length === 0) {
      this.toastr.error("Please select the item your client needs");
      return false;
    }

    if (!isValid) {
      return false;
    }

    // A fresh attempt: clear any earlier "not offered" message before the server answers again.
    this.setDeviceTypeNotOffered(false);

    const data: any = {
      clientRef: deviceRequest.clientRef,
      details: deviceRequest.details,
      referringOrganisationContact: deviceRequest.referringOrganisationContactId,
      deviceRequestItems: requestItems,
      borough: this.borough
    };

    const handleSuccess = (res: any): boolean => {
      const created = res && res.data && res.data['createDeviceRequest'];
      if (created && created.id) {
        this.deviceRequestId = created.id;
        if (created.membershipGraceIndex) {
          const total = this.membershipGraceRequests() ? ` of ${this.membershipGraceRequests()}` : '';
          this.toastr.warning(`This is grace request ${created.membershipGraceIndex}${total} for your organisation.`, 'Membership');
        }
        this.displayTypeForm(created.correlationId);
        this.toastr.info("Please fill in the equalities data");
        return true;
      }
      this.toastr.error("Could not create your request.");
      return false;
    };

    try {
      const res = await this.submitDeviceRequest(data);
      return handleSuccess(res);
    } catch (firstError) {
      console.warn('createDeviceRequest failed (first attempt):', firstError);
      const parsed = this.parseApolloError(firstError);

      if (this.membershipEnabled() && this.isMembershipLimitError(firstError)) {
        this.membershipServerBlocked.set(true);
        return false;
      }

      if (parsed.isLimit) {
        this.showMoreThanThreeRequestsPage(parsed.limit);
        return false;
      }

      if (this.handleDeviceTypeNotOffered(firstError)) {
        return false;
      }

      // Only retry on transport-level failures — GraphQL business errors won't change on retry.
      if (!parsed.isNetwork) {
        this.showSubmitError(firstError);
        return false;
      }

      this.toastr.info('Waking up the server, please wait a moment…', '', { timeOut: 6000 });
      const ready = await this.probeBackendReady();
      if (!ready) {
        this.toastr.error("The server isn't responding. Please try again in a minute or contact distributions@communitytechaid.org.uk.");
        return false;
      }

      try {
        const res = await this.submitDeviceRequest(data);
        return handleSuccess(res);
      } catch (retryError) {
        console.warn('createDeviceRequest failed (retry):', retryError);
        const retryParsed = this.parseApolloError(retryError);
        if (this.membershipEnabled() && this.isMembershipLimitError(retryError)) {
          this.membershipServerBlocked.set(true);
          return false;
        }
        if (retryParsed.isLimit) {
          this.showMoreThanThreeRequestsPage(retryParsed.limit);
          return false;
        }
        if (this.handleDeviceTypeNotOffered(retryError)) {
          return false;
        }
        this.showSubmitError(retryError);
        return false;
      }
    }
  }

  displayTypeForm(correlationId: any) {
    if (!this.wardSubmitted()) {
      console.warn('displayTypeForm: wardSubmitted was false — setting true so typeform can render.');
      this.wardSubmitted.set(true);
    }
    this.showTypeform.set(true);
    this.content.set({});
    if (this.nativeEqualities()) {
      this.equalitiesCorrelationId.set(String(correlationId));
      this.changeDetectorRef.detectChanges();
      return;
    }
    this.pendingCorrelationId = correlationId;
    this.changeDetectorRef.detectChanges();
    // ngAfterViewChecked creates the widget once the embed script is present; if it is still
    // loading (or failed earlier and is retried here), repaint when it arrives.
    loadTypeformEmbed().then(
      () => this.changeDetectorRef.markForCheck(),
      // Failed again after the retry: the request is saved, so say so instead of an empty panel.
      () => this.typeformUnavailable.set(true)
    );
  }

  ngAfterViewChecked() {
    // Create typeform widget based on the condition
    if (this.showTypeform() && this.tfForm && this.pendingCorrelationId && window.tf?.createWidget) {
      window.tf.createWidget('f93D0s88', {
        container: this.tfForm.nativeElement,
        hidden: {
          borough: this.borough,
          ward: this.ward,
          corr_id: this.pendingCorrelationId
        }
      });
      this.pendingCorrelationId = null;
    }

  }

}
