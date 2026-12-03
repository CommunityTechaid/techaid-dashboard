import { Component, ViewChild, ViewEncapsulation, OnInit, OnDestroy, ChangeDetectionStrategy, ChangeDetectorRef, inject, signal } from '@angular/core';
import { Subject, of, forkJoin, Observable, Subscription, concat, from } from 'rxjs';
import { debounceTime, distinctUntilChanged, tap, switchMap, catchError } from 'rxjs/operators';
import { NgbModal, NgbNav, NgbNavItem, NgbNavItemRole, NgbNavLink, NgbNavLinkBase, NgbNavContent, NgbNavOutlet } from '@ng-bootstrap/ng-bootstrap';
import { ToastrService } from 'ngx-toastr';
import gql from 'graphql-tag';
import { Apollo } from 'apollo-angular';
import { UntypedFormGroup, ReactiveFormsModule } from '@angular/forms';
import { FormlyFormOptions, FormlyFieldConfig, FormlyModule } from '@ngx-formly/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Select } from '@ngxs/store';
import { UserState } from '@app/state/state.module';
import { User } from '@app/state/user/user.state';

import { take } from 'rxjs/operators';
import { FeatureFlagService } from '@app/shared/services/feature-flag.service';
import { MEMBERSHIP_FLAG, MEMBERSHIP_SELECTION } from '@app/shared/membership/membership';
import { MembershipBadgesComponent } from '@app/shared/membership/membership-badges.component';
import { DeviceRequestComponent } from '../device-request-component/device-request-component.component';
import { EntityAuditComponent } from '../entity-audit/entity-audit.component';
import { canViewAudit } from '../entity-audit/audit-strategy';
import { REFEREE_AUDIT } from '../entity-audit/referee-audit.strategy';
import { toastError, toastWarning } from '@app/shared/utils/error-toast';

const queryEntity = (contact: string, org: string) => gql`
  query findReferringOrganisationContact($id: Long) {
    referringOrganisationContact(where: { id: { _eq: $id } }) {
      id
      fullName
      email
      phoneNumber
      address
      createdAt
      updatedAt
      archived
      ${contact}
      referringOrganisation {
        id
        name
        ${org}
      }
      notes {
        id
        content
        volunteer
        createdAt
        updatedAt
      }
    }
  }
`;

const updateEntity = (contact: string, org: string) => gql`
  mutation updateReferringOrganisation($data: UpdateReferringOrganisationContactInput!) {
    updateReferringOrganisationContact(data: $data) {
      id
      fullName
      email
      phoneNumber
      address
      archived
      ${contact}
      referringOrganisation {
        id
        name
        ${org}
      }
      notes {
        id
        content
        volunteer
        createdAt
        updatedAt
      }
    }
  }
`;

// Membership fields are requested only while the membership flag is on (techaid-server#311).
const QUERY_ENTITY = queryEntity('', '');
const QUERY_ENTITY_MEMBERSHIP = queryEntity('isMembershipContact', MEMBERSHIP_SELECTION);
const UPDATE_ENTITY = updateEntity('', '');
const UPDATE_ENTITY_MEMBERSHIP = updateEntity('isMembershipContact', MEMBERSHIP_SELECTION);

const MEMBERSHIP_CONTACT_GROUP: FormlyFieldConfig = {
  fieldGroupClassName: 'row',
  fieldGroup: [
    {
      key: 'isMembershipContact',
      type: 'radio',
      className: 'col-md-6',
      templateOptions: {
        type: 'array',
        label: 'Is membership contact?',
        description: "Membership contacts hear about the organisation's membership and renewals. An organisation can have more than one.",
        options: [
          {label: 'Not a membership contact', value: false },
          {label: 'Membership contact for this organisation', value: true },
        ],
        required: true,
        attributes: { 'data-testid': 'referee-membership-contact' },
      },
      expressionProperties: {
        'templateOptions.disabled': (model, formState) => !!formState?.disabled,
      },
    }
  ],
};

const DELETE_ENTITY = gql`
  mutation deleteReferringOrganisationContact($id: ID!) {
    deleteReferringOrganisationContact(id: $id)
  }
`;

// #345: the picker needs only id + name, so it uses the narrow referringOrganisationsPublic lookup
// (the one the public request form already uses) instead of referringOrganisationsConnection, which
// needs read:organisations and returns full organisation records. A user holding only
// write:referees can therefore search organisations. The public query is unpaged, so the result is
// capped client-side to the old page size.
const AUTOCOMPLETE_REFERRING_ORGANISATIONS = gql`
query findAutocompleteReferringOrganisations($term: String) {
  referringOrganisationsPublic(where: {
    name: { _contains: $term }
    archived: { _eq: false }
  }){
    id
    name
  }
}
`;
const AUTOCOMPLETE_LIMIT = 50;

// The fullName a GDPR-erased contact is left with. Mirrors the server's
// ReferringOrganisationContact.GDPR_ERASED_NAME (set by the gdpr.performgdprcleanup SQL), which also
// blanks email, phone and address. Staff must still be able to archive / un-archive an erased contact
// from this form, so its blank email and address are not required.
const GDPR_ERASED_NAME = 'Contact - Erased due to GDPR policy';
const isErased = (model: any): boolean => model?.fullName === GDPR_ERASED_NAME;

@Component({
    selector: 'app-referring-organisation-contact-info',
    templateUrl: './referring-organisation-contact-info.component.html',
    styleUrls: ['./referring-organisation-contact-info.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [RouterLink, NgbNav, NgbNavItem, NgbNavItemRole, NgbNavLink, NgbNavLinkBase, NgbNavContent, ReactiveFormsModule, FormlyModule, DeviceRequestComponent, NgbNavOutlet, MembershipBadgesComponent, EntityAuditComponent]
})
export class ReferringOrganisationContactInfoComponent implements OnInit, OnDestroy {

  constructor(
    private modalService: NgbModal,
    private activatedRoute: ActivatedRoute,
    private router: Router,
    private toastr: ToastrService,
    private apollo: Apollo,
    private flags: FeatureFlagService
  ) {}
  sub: Subscription;
  // model (the formly model), fields and options.formState stay plain and are marked for check where
  // they are written async; fullName, user and membershipEnabled are signals (#115).
  private readonly cdr = inject(ChangeDetectorRef);
  form: UntypedFormGroup = new UntypedFormGroup({});
  options: FormlyFormOptions = {
    formState: {
      disabled: true
    }
  };
  model: any = {};
  readonly fullName = signal<string>(undefined);
  refereeId: number;
  referringOrganisationId: number;
  readonly user = signal<User>(undefined);
  /** History tab (#234): the referee audit strategy, and the permission check the template uses. */
  readonly refereeAudit = REFEREE_AUDIT;
  readonly canViewAudit = canViewAudit;
  @Select(UserState.user) user$: Observable<User>;

  newNoteField: FormlyFieldConfig = {
    key: 'note.content',
    type: 'referee-new-note',
    templateOptions: {
      placeholder: "Type your note here and hit save"
    }
  }

  notesField: FormlyFieldConfig = {
    type: 'referee-notes',
    templateOptions: {
      notes: [],
    },
  }

  referringOrganisations$: Observable<any>;
  referringOrganisationInput$ = new Subject<string>();
  referringOrganisationLoading = false;
  referringOrganisationField: FormlyFieldConfig = {
    key: 'referringOrganisationId',
    type: 'choice',
    className: 'ms-auto text-end',
    templateOptions: {
      label: 'Referring Organisation',
      description: 'The organisation this referee is currently assigned to.',
      loading: this.referringOrganisationLoading,
      typeahead: this.referringOrganisationInput$,
      placeholder: 'Assign referee to a Referring Organisation',
      multiple: false,
      searchable: true,
      items: [],
      // The server's UpdateReferringOrganisationContactInput.referringOrganisationId is @NotNull: an
      // empty select used to send null and the whole save failed with "Illegal arguments".
      required: true
    },
    validation: {
      show: false,
    },
    expressionProperties: {
      'validation.show': (model) => !!model?.showErrorState,
    },
  };

  fields: FormlyFieldConfig[] = [
    {
      fieldGroupClassName: 'd-flex gap-3',
      fieldGroup: [
        {
          key: 'fullName',
          type: 'input',
          className: 'col-md-6 px-0',
          defaultValue: '',
          templateOptions: {
            label: 'Full Name',
            placeholder: '',
            required: true,
          },
          validation: {
            show: false,
          },
          expressionProperties: {
            'validation.show': (model) => !!model?.showErrorState,
            'templateOptions.disabled': (model, formState) => !!formState?.disabled,
          },
        },
        this.referringOrganisationField
      ]
    },
    {
      fieldGroupClassName: 'row',
      fieldGroup: [
        {
          key: 'email',
          type: 'input',
          className: 'col-md-6',
          defaultValue: '',
          templateOptions: {
            label: 'Email',
            type: 'email',
            pattern: /^(([^<>()\[\]\\.,;:\s@"]+(\.[^<>()\[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/,
            placeholder: '',
            // The server's UpdateReferringOrganisationContactInput.email is @NotBlank @Email: an emptied
            // field used to send '' and the whole save failed with a raw "must not be blank" error.
            // GDPR-erased contacts are exempt (see GDPR_ERASED_NAME).
            required: true
          },
          validation: {
            show: false,
          },
          expressionProperties: {
            'validation.show': (model) => !!model?.showErrorState,
            'templateOptions.disabled': (model, formState) => !!formState?.disabled,
            'templateOptions.required': (model) => !isErased(model),
          },
        },
        {
          key: 'phoneNumber',
          type: 'input',
          className: 'col-md-6',
          defaultValue: '',
          templateOptions: {
            label: 'Phone Number',
            required: false
          },
          validation: {
            show: false,
          },
          expressionProperties: {
            'validation.show': (model) => !!model?.showErrorState,
            'templateOptions.disabled': (model, formState) => !!formState?.disabled,
          },
        }
      ]
    },
    {
      fieldGroupClassName: 'row',
      fieldGroup: [
        {
          key: 'address',
          type: 'place',
          className: 'col-md-12',
          defaultValue: '',
          templateOptions: {
            label: 'Referee Address',
            placeholder: 'Your address',
            required: true
          },
          validation: {
            show: false
          },
          expressionProperties: {
            'validation.show': (model) => !!model?.showErrorState,
            // An erased contact's address is '' (see GDPR_ERASED_NAME); it must not block archiving.
            'templateOptions.required': (model) => !isErased(model),
          }
        }
      ]
    },
    {
      fieldGroupClassName: 'row',
      fieldGroup: [
        {
          key: 'archived',
          type: 'radio',
          className: 'col-md-6',
          templateOptions: {
            type: 'array',
            label: 'Archived?',
            description: 'Archived referees are hidden from view',
            options: [
              {label: 'Referee active and visible', value: false },
              {label: 'Archive and hide this referee', value: true },
            ],
            required: true,
          }
        }
      ],
    },
    {
      fieldGroupClassName: 'row',
      fieldGroup: [
        { className: 'col-md-6', fieldGroup: [this.newNoteField] },
        { className: 'col-md-6', fieldGroup: [this.notesField] },
      ],
    },
  ];


  /** Membership flag; null until the flag has loaded. */
  readonly membershipEnabled = signal<boolean | null>(null);

  private queryRef = this.apollo.watchQuery({
    query: QUERY_ENTITY,
    variables: {},
  });

  private membershipQueryRef = this.apollo.watchQuery({
    query: QUERY_ENTITY_MEMBERSHIP,
    variables: {},
  });

  modal(content) {
    this.modalService.open(content, { centered: true });
  }

  private normalizeData(data: any) {
    data = structuredClone(data); // Apollo v4 deep-freezes query/mutation responses; deep-clone before Formly writes to nested objects

    this.newNoteField.templateOptions['refereeId'] = this.refereeId;
    this.displayNotes(data);

    if (data.referringOrganisation && data.referringOrganisation.id) {
      data.referringOrganisationId = data.referringOrganisation.id;
      this.referringOrganisationField.templateOptions['items'] = [
        {label: this.referringOrganisationName(data.referringOrganisation), value: data.referringOrganisation.id}
      ];
    }
    return data;
  }

  private displayNotes(data) {
    if (data.notes) {
      const notes = [];
      data.notes.forEach(n => {
        notes.push({ content: n.content, id: n.id, volunteer: n.volunteer, updated_at: n.updatedAt });
      });
      this.notesField.templateOptions['notes'] = notes;
    }
  }

  private fetchData() {
    if (!this.refereeId || this.membershipEnabled() === null) {
      return;
    }

    (this.membershipEnabled() ? this.membershipQueryRef : this.queryRef)
      .refetch({
        id: this.refereeId,
      })
      .then(
        (res) => {
          this.cdr.markForCheck();
          if (res.data && res.data['referringOrganisationContact']) {
            const data = res.data['referringOrganisationContact'];
            this.model = this.normalizeData(data);
            this.fullName.set(this.model['fullName']);
            this.referringOrganisationId = this.model['referringOrganisation']?.['id'];
          } else {
            this.model = {};
            this.fullName.set('Not Found!');
          }
        },
        (err) => {
          toastWarning(this.toastr, err, 'GraphQL Error', { timeOut: 15000, disableTimeOut: true });
        }
      );
  }

  ngOnInit() {
    const referringOrganisationRef = this.apollo
      .watchQuery({
        query: AUTOCOMPLETE_REFERRING_ORGANISATIONS,
        variables: {
        }
      });

    this.referringOrganisations$ = concat(
      of([]),
      this.referringOrganisationInput$.pipe(
        debounceTime(200),
        distinctUntilChanged(),
        tap(() => this.referringOrganisationLoading = true),
        switchMap(term => from(referringOrganisationRef.refetch({
          term: term
        })).pipe(
          catchError(() => {
            this.toastr.error('Failed to load referring organisations for filter');
            return of([]);
          }),
          tap(() => this.referringOrganisationLoading = false),
          switchMap(res => {
            const data = (res['data']['referringOrganisationsPublic'] ?? []).slice(0, AUTOCOMPLETE_LIMIT).map(v => {
              return {
                label: `${this.referringOrganisationName(v)}`, value: v.id
              };
            });
            return of(data);
          })
        ))
      )
    );

    this.sub = this.activatedRoute.params.subscribe((params) => {
      this.refereeId = +params['refereeId'];
      this.fetchData();
    });

    this.sub.add(
      this.flags.isEnabled(MEMBERSHIP_FLAG).subscribe((enabled) => {
        this.cdr.markForCheck();
        this.membershipEnabled.set(enabled);
        if (enabled) {
          // Between Address and Archived: Archived is the second-to-last group (notes are last).
          this.fields = [...this.fields.slice(0, -2), MEMBERSHIP_CONTACT_GROUP, ...this.fields.slice(-2)];
        }
        this.fetchData();
      })
    );

    this.sub.add(
      this.user$.subscribe((user) => {
        // The user signal repaints the host, which reads options.formState.disabled.
        this.user.set(user);
        this.options.formState.disabled = !(user && user.authorities && user.authorities['write:referees']);
      })
    );

    this.sub.add(this.referringOrganisations$.subscribe(data => {
      this.referringOrganisationField.templateOptions['items'] = data;
    }));
  }

  referringOrganisationName(data) {
    return `${data.name || ''}||${data.id || ''}`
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
    if (!this.form.valid) {
      this.model['showErrorState'] = true;
      return;
    }
    data.id = this.refereeId;

    if (data.note && data.note.content == null) {
      data.note.content = "";
    }

    this.apollo
      .mutate({
        mutation: this.membershipEnabled() ? UPDATE_ENTITY_MEMBERSHIP : UPDATE_ENTITY,
        variables: {
          data,
        },
      })
      .subscribe(
        (res) => {
          this.cdr.markForCheck();
          this.model = this.normalizeData(res.data['updateReferringOrganisationContact']);
          this.fullName.set(this.model['fullName']);
          this.toastr.info(
            `
      <small>Successfully updated referee ${this.fullName()}</small>
      `,
            'Updated Referee',
            {
              enableHtml: true,
            }
          );
        },
        (err) => {
          toastError(this.toastr, err, 'Update Error');
        }
      );
  }

  deleteEntity() {
    this.apollo
      .mutate<any>({
        mutation: DELETE_ENTITY,
        variables: { id: this.refereeId },
      })
      .subscribe(
        (res) => {
          if (res.data.deleteReferringOrganisationContact) {
            this.toastr.info(
              `
        <small>Successfully deleted referee ${this.fullName()}</small>
        `,
              'Referee Deleted',
              {
                enableHtml: true,
              }
            );
            this.router.navigate(['/dashboard/referring-organisation-contacts']);
          }
        },
        (err) => {
          toastError(this.toastr, err, 'Error Deleting Referee');
        }
      );
  }
}
