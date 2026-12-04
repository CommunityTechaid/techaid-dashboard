import { Component, OnDestroy, OnInit, ChangeDetectionStrategy, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Apollo } from 'apollo-angular';
import gql from 'graphql-tag';
import { ToastrService } from 'ngx-toastr';
import { Subscription } from 'rxjs';
import { FeatureFlagService } from '@app/shared/services/feature-flag.service';

// Embedded as the "Feature Flags" tab of the Admin Panel.

const FLAGS_QUERY = gql`
  query featureFlags {
    featureFlags { key enabled updatedAt }
  }
`;

const UPDATE_FLAG = gql`
  mutation updateFeatureFlag($data: UpdateFeatureFlagInput!) {
    updateFeatureFlag(data: $data) { key enabled updatedAt }
  }
`;

interface FlagCopy {
  label: string;
  description: string;
  /**
   * What OFF means for THIS flag. Load-bearing: "off" does not mean the same thing
   * across these flags, and a bare on/off switch implies it does. Three of them are
   * enforcement guards where off is shadow mode (still evaluated, still logged, but
   * allowed); the rest genuinely hide or switch a feature.
   */
  offMeaning: string;
  /** Off has consequences beyond hiding a feature — warn, and confirm before disabling. */
  critical?: boolean;
  /** Retired flag: permanently on, shown checked and disabled, never toggled. `lockedReason` is shown in place of `offMeaning`. */
  lockedOn?: boolean;
  lockedReason?: string;
  /**
   * Not shown on the tab: the flag is permanently on in production and nobody should switch it
   * off from here. Hiding is display-only. The server row stays and the code still reads it, so
   * do NOT delete the row: a missing row reads as OFF. Retire it properly by removing the code
   * that reads it first, then dropping the row in a server migration.
   */
  hidden?: boolean;
}

// Friendly copy for known flags; unknown keys fall back to the raw key. Descriptions are
// derived from the server-side seeding migrations and guard services, which are the source
// of truth for what each flag actually gates.
const FLAG_LABELS: Record<string, FlagCopy> = {
  'delivery-booking': {
    label: 'Delivery Booking',
    description:
      'Show the public delivery-booking page and the Delivery Slots admin tab on the live/production site. ' +
      'When off, these are visible on UAT only (with a banner) and hidden on production.',
    offMeaning: 'Off = hidden on the live site; visible on UAT only, behind a preview banner.',
  },
  'update-scanner': {
    label: 'Update Scanner',
    description:
      'Widen access to the bench Update Scanner page. When off, the page and its button on the ' +
      'Devices list are available to staff with the bulk-edit permission. When on, any signed-in ' +
      'staff member can use it — the feature itself stays available either way.',
    offMeaning: 'Off = bulk-edit permission holders only. The page works either way.',
  },
  'wipe-cert-enforcement': {
    label: 'Require Wipe Certificate Before Allocation',
    description:
      'Enforce the wipe-certificate check on drive-bearing devices (laptop, desktop, all-in-one). Such a ' +
      'device cannot progress past "Wiped", or be assigned to a device request, unless a wipe certificate ' +
      'reference is recorded or an admin exemption (e.g. no drive) is set. Recycling and repair-return are ' +
      'always allowed either way.',
    offMeaning:
      'Off does NOT mean unchecked — off is shadow mode: every change is still checked and logged, ' +
      'but allowed through. On rejects it with an error.',
  },
  'blocking-flag-enforcement': {
    label: 'Block Allocation of Flagged Devices',
    description:
      'Enforce the rule that a device carrying a problem flag — wipe failed, OS installation failed, needs ' +
      'further investigation, needs a spare part, or locked to a user — cannot be advanced into an ' +
      'allocation or delivered status, nor assigned to a device request. Before this guard existed the rule ' +
      'was only greyed-out options in the device form, so bulk edits and direct API calls bypassed it. ' +
      'Recycling and repair-return are always allowed.',
    offMeaning:
      'Off does NOT mean unchecked — off is shadow mode: every change is still checked and logged, ' +
      'but allowed through. On rejects it with an error.',
  },
  'battery-health-enforcement': {
    label: 'Block Allocation of Low-Battery Devices',
    description:
      'Enforce the battery-health check on laptops, tablets and smartphones. Such a device whose battery ' +
      'health is 50% or below, or that has no battery reading recorded, cannot be moved to "Assessment ' +
      'check completed", "Quality check completed" or "Collection/drop off to beneficiary arranged". ' +
      '50% or below is the same red band shown on the device page. The check applies whether the device ' +
      'is edited on its own, in a bulk edit, or updated automatically. Desktops and all-in-ones have no ' +
      'battery and are never checked; delivered, recycling and repair-return are always allowed.',
    offMeaning:
      'Off does NOT mean unchecked — off is shadow mode: every change is still checked and logged, ' +
      'but allowed through. On rejects it with an error asking the volunteer to see the guide. Devices ' +
      'with no battery reading count as too low, so check how many those are before turning it on.',
  },
  'streamlined-ward-lookup': {
    label: 'Streamlined Ward Lookup',
    description:
      'The in-app postcode step on the public device request page: the referrer types a postcode and we ' +
      'derive the borough and ward. It replaced the older embedded map page loaded from communitytechaid.github.io.',
    offMeaning: '',
    lockedOn: true,
    lockedReason:
      'Permanently on — the legacy ward-lookup page was retired on 2026-10-07; this switch no longer has any effect.',
    hidden: true,
  },
  'tower-hamlets-borough-support': {
    label: 'Tower Hamlets Borough Support',
    description:
      'Accept device referrals for clients living in Tower Hamlets, alongside Lambeth and Southwark. ' +
      'Applies to the public request page: with this on, a Tower Hamlets postcode resolves and the ' +
      'request can continue; with it off, it is treated as outside our area.',
    offMeaning:
      'Off = Lambeth and Southwark only.',
    // On in production since the Tower Hamlets launch (2026-09-21); switching it off would turn
    // Tower Hamlets referrers away.
    hidden: true,
  },
  'borough-availability-rules': {
    label: 'Borough Availability Rules',
    description:
      'Let the Device Availability tab govern the public request page: which device types each borough ' +
      'offers, and how many open requests one referrer may hold there. On: the configuration decides ' +
      'both. Off: every borough offers whatever the global device settings already allow, and the limit ' +
      'is a flat 3 open requests per referrer counted across all boroughs together.',
    offMeaning:
      'Off = the Device Availability tab still works and the matrix can still be edited, including Tower Hamlets — ' +
      'none of it reaches the public page. Editing borough configuration while this is off changes ' +
      'nothing a referrer sees, which is deliberate: it lets the configuration be built and checked ' +
      'before anyone is affected by it.',
  },
  'membership-support': {
    label: 'Membership Support',
    description:
      'Turn on organisation memberships: membership tiers and dates, the yearly device-request allowance ' +
      '(Free tier: 10 requests per year, counted from 1 February), and the membership badges and fields ' +
      'across the dashboard. When on, new device requests are checked against the organisation’s ' +
      'allowance, and an organisation over its limit is given grace or refused according to the ' +
      'over-limit setting.',
    offMeaning:
      'Off = no membership fields or badges, and no allowance check on new requests. Every organisation ' +
      'started on the Free tier when this was released, so set the real tiers before turning it on, or ' +
      'established organisations will start hitting the 10-a-year limit.',
  },
  'native-equalities-form': {
    label: 'Native Equalities Form',
    description:
      'Show our own equalities questions at the end of the public device-request form, in place of the ' +
      'embedded Typeform. Answers go straight to the equalities Google Sheet and are never stored in TaDa; ' +
      'the request completes only once the Sheet has accepted them. Before turning it on, the environment ' +
      'needs its equalities Sheet and service account set up (techaid-server docs/equalities-sheet.md), or ' +
      'every submission will fail and referrers will be asked to try again.',
    offMeaning:
      'Off = referrers answer the equalities questions in the Typeform embed, as before. Safe to switch ' +
      'either way at any time: a referrer already on the native form can still submit it.',
  },
  'stock-based-availability': {
    label: 'Stock-Based Availability (Auto from stock)',
    description:
      'Lets a borough\'s device type be set to "Auto from stock" on Admin Panel → Device Availability, so it ' +
      'is offered on the public request form only while TaDa holds enough of that device. Stock is every ' +
      'device of that type at "Assessment check completed" or "Quality check completed", across all ' +
      'boroughs, not archived and not already assigned to a request. Each device type has a minimum, set in ' +
      'the Stock-based availability card on the same tab; a type with Auto and no minimum stays closed. ' +
      'Turning this on changes nothing on the public form until a cell is set to Auto and that device type ' +
      'has a minimum.',
    offMeaning:
      'Off = Auto from stock is treated as Off everywhere and the Stock-based availability card is hidden. ' +
      'Saved minimums are kept, so switching it back on restores them.',
  },
};

// Shown instead of a blank line for a flag with no entry above — a flag added server-side
// before its copy lands here. An empty description reads as a rendering fault.
const UNDESCRIBED: FlagCopy = {
  label: '',
  description: 'No description recorded for this flag yet — see its seeding migration in techaid-server.',
  offMeaning: '',
};

interface FlagRow extends FlagCopy {
  key: string;
  enabled: boolean;
  updatedAt?: string;
  saving?: boolean;
}

@Component({
  selector: 'app-feature-flags',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './feature-flags.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './feature-flags.component.scss',
})
export class FeatureFlagsComponent implements OnInit, OnDestroy {
  readonly flags = signal<FlagRow[]>([]);
  readonly loading = signal(true);
  private readonly sub = new Subscription();

  constructor(
    private readonly apollo: Apollo,
    private readonly toastr: ToastrService,
    private readonly featureFlags: FeatureFlagService,
  ) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.sub.add(
      this.apollo.query<{ featureFlags: FlagRow[] }>({ query: FLAGS_QUERY, fetchPolicy: 'network-only' }).subscribe({
        next: ({ data }) => {
          this.flags.set((data.featureFlags || [])
            .map((f) => ({
              ...f,
              ...(FLAG_LABELS[f.key] || { ...UNDESCRIBED, label: f.key }),
            }))
            .filter((f) => !f.hidden));
          // A retired flag is on whatever the server row says.
          this.flags().forEach((f) => {
            if (f.lockedOn) f.enabled = true;
          });
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.toastr.error('Could not load feature flags');
        },
      }),
    );
  }

  /**
   * `event` is needed because the switch is bound one-way with `[checked]`: the browser has
   * already flipped the DOM by the time this runs, and Angular will not put it back when the
   * write does not happen — `row.enabled` never changed, so the binding sees nothing to
   * re-render. Both the cancel path and the error path have to restore it by hand, or the
   * switch shows a state the server does not hold.
   */
  toggle(row: FlagRow, event: Event): void {
    if (row.lockedOn) return;
    const input = event.target as HTMLInputElement;
    const next = !row.enabled;
    // Switching a critical flag OFF stops something that is meant to be running, rather than
    // merely hiding a feature. Turning one ON is never the dangerous direction, so only the off
    // transition is confirmed. No flag currently sets `critical` — gdpr-in-app-cleanup was the
    // one, and it was removed when the GDPR job stopped being switchable (techaid-server #175).
    // Kept because the next compliance-shaped flag will want it.
    if (row.critical && !next && !window.confirm(`${row.label}\n\n${row.offMeaning}\n\nTurn it off anyway?`)) {
      input.checked = row.enabled;
      return;
    }
    this.patchRow(row.key, { saving: true });
    this.apollo
      .mutate<{ updateFeatureFlag: FlagRow }>({
        mutation: UPDATE_FLAG,
        variables: { data: { key: row.key, enabled: next } },
      })
      .subscribe({
        next: ({ data }) => {
          const enabled = data!.updateFeatureFlag.enabled;
          this.patchRow(row.key, { enabled, updatedAt: data!.updateFeatureFlag.updatedAt, saving: false });
          this.featureFlags.reload();
          this.toastr.success(`${row.label} ${enabled ? 'enabled' : 'disabled'}`);
        },
        error: () => {
          this.patchRow(row.key, { saving: false });
          input.checked = row.enabled;
          this.toastr.error('Could not update the flag');
        },
      });
  }

  /** Replace one row with a patched copy, so the `flags` signal notifies the view. */
  private patchRow(key: string, changes: Partial<FlagRow>): void {
    this.flags.update((rows) => rows.map((r) => (r.key === key ? { ...r, ...changes } : r)));
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }
}
