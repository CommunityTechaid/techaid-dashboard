import { Component, ViewChild, OnInit, OnDestroy, ChangeDetectionStrategy, ChangeDetectorRef, inject, signal } from '@angular/core';
import { Subject, of, forkJoin, Observable, Subscription, concat, from } from 'rxjs';
import { KIT_TYPES, warnIfFormInvalid } from '@app/shared/utils';
import { NgbModal, NgbNav, NgbNavItem, NgbNavItemRole, NgbNavLink, NgbNavLinkBase, NgbNavContent, NgbNavOutlet } from '@ng-bootstrap/ng-bootstrap';
import { ToastrService } from 'ngx-toastr';
import gql from 'graphql-tag';
import { Apollo } from 'apollo-angular';
import { UntypedFormGroup, ReactiveFormsModule } from '@angular/forms';
import { FormlyFormOptions, FormlyFieldConfig, FormlyModule } from '@ngx-formly/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { UpdateFormDirty } from '@ngxs/form-plugin';
import { Select } from '@ngxs/store';
import { debounceTime, distinctUntilChanged, tap, switchMap, catchError } from 'rxjs/operators';
import { HashUtils } from '@app/shared/utils';
import { Title } from '@angular/platform-browser';
import { UserState } from '@app/state/state.module';
import { User } from '@app/state/user/user.state';

import { DeviceRequestComponent } from '../device-request-component/device-request-component.component';
import { KitAuditComponent } from '../kit-audit-component/kit-audit-component.component';
import { toastError, toastWarning } from '@app/shared/utils/error-toast';
import { FeatureFlagService } from '@app/shared/services/feature-flag.service';

export const KIT_STATUS = {
  'DONATION_NEW': 'New device registered',
  'PROCESSING_START': 'Device received into CTA',
  'PROCESSING_WIPED': 'Device wiped',
  'PROCESSING_OS_INSTALLED': 'OS installed',
  'ALLOCATION_READY': 'Assessment check completed',
  'ALLOCATION_QC_COMPLETED': 'Quality check completed',
  'ALLOCATION_DELIVERY_ARRANGED': 'Collection/drop off to beneficiary arranged',
  'DISTRIBUTION_DELIVERED': 'Device received by beneficiary',
  'DISTRIBUTION_RECYCLED': 'Device recycled',
  'DISTRIBUTION_REPAIR_RETURN':'Device in for repair',
  'PROCESSING_STORED': 'Device stored'
};

export const KIT_STATUS_LABELS = [
  {label: 'New device registered', value: 'DONATION_NEW'},
  {label: 'Device received into CTA', value: 'PROCESSING_START'},
  {label: 'Device wiped', value: 'PROCESSING_WIPED'},
  {label: 'OS installed', value: 'PROCESSING_OS_INSTALLED'},
  {label: 'Assessment check completed', value: 'ALLOCATION_READY'},
  {label: 'Quality check completed', value: 'ALLOCATION_QC_COMPLETED'},
  {label: 'Collection/drop off to beneficiary arranged', value: 'ALLOCATION_DELIVERY_ARRANGED'},
  {label: 'Device received by beneficiary', value: 'DISTRIBUTION_DELIVERED'},
  {label: 'Device recycled', value: 'DISTRIBUTION_RECYCLED'},
  {label: 'Device in for repair', value: 'DISTRIBUTION_REPAIR_RETURN'},
  {label: 'Device stored', value: 'PROCESSING_STORED'}
];

export const KIT_STATUS_LABELS_WITH_DISABLED = [
  {label: 'New device registered', value: 'DONATION_NEW'},
  {label: 'Device received into CTA', value: 'PROCESSING_START'},
  {label: 'Device wiped', value: 'PROCESSING_WIPED'},
  {label: 'OS installed', value: 'PROCESSING_OS_INSTALLED'},
  {label: 'Assessment check completed - ready for allocation', value: 'ALLOCATION_READY', disabled: 'true'},
  {label: 'Quality check completed', value: 'ALLOCATION_QC_COMPLETED', disabled: 'true'},
  {label: 'Collection/drop off to beneficiary arranged', value: 'ALLOCATION_DELIVERY_ARRANGED', disabled: 'true'},
  {label: 'Device received by beneficiary', value: 'DISTRIBUTION_DELIVERED', disabled: 'true'},
  {label: 'Device recycled', value: 'DISTRIBUTION_RECYCLED'},
  {label: 'Device in for repair', value: 'DISTRIBUTION_REPAIR_RETURN'},
  {label: 'Device stored', value: 'PROCESSING_STORED'}
];

// Battery Health above this is OK (green); at or below it, or empty, is red.
// Shared with the low-battery status lock (#232, techaid-server#264) so they can't drift apart.
export const BATTERY_HEALTH_OK_ABOVE = 50;

// The blocking sub-status flags, in the form's order, with the names their checkboxes show (#448).
const BLOCKING_FLAG_NAMES: [string, string][] = [
  ['lockedToUser', 'Locked to user'],
  ['wipeFailed', 'Device wipe failed'],
  ['installationOfOSFailed', 'OS Installation failed'],
  ['needsFurtherInvestigation', 'Needs further investigation'],
  ['needsSparePart', 'Needs spare part'],
];

/** "the 'A' flag is ticked" / "the 'A' and 'B' flags are ticked" / "the 'A', 'B' and 'C' flags are ticked". */
export function flagLockText(subStatus): string {
  const names = BLOCKING_FLAG_NAMES.filter(([key]) => subStatus?.[key]).map(([, name]) => `'${name}'`);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return names.length === 1 ? `the ${list} flag is ticked.` : `the ${list} flags are ticked.`;
}

// Low-battery status lock (#232): mirrors techaid-server BatteryHealthGuardService.
// Only these device types are checked, and only these statuses are locked.
export const BATTERY_LOCK_TYPES = ['LAPTOP', 'TABLET', 'SMARTPHONE'];
export const BATTERY_LOCKED_STATUSES = ['ALLOCATION_READY', 'ALLOCATION_QC_COMPLETED', 'ALLOCATION_DELIVERY_ARRANGED'];

// KIT_STATUS_LABELS with the low-battery statuses disabled. Built once, so the form gets the same array each time.
const KIT_STATUS_LABELS_BATTERY_LOCKED = KIT_STATUS_LABELS.map(o =>
  BATTERY_LOCKED_STATUSES.includes(o.value) ? {...o, disabled: true} : o);

// True when the battery is low on a device type the rule checks. Empty counts as low too:
// null > 50 and '' > 50 are both false.
function isBatteryLow(model): boolean {
  return BATTERY_LOCK_TYPES.includes(model?.type) && !(model?.batteryHealth > BATTERY_HEALTH_OK_ABOVE);
}

// The note under the status, in the server's own wording. It only says "Status locked" when the
// battery-health-enforcement flag is on, i.e. when the statuses really are locked (#418 review).
// The reading goes into HTML, so it's turned into a number first: nothing typed can get through.
function batteryNote(model, enforced: boolean): string {
  const h = model?.batteryHealth;
  const n = h === null || h === undefined || h === '' ? NaN : Number(h);
  const reading = Number.isFinite(n) ? `${n}%` : 'no reading';
  const prefix = enforced ? 'Status locked:' : 'Low battery:';
  return `
    <div class="alert alert-warning mt-2 p-2" role="alert">
      <small><strong>${prefix}</strong> Battery health too low (${reading}), please see guide for next steps</small>
    </div>
  `;
}

const QUERY_ENTITY = gql`
query findKit($id: Long) {
  kit(where: {
    id: {
      _eq: $id
    }
  }){
    id
    type
    status
    model
    location
    createdAt
    updatedAt
    age
    archived
    make
    deviceVersion
    serialNo
    storageCapacity
    typeOfStorage
    ramCapacity
    cpuType
    cpuCores
    tpmVersion
    batteryHealth
    lotId
    locationCode
    donor {
      id
      name
      email
      phoneNumber
    }
    deviceRequest {
      id
      clientRef
      referringOrganisationContact {
        id
        referringOrganisation {
          id
          name
        }
      }
    }
    notes {
      id
      content
      volunteer
      createdAt
      updatedAt
    }
    subStatus {
      installationOfOSFailed
      wipeFailed
      needsSparePart
      needsFurtherInvestigation
      network
      installedOSName
      lockedToUser
    }
  }
}
`;

const UPDATE_ENTITY = gql`
mutation updateKit($data: UpdateKitInput!) {
  updateKit(data: $data){
    id
    type
    status
    model
    location
    createdAt
    updatedAt
    age
    archived
    make
    deviceVersion
    serialNo
    storageCapacity
    typeOfStorage
    ramCapacity
    cpuType
    cpuCores
    tpmVersion
    batteryHealth
    lotId
    locationCode
    donor {
      id
      name
      email
      phoneNumber
    }
    deviceRequest {
      id
      referringOrganisationContact {
        id
        referringOrganisation {
          id
          name
        }
      }
    }
    notes {
      id
      content
      volunteer
      createdAt
      updatedAt
    }
    subStatus {
      installationOfOSFailed
      wipeFailed
      needsSparePart
      needsFurtherInvestigation
      network
      installedOSName
      lockedToUser
    }
  }
}
`;

const DELETE_ENTITY = gql`
mutation deleteKit($id: ID!) {
  deleteKit(id: $id)
}
`;

const AUTOCOMPLETE_DONORS = gql`
query findAutocompleteDonors($term: String) {
  donorsConnection(page: {
    size: 50
  }, where: {
    OR: [
      { id: { _contains: $term } },
      { name: { _contains: $term } }
    ]
  }){
    content  {
     id
     name
    }
  }
}
`;

const AUTOCOMPLETE_DEVICE_REQUESTS = gql`
query findAutocompleteDeviceRequests($term: String, $numericterm: Long) {
  deviceRequestConnection(page: {
    size: 50
  }, where: {
    OR: [
    { id: { _eq: $numericterm } },
    { referringOrganisationContact: { referringOrganisation: { name: { _contains: $term } } } },
    { referringOrganisationContact: { fullName: { _contains: $term } } },
    { clientRef: { _contains: $term } }
    ]
  }){
    content  {
     id
     clientRef
     referringOrganisationContact {
      id
      fullName
      referringOrganisation {
        id
        name
      }
     }
    }
  }
}
`;

@Component({
    selector: 'kit-info',
    styleUrls: ['kit-info.scss'],
    templateUrl: './kit-info.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [RouterLink, NgbNav, NgbNavItem, NgbNavItemRole, NgbNavLink, NgbNavLinkBase, NgbNavContent, ReactiveFormsModule, FormlyModule, DeviceRequestComponent, KitAuditComponent, NgbNavOutlet]
})
export class KitInfoComponent implements OnInit, OnDestroy {


  constructor(
    private modalService: NgbModal,
    private activatedRoute: ActivatedRoute,
    private router: Router,
    private toastr: ToastrService,
    private apollo: Apollo,
    private titleService: Title
  ) {
    titleService.setTitle("TaDa - Device Info");
  }

  // A signal: written from the store subscription (#115).
  public readonly user = signal<User | undefined>(undefined);
  @Select(UserState.user) user$: Observable<User>;

  sub: Subscription;
  // model is written from Apollo/router callbacks and feeds formly-form, so it stays a plain field:
  // mark for check so the view repaints without zone.js (#115).
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly featureFlags = inject(FeatureFlagService);
  form: UntypedFormGroup = new UntypedFormGroup({});
  // batteryEnforced mirrors the battery-health-enforcement flag; false until it's read (#418 review).
  options: FormlyFormOptions = { formState: { batteryEnforced: false } };
  model: any = {};
  deviceModel = {};
  // A signal: written from the same Apollo callbacks as model (#115).
  readonly entityName = signal<string | undefined>(undefined);
  entityId: number;
  disabledStatuses = false;

  donors$: Observable<any>;
  donorInput$ = new Subject<string>();
  donorLoading = false;
  donorField: FormlyFieldConfig = {
    key: 'donorId',
    type: 'choice',
    className: 'px-2 ms-auto justify-content-end text-end',
    templateOptions: {
      label: 'Donor',
      //description: 'The donor this device is currently assigned to.',
      loading: this.donorLoading,
      typeahead: this.donorInput$,
      placeholder: 'Assign device to a Donor',
      multiple: false,
      searchable: true,
      items: [],
      required: false
    },
  };

  deviceRequests$: Observable<any>;
  deviceRequestInput$ = new Subject<string>();
  deviceRequestLoading = false;
  deviceRequestField: FormlyFieldConfig = {
    key: 'deviceRequestId',
    type: 'choice',
    className: 'ms-auto text-end',
    templateOptions: {
      label: 'Device Request',
      //description: 'The device request this device is currently assigned to.',
      loading: this.deviceRequestLoading,
      typeahead: this.deviceRequestInput$,
      placeholder: 'Assign device to a Device Request',
      multiple: false,
      searchable: true,
      items: [],
      required: false
    },
  };

  newNoteField: FormlyFieldConfig = {
    key: 'note.content',
    type: 'new-note',
    templateOptions: {
      placeholder: "Enter text and your initials. The current date and time will be automatically added to the note. Click the save button to save all your changes"
    }
  }

  notesField: FormlyFieldConfig = {
    type: 'notes',
    templateOptions: {
      notes: [],
    },
  }

  statusField: FormlyFieldConfig = {
    key: 'status',
    type: 'radio',
    className: 'col-md kit-status',
    defaultValue: 'DONATION_NEW',
    templateOptions: {
      label: 'Status of the device',
      options: KIT_STATUS_LABELS,
      required: true
    },
    validation: {
      show: true,
    },
    expressionProperties: {
      'templateOptions.disabled': (model) => {
        const s = model?.subStatus || {};
        return !!(s.needsFurtherInvestigation || s.needsSparePart || s.installationOfOSFailed || s.wipeFailed || s.lockedToUser);
      },
      // Low-battery lock (#232): only the 3 statuses, separate from the sub-status lock above.
      // Only while the server enforces it (battery-health-enforcement on), so the form is never stricter.
      'templateOptions.options': (model, formState) =>
        isBatteryLow(model) && formState?.batteryEnforced ? KIT_STATUS_LABELS_BATTERY_LOCKED : KIT_STATUS_LABELS,
      'validation.show': (model) => !!model?.showErrorState
    }
  }

  /*
    kit-info-input type is slightly complicated/unintuitive
    Check the custom-kit-info-input.ts file for the documentation on how to use and the underlying template.
   */
  fields: FormlyFieldConfig[] = [
    {
      fieldGroupClassName: 'd-flex flex-wrap gap-2 align-items-start py-2 border-top border-info',
      fieldGroup: [
        {
          key: 'type',
          type: 'kit-info-input',
          className: 'px-1',
          defaultValue: '',
          templateOptions: {
           label: "Device",
           type: "select",
            options: KIT_TYPES
          }
        },
        {
          key: 'ramCapacity',
          type: 'kit-info-input',
          className: 'px-1',
          resetOnHide: false,
          defaultValue: '',
          templateOptions: {
            label: "RAM",
            descriptor: "GB",
            type:"number"
          },
          hideExpression: (model, state, field) => {
            const data = field.parent.formControl.value || {};
            const unSupportedDevices = ['OTHER','COMMSDEVICE','BROADBANDHUB'];
            return unSupportedDevices.includes(data['type']);
          },
        },
        {
          key: 'typeOfStorage',
          type: 'kit-info-input',
          className: 'px-1',
          resetOnHide: false,
          defaultValue: '',
          templateOptions: {
            label: "Storage Type",
            type: "select",
            options: [
              {label: 'HDD', value: 'HDD' },
              {label: 'SSD', value: 'SSD' },
              {label: 'Hybrid', value: 'HYBRID' },
              {label: 'Unknown', value: 'UNKNOWN' }
            ]
          },
          hideExpression: (model, state, field) => {
            const data = field.parent.formControl.value || {};
            const unSupportedDevices = ['OTHER','COMMSDEVICE','PHONE','TABLET','BROADBANDHUB'];
            return unSupportedDevices.includes(data['type']);
          }
        },
        {
          key: 'storageCapacity',
          type: 'kit-info-input',
          className: 'px-1',
          resetOnHide: false,
          defaultValue: '',
          templateOptions: {
            label: "Capacity",
            type: "number",
            descriptor: "GB"
          },
          hideExpression: (model, state, field) => {
            const data = field.parent.formControl.value || {};
            const unSupportedDevices = ['OTHER','BROADBANDHUB'];
            return unSupportedDevices.includes(data['type']);
          }
        },
        {
          key: 'tpmVersion',
          type: 'kit-info-input',
          className: 'px-1',
          resetOnHide: false,
          defaultValue: '',
          templateOptions: {
            label: "TPM Version",
            // String in kits.graphqls (e.g. "2.0"); a number input is parseInt()-coerced and rejected by the server
            type: "text",
            descriptor: ""
          },
          hideExpression: (model, state, field) => {
            const data = field.parent.formControl.value || {};
            const unSupportedDevices = ['OTHER','COMMSDEVICE','PHONE','TABLET','BROADBANDHUB'];
            return unSupportedDevices.includes(data['type']);
          }
        },
        {
          key: 'batteryHealth',
          type: 'kit-info-input',
          className: 'px-1',
          resetOnHide: false,
          defaultValue: '',
          templateOptions: {
            label: "Battery Health",
            type: "number",
            descriptor: ""
          },
          expressionProperties: {
            'templateOptions.bgcolor': (model, state, field) => {
              const data = field.parent.formControl.value || {};
              const health = data['batteryHealth'];
              // Empty is red too: null > 50 and '' > 50 are both false.
              return health > BATTERY_HEALTH_OK_ABOVE ? 'green' : 'red';
            }
          },
          hideExpression: (model, state, field) => {
            const data = field.parent.formControl.value || {};
            const unSupportedDevices = ['OTHER','COMMSDEVICE','BROADBANDHUB'];
            return unSupportedDevices.includes(data['type']);
          }
        },
        {
          key: 'serialNo',
          type: 'kit-info-input',
          className: 'px-1',
          defaultValue: '',
          templateOptions: {
            label: "Serial Number"
          }
        },
        
        this.donorField
      ]
    },
    {
      fieldGroupClassName: 'd-flex gap-3',
      fieldGroup: [
        {
          key: 'make',
          type: 'input',
          className: 'col-md-2 px-0',
          defaultValue: '',
          templateOptions: {
            label: 'Make',
            rows: 2,
            placeholder: '',
            required: false
          }
        },
        {
          key: 'model',
          type: 'input',
          className: 'col-md-2 px-0',
          defaultValue: '',
          templateOptions: {
            label: 'Model',
            rows: 2,
            placeholder: '',
            required: true
          }
        },
        {
          key: 'lotId',
          type: 'input',
          className: 'ms-auto text-end',
          defaultValue: '',
          templateOptions: {
            label: "Lot ID"
          }
        }

      ]
    },
    {
      fieldGroupClassName: 'd-flex gap-3',
      fieldGroup: [
        {
          key: 'locationCode',
          type: 'input',
          className: 'col-md-2 px-0',
          defaultValue: '',
          templateOptions: {
            label: "Location Code"
          }
        },
        this.deviceRequestField
      ]
    },
    {
      fieldGroupClassName: 'row border-bottom-warning bordered p-2 mb-3',
      fieldGroup: [
        {
          fieldGroupClassName: 'd-flex flex-column',
          className: 'col-md',
          fieldGroup: [
            this.statusField,
            {
              template: '',
              expressionProperties: {
                // Names only the ticked flags (#448). The names are fixed strings, never user input.
                template: (model) => `
                  <div class="alert alert-warning mt-2 p-2" role="alert">
                    <small><strong>Status locked:</strong> Status changes are disabled while ${flagLockText(model?.subStatus)}</small>
                  </div>
                `,
              },
              hideExpression: (model) => {
                const s = model?.subStatus || {};
                return !(s.needsFurtherInvestigation || s.needsSparePart || s.installationOfOSFailed || s.wipeFailed || s.lockedToUser);
              }
            },
            {
              template: '',
              expressionProperties: {
                template: (model, formState) => batteryNote(model, !!formState?.batteryEnforced),
              },
              hideExpression: (model) => !isBatteryLow(model)
            }
          ]
        },
        {
          fieldGroupClassName: 'd-flex flex-column justify-content-between text-end',
          className: 'col-md-4',
          fieldGroup: [
            {
              key: 'subStatus.network',
              type: 'choice',
              className: 'text-start',
              templateOptions: {
                label: 'Network provider?',
                description: '',
                items: [
                  {label: 'Phone is Unlocked', value: 'UNLOCKED' },
                  {label: 'I don\'t know', value: 'UNKNOWN' },
                  {label: 'Locked: EE', value: 'EE' },
                  {label: 'Locked: O2', value: 'O2' },
                  {label: 'Locked: Three', value: 'Three' },
                  {label: 'Locked: Vodafone', value: 'Vodafone' },
                  {label: 'Locked: GiffGaff', value: 'GiffGaff' },
                  {label: 'Locked: Sky Mobile', value: 'SkyMobile' },
                  {label: 'Locked: Tesco Mobile', value: 'TescoMobile' },
                  {label: 'Locked: BT Mobile', value: 'BTMobile' },
                  {label: 'Locked: Virgin Mobile', value: 'VirginMobile' },
                  {label: 'Locked: Talk Talk', value: 'TalkTalk' },
                  {label: 'Locked: Other', value: 'OTHER' }
                ],
                required: true
              },
              resetOnHide: false,
              hideExpression: (model) => model?.type !== 'SMARTPHONE'
            },
            {
              key: 'subStatus.network',
              type: 'choice',
              className: 'text-start',
              templateOptions: {
                label: 'Network provider?',
                description: '',
                items: [
                  {label: 'I don\'t know', value: 'UNKNOWN' },
                  {label: 'EE', value: 'EE' },
                  {label: 'O2', value: 'O2' },
                  {label: 'Three', value: 'Three' },
                  {label: 'Vodafone', value: 'Vodafone' },
                  {label: 'GiffGaff', value: 'GiffGaff' },
                  {label: 'Sky Mobile', value: 'SkyMobile' },
                  {label: 'Tesco Mobile', value: 'TescoMobile' },
                  {label: 'BT Mobile', value: 'BTMobile' },
                  {label: 'Virgin Mobile', value: 'VirginMobile' },
                  {label: 'Talk Talk', value: 'TalkTalk' },
                  {label: 'Other', value: 'OTHER' }
                ],
                required: true
              },
              resetOnHide: false,
              hideExpression: (model) => model?.type !== 'COMMSDEVICE'
            },
            {
                key: 'subStatus.installedOSName',
                type: 'choice',
                className: 'text-start',
                resetOnHide: false,
                templateOptions: {
                  label: 'Installed OS',
                  description: 'What OS is installed on this device?',
                  type: 'array',
                  items: []
                },
                defaultValue: [],
                hideExpression: (model, state, field) => {
                  const data = field.parent.formControl.value || {};
                  const unSupportedDevices = ['OTHER','COMMSDEVICE','BROADBANDHUB'];
                  return unSupportedDevices.includes(data['type']);
                },
                expressionProperties: {
                  'templateOptions.items': (model, state, field) => {
                    const desktopOS = [
                      {label: 'Windows 11', value: 'WINDOWS_11'},
                      {label: 'Windows 10', value: 'WINDOWS_10'},
                      {label: 'Linux Mint', value: 'LINUX_MINT'},
                      {label: 'Mac OS', value: 'MAC_OS'},
                      {label: 'Chrome Flex', value: 'CHROME_FLEX'},
                      {label: 'Chrome OS', value: 'CHROME_OS'},
                      {label: 'Unsupported', value: 'UNSUPPORTED'}
                    ]
                    const phoneOS = [
                      {label: 'Android', value: 'ANDROID'},
                      {label: 'iOS', value: 'IOS'},
                      {label: 'Unsupported', value: 'UNSUPPORTED'}
                    ]
                    const props = {
                      'LAPTOP': desktopOS,
                      'TABLET': phoneOS,
                      'SMARTPHONE': phoneOS,
                      'ALLINONE': desktopOS,
                      'DESKTOP': desktopOS,
                    };
                    const values = props[model['type']];

                    return values;
                    },
                },
            },
            {
              key: 'subStatus.lockedToUser',
              type: 'kit-checkbox',
              className: '',
              resetOnHide: false,
              templateOptions: {
                label: 'Locked to user?',
                required: false,
                change: (field, $event) => {
                  const data = (field.parent.formControl as any).getRawValue() || {};
                  this.updateDisabledStatusFlag(data);
                },
              },
              hideExpression: (model, state, field) => {
                const data = (field.parent.formControl as any).getRawValue() || {};
                // A ticked flag stays visible at any status: the form locks the status while it is ticked, so hiding it would leave no way to release it (#449).
                if (data['subStatus']?.lockedToUser) { return false; }
                const supportedDevices = ['SMARTPHONE','TABLET','OTHER'];
                return !(supportedDevices.includes(data['type']));
              },
              validation: {
                show: false
              }
            },
            {
              key: 'subStatus.wipeFailed',
              type: 'kit-checkbox',
              className: '',
              resetOnHide: false,
              templateOptions: {
                label: 'Device wipe failed?',
                required: false,
                change: (field, $event) => {
                  const data = (field.parent.formControl as any).getRawValue() || {};
                  this.updateDisabledStatusFlag(data);
                },
              },
              hideExpression: (model, state, field) => {
                const data = (field.parent.formControl as any).getRawValue() || {};
                if (data['subStatus']?.wipeFailed) { return false; }
                const supportedDevices = ['DESKTOP','LAPTOP','ALLINONE','OTHER'];
                // Only show if device type is supported AND status is PROCESSING_START
                return !(supportedDevices.includes(data['type']) && data['status'] === 'PROCESSING_START');
              },
              validation: {
                show: false
              }
            },
            {
              key: 'subStatus.installationOfOSFailed',
              type: 'kit-checkbox',
              className: '',
              resetOnHide: false,
              templateOptions: {
                label: 'OS Installation failed?',
                required: false,
                change: (field, $event) => {
                  const data = (field.parent.formControl as any).getRawValue() || {};
                  this.updateDisabledStatusFlag(data);
                },
              },
              hideExpression: (model, state, field) => {
                const data = (field.parent.formControl as any).getRawValue() || {};
                if (data['subStatus']?.installationOfOSFailed) { return false; }
                // Hide if device is COMMSDEVICE/BROADBANDHUB OR if status is not PROCESSING_WIPED
                return (data['type'] === 'COMMSDEVICE' || data['type'] === 'BROADBANDHUB') || data['status'] !== 'PROCESSING_WIPED';
              },
              validation: {
                show: false
              }
            },
            {
              key: 'subStatus.needsFurtherInvestigation',
              type: 'kit-checkbox',
              className: '',
              resetOnHide: false,
              templateOptions: {
                label: 'Needs further investigation?',
                required: false,
                change: (field, $event) => {
                  const data = (field.parent.formControl as any).getRawValue() || {};
                  this.updateDisabledStatusFlag(data);
                },
              },
              hideExpression: (model, state, field) => {
                const data = (field.parent.formControl as any).getRawValue() || {};
                if (data['subStatus']?.needsFurtherInvestigation) { return false; }
                // Only show if status is PROCESSING_OS_INSTALLED
                return data['status'] !== 'PROCESSING_OS_INSTALLED';
              },
              validation: {
                show: false
              }
            },
            {
              key: 'subStatus.needsSparePart',
              type: 'kit-checkbox',
              className: '',
              resetOnHide: false,
              templateOptions: {
                label: 'Needs spare part?',
                required: false,
                change: (field, $event) => {
                  const data = (field.parent.formControl as any).getRawValue() || {};
                  this.updateDisabledStatusFlag(data);
                },

              },
              hideExpression: (model, state, field) => {
                const data = (field.parent.formControl as any).getRawValue() || {};
                if (data['subStatus']?.needsSparePart) { return false; }
                // Only show if status is PROCESSING_OS_INSTALLED
                return data['status'] !== 'PROCESSING_OS_INSTALLED';
              },
              validation: {
                show: false
              }
            },
          ]
        },
        {
          fieldGroupClassName: 'd-flex flex-column justify-content-between',
          className: 'col-md-4',
          fieldGroup: [
            this.newNoteField,
            this.notesField,
            {
              key: 'archived',
              type: 'radio',
              className: '',
              templateOptions: {
                type: 'array',
                label: 'Archived?',
                description: 'Archived kits are hidden from view',
                options: [
                  {label: 'Device Active and Visible', value: false },
                  {label: 'Archive and Hide this Device', value: true },
                ],
                required: true,
              }
            }
          ]
        }
      ]
    }
  ];

  updateDisabledStatusFlag(data: any) {
    this.disabledStatuses = data['subStatus']['needsFurtherInvestigation'] || data['subStatus']['needsSparePart'] || data['subStatus']['installationOfOSFailed'] || data['subStatus']['wipeFailed'] || data['subStatus']['lockedToUser'];

    const disabledStatusGroup = ['ALLOCATION_DELIVERY_ARRANGED','ALLOCATION_QC_COMPLETED','ALLOCATION_READY','DISTRIBUTION_DELIVERED'];
    const currentStatus = data['status'];

    if(this.disabledStatuses && disabledStatusGroup.includes(currentStatus)) {
      console.log('Invalidating');
      setTimeout(() => {
        this.statusField.formControl.setErrors({incorrect: true, serverError: { message: "Error"}});
        // formly-form is OnPush: repaint the status field's error without relying on zone.js (#115).
        this.statusField.options?.detectChanges?.(this.statusField);
      });
      this.statusField.formControl.markAsTouched();
      this.toastr.error(`
        <small></small>
        `, 'Choose a valid status', {
          enableHtml: true,
          disableTimeOut: true
        });
    } else {
      const statusControl = this.form.get('status');
      if (statusControl) {
        statusControl.setErrors(null);
      }
      if(this.toastr.currentlyActive > 0) {
        this.toastr.remove(this.toastr.toasts[0].toastId);
      }
    }
  }

  getFormData() {
    return this.form.getRawValue();
  }

  private queryRef = this.apollo
    .watchQuery({
      query: QUERY_ENTITY,
      variables: {}
    });

  private normalizeData(data: any) {
    // Apollo v4 freezes query results; deep-copy nested objects that Formly writes into (defaultValue,
    // two-way ngModel) — a shallow spread leaves subStatus frozen and silently drops writes,
    // which is what caused the "Needs Further Investigation" checkbox to render blank for records
    // whose flag was actually true.
    data = {
      ...data,
      subStatus: { ...(data.subStatus || {}) },
    };
    if (data.donor && data.donor.id) {
      data.donorId = data.donor.id;
      this.donorField.templateOptions['items'] = [
        {label: this.donorName(data.donor), value: data.donor.id}
      ];
    }

    if (data.deviceRequest && data.deviceRequest.id) {
      data.deviceRequestId = data.deviceRequest.id;
      this.deviceRequestField.templateOptions['items'] = [
        {label: this.organisationName(data.deviceRequest), value: data.deviceRequest.id}
      ];
    }

    this.newNoteField.templateOptions['kitId'] = this.entityId

    this.displayNotes(data)

    return data;
  }

  private displayNotes(data) {
    if (data.notes) {
      const notes = []
      data.notes.forEach(n => {
        notes.push({ content: n.content, id: n.id, volunteer: n.volunteer, updated_at: n.updatedAt });

      });
      this.notesField.templateOptions['notes'] = notes;
    }
  }

  private formatMakeAndModel(make: string, model: string) {
    return `${make || ''}||${model || ''}`
      .split('||')
      .filter(f => f.trim().length)
      .join(' ')
      .trim();
  }

  private fetchData() {
    if (!this.entityId) {
      return;
    }

    this.queryRef.refetch({
      id: this.entityId
    }).then(res => {
      this.cdr.markForCheck();
      if (res.data && res.data['kit']) {
        const data = res.data['kit'];
        this.model = this.normalizeData(data);
        this.entityName.set(this.formatMakeAndModel(this.model['make'], this.model['model']));
        this.updateDisabledStatusFlag(data);
      } else {
        this.model = {};
        this.entityName.set('Not Found!');
        this.toastr.error(`
        <small>Unable to find a device with the id: ${this.entityId}</small>
        `, 'GraphQL Error', {
          enableHtml: true,
          timeOut: 15000,
          disableTimeOut: true
        });
      }
    }, err => {
      toastWarning(this.toastr, err, 'GraphQL Error', { timeOut: 15000, disableTimeOut: true });
    });
  }


  ngOnInit() {
    // Lock the low-battery statuses only while the server enforces it (#418 review). A flag that
    // can't be read comes back off, so the form warns but doesn't lock; the server still decides.
    this.featureFlags.isEnabled('battery-health-enforcement').subscribe(enabled => {
      this.options.formState.batteryEnforced = enabled;
      this.cdr.markForCheck();
    });

    const donorRef = this.apollo
      .watchQuery({
        query: AUTOCOMPLETE_DONORS,
        variables: {
        }
      });

    this.donors$ = concat(
      of([]),
      this.donorInput$.pipe(
        debounceTime(200),
        distinctUntilChanged(),
        tap(() => this.donorLoading = true),
        switchMap(term => from(donorRef.refetch({
          term: term
        })).pipe(
          catchError(() => {
            this.toastr.error('Failed to load donors for filter');
            return of([]);
          }),
          tap(() => this.donorLoading = false),
          switchMap(res => {
            const data = res['data']['donorsConnection']['content'].map(v => {
              return {
                label: `${this.donorName(v)}`, value: v.id
              };
            });
            return of(data);
          })
        ))
      )
    );

    const deviceRequestRef = this.apollo
      .watchQuery({
        query: AUTOCOMPLETE_DEVICE_REQUESTS,
        variables: {
        }
      });

    this.deviceRequests$ = concat(
      of([]),
      this.deviceRequestInput$.pipe(
        debounceTime(200),
        distinctUntilChanged(),
        tap(() => this.deviceRequestLoading = true),
        switchMap(term => from(deviceRequestRef.refetch({
          term: term,
          numericterm: isNaN(Number(term)) ? -1 : Number(term)
          })).pipe(
          catchError(() => {
            this.toastr.error('Failed to load device requests for filter');
            return of([]);
          }),
          tap(() => this.deviceRequestLoading = false),
          switchMap(res => {
            const data = res['data']['deviceRequestConnection']['content'].map(v => {
              return {
                label: `${this.organisationName(v)}`, value: v.id
              };
            });
            return of(data);
          })
        ))
      )
    );

    this.sub = this.activatedRoute.params.subscribe(params => {
      this.cdr.markForCheck();
      this.entityId = +params['kitId'];
      this.titleService.setTitle(`TaDa - Device ${this.entityId}`);
      this.fetchData();
    });

    this.sub.add(
      this.user$.subscribe((user) => {
        this.user.set(user);
      })
    );

    this.sub.add(this.donors$.subscribe(data => {
      this.donorField.templateOptions['items'] = data;
    }));

    this.sub.add(this.deviceRequests$.subscribe(data => {
      this.deviceRequestField.templateOptions['items'] = data;
    }));
  }

  donorName(data) {
    return `${data.name || ''}||${data.id || ''}`
      .split('||')
      .filter(f => f.trim().length)
      .join(' / ')
      .trim();
  }

  organisationName(data) {
    return `${data.referringOrganisationContact.referringOrganisation.name || ''}||${data.referringOrganisationContact.fullName || ''}||${data.id || ''}`
      .split('||')
      .filter(f => f.trim().length)
      .join(' / ')
      .trim();
  }

  ngOnDestroy() {
    if (this.sub) {
      this.sub.unsubscribe();
    }
  }

  updateEntity(data: any) {
    if (warnIfFormInvalid(this.form, this.fields, this.toastr)) return;
    data.id = this.entityId;

    // we set the value of content to a blank string if it is null so as to not create issues in the back
    // it will be checked to see if it is blank in the backend anyway so that blank notes are not created
    if (data.note.content == null){
      data.note.content = ""
    }
    this.apollo.mutate({
      mutation: UPDATE_ENTITY,
      variables: {
        data
      }
    }).subscribe(res => {
      this.cdr.markForCheck();
      this.model = this.normalizeData(res.data['updateKit']);
      this.entityName.set(this.formatMakeAndModel(this.model['make'], this.model['model']));
      this.toastr.info(`
      <small>Successfully updated device ${this.entityName()}</small>
      `, 'Updated Device', {
        enableHtml: true
      });
    }, err => {
      toastError(this.toastr, err, 'Update Error');
    });
  }

  deleteEntity() {
    this.apollo.mutate<any>({
      mutation: DELETE_ENTITY,
      variables: { id: this.entityId }
    }).subscribe(res => {
      if (res.data.deleteKit) {
        this.toastr.info(`
        <small>Successfully deleted device ${this.entityName()}</small>
        `, 'Device Deleted', {
          enableHtml: true
        });
        this.router.navigate(['/dashboard/devices']);
      }
    }, err => {
      toastError(this.toastr, err, 'Error Deleting Device');
    });
  }
}
