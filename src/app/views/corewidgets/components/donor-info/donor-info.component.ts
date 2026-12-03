import { Component, ViewChild, ViewEncapsulation, OnInit, OnDestroy, ChangeDetectionStrategy, ChangeDetectorRef, inject, signal } from '@angular/core';
import { concat, Subject, of, forkJoin, Observable, Subscription, from } from 'rxjs';
import { debounceTime, distinctUntilChanged, switchMap, tap, catchError } from 'rxjs/operators';
import { NgbModal, NgbNav, NgbNavItem, NgbNavItemRole, NgbNavLink, NgbNavLinkBase, NgbNavContent, NgbNavOutlet } from '@ng-bootstrap/ng-bootstrap';
import { ToastrService } from 'ngx-toastr';
import gql from 'graphql-tag';
import { Apollo } from 'apollo-angular';
import { UntypedFormGroup, ReactiveFormsModule } from '@angular/forms';
import { FormlyFormOptions, FormlyFieldConfig, FormlyModule } from '@ngx-formly/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { UpdateFormDirty } from '@ngxs/form-plugin';
import { Select } from '@ngxs/store';
import { User, UserState } from '@app/state/user/user.state';
import { KIT_STATUS } from '../kit-info/kit-info.component';

import { KitComponent } from '../kit-component/kit-component.component';
import { EntityAuditComponent } from '../entity-audit/entity-audit.component';
import { canViewAudit } from '../entity-audit/audit-strategy';
import { DONOR_AUDIT } from '../entity-audit/donor-audit.strategy';
import { toastError, toastWarning } from '@app/shared/utils/error-toast';

const QUERY_ENTITY = gql`
query findDonor($id: Long) {
  donor(where: {
    id: {
      _eq: $id
    }
  }){
    id
    name
    postCode
    phoneNumber
    email
    referral
    archived
    isLeadContact
    updatedAt
    donorParent {
      id
      name
    }
    kits {
      id
      model
      age
      type
      status
      location
      updatedAt
      createdAt
    }
  }
}
`;

const UPDATE_ENTITY = gql`
mutation updateDonor($data: UpdateDonorInput!) {
  updateDonor(data: $data){
    id
    postCode
    phoneNumber
    email
    name
    referral
    archived
    isLeadContact
    updatedAt
    donorParent {
      id
      name
    }
    kits {
      id
      model
      age
      type
      status
      location
      updatedAt
      createdAt
    }
  }
}
`;

const DELETE_ENTITY = gql`
mutation deleteDonor($id: ID!) {
  deleteDonor(id: $id)
}
`;

const AUTOCOMPLETE_DONOR_PARENTS = gql`
query findAutocompleteDonorParents($term: String) {
  donorParentsConnection(page: {
    size: 50
  }, where: {
    name: { _contains: $term }
    archived: { _eq: false }
  }){
    content  {
      id
      name
    }
  }
}
`;

@Component({
    selector: 'donor-info',
    styleUrls: ['donor-info.scss'],
    templateUrl: './donor-info.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [RouterLink, NgbNav, NgbNavItem, NgbNavItemRole, NgbNavLink, NgbNavLinkBase, NgbNavContent, ReactiveFormsModule, FormlyModule, KitComponent, NgbNavOutlet, EntityAuditComponent]
})
export class DonorInfoComponent implements OnInit, OnDestroy {


  constructor(
    private modalService: NgbModal,
    private activatedRoute: ActivatedRoute,
    private router: Router,
    private toastr: ToastrService,
    private apollo: Apollo
  ) {

  }
  sub: Subscription;
  // model and options.formState are written from Apollo/router/store callbacks; model feeds formly-form, so it
  // stays a plain field: mark for check so the view repaints without zone.js (#115).
  private readonly cdr = inject(ChangeDetectorRef);
  form: UntypedFormGroup = new UntypedFormGroup({});
  options: FormlyFormOptions = {
    formState: {
      disabled: true
    }
  };
  model: any = {};
  // Signals: written from Apollo and store callbacks (#115).
  readonly entityName = signal<string | undefined>(undefined);
  entityId: number;
  donorParentId: number;
  public readonly user = signal<User | undefined>(undefined);
  /** History tab (#234): the donor audit strategy, and the permission check the template uses. */
  readonly donorAudit = DONOR_AUDIT;
  readonly canViewAudit = canViewAudit;
  @Select(UserState.user) user$: Observable<User>;

  ages = {
    0: 'I don\'t know',
    1: 'Less than a year',
    2: '1 - 2 years',
    4: '3 - 4 years',
    5: '5 - 6 years',
    6: 'more than 6 years old'
  };

  donorParents$: Observable<any>;
  donorParentInput$ = new Subject<string>();
  donorParentLoading = false;
  donorParentField: FormlyFieldConfig = {
    key: 'donorParentId',
    type: 'choice',
    className: 'ms-auto text-end',
    templateOptions: {
      label: 'Parent Donor',
      description: 'The parent donor for this donor.',
      loading: this.donorParentLoading,
      typeahead: this.donorParentInput$,
      placeholder: 'Assign donor to an associated Parent Donor',
      multiple: false,
      searchable: true,
      items: [],
      required: true
    },
  };


  fields: FormlyFieldConfig[] = [
    {
      fieldGroupClassName: 'd-flex gap-3',
      fieldGroup: [
        {
          key: 'name',
          type: 'input',
          className: 'col-md-6 px-0',
          defaultValue: '',
          templateOptions: {
            label: 'Full Name',
            placeholder: '',
            required: false
          },
          validation: {
            show: false,
          },
          expressionProperties: {
            'validation.show': (model) => !!model?.showErrorState,
            'templateOptions.disabled': (model, formState) => !!formState?.disabled,
          },
        },
        this.donorParentField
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
            required: true
          },
          validation: {
            show: false,
          },
          expressionProperties: {
            'templateOptions.required': (model) => !model?.phoneNumber?.length,
            'validation.show': (model) => !!model?.showErrorState,
            'templateOptions.disabled': (model, formState) => !!formState?.disabled,
          },
        },
        {
          key: 'phoneNumber',
          type: 'input',
          className: 'col-md-6',
          defaultValue: '',
          templateOptions: {
            label: 'Phone Number',
            pattern: /\+?[0-9]+/,
            required: true
          },
          validation: {
            show: false,
          },
          expressionProperties: {
            'templateOptions.required': (model) => !model?.email?.length,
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
          key: 'postCode',
          type: 'place',
          className: 'col-md-6',
          defaultValue: '',
          templateOptions: {
            label: 'Address',
            placeholder: '',
            postCode: false,
            required: false
          },
          validation: {
            show: false,
          },
          expressionProperties: {
            'validation.show': (model) => !!model?.showErrorState,
            'templateOptions.disabled': (model, formState) => !!formState?.disabled,
          },
        },
        {
          key: 'isLeadContact',
          type: 'checkbox',
          className: 'col-md-6 text-end mt-4',
          defaultValue: '',
          templateOptions: {
            label: 'Is a lead contact?',
            placeholder: 'This preserves contacts for drop points so they kept permanently',
            required: false
          },
          validation: {
            show: false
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
            description: 'Archived donors are hidden from view',
            options: [
              {label: 'Donor active and visible', value: false },
              {label: 'Archive and hide this donor', value: true },
            ],
            required: true,
          }
        }
      ]
    }
  ];

  kitStatus: any = KIT_STATUS;

  private queryRef = this.apollo
    .watchQuery({
      query: QUERY_ENTITY,
      variables: {}
    });

  modal(content) {
    this.modalService.open(content, { centered: true });
  }

  private normalizeData(data: any) {
    data = { ...data }; // Apollo v3 freezes query results in dev mode; copy before mutating

    if (data.donorParent && data.donorParent.id) {
      data.donorParentId = data.donorParent.id;
      this.donorParentField.templateOptions['items'] = [
        {label: this.donorParentName(data.donorParent), value: data.donorParent.id}
      ];
    }
    return data;
  }

  private fetchData() {
    if (!this.entityId) {
      return;
    }

    this.queryRef.refetch({
      id: this.entityId
    }).then(res => {
      this.cdr.markForCheck();
      if (res.data && res.data['donor']) {
        const data = res.data['donor'];
        this.model = this.normalizeData(data);
        this.donorParentId = this.model['donorParent']?.['id']; // null for a donor with no parent donor
        this.entityName.set(`${this.model['name'] || ''}/${this.model['email'] || ''}/${this.model['phoneNumber'] || ''}`.trim().split('/').filter(f => f.trim().length > 0)[0]);
      } else {
        this.model = {};
        this.entityName.set('Not Found!');
      }
    }, err => {
      toastWarning(this.toastr, err, 'GraphQL Error', { timeOut: 15000, disableTimeOut: true });
    });
  }

  ngOnInit() {
    const donorParentRef = this.apollo
      .watchQuery({
        query: AUTOCOMPLETE_DONOR_PARENTS,
        variables: {
        }
      });

    this.donorParents$ = concat(
      of([]),
      this.donorParentInput$.pipe(
        debounceTime(200),
        distinctUntilChanged(),
        tap(() => this.donorParentLoading = true),
        switchMap(term => from(donorParentRef.refetch({
          term: term
        })).pipe(
          catchError(() => {
            this.toastr.error('Failed to load donor parents for filter');
            return of([]);
          }),
          tap(() => this.donorParentLoading = false),
          switchMap(res => {
            const data = res['data']['donorParentsConnection']['content'].map(v => {
              return {
                label: `${this.donorParentName(v)}`, value: v.id
              };
            });
            return of(data);
          })
        ))
      )
    );

    this.sub = this.activatedRoute.params.subscribe(params => {
      this.cdr.markForCheck();
      this.entityId = +params['donorId'];
      this.fetchData();
    });

    this.sub.add(this.user$.subscribe(user => {
        this.cdr.markForCheck();
        this.user.set(user);
        this.options.formState.disabled = !(user && user.authorities && user.authorities['write:donors']);
    }));

    this.sub.add(this.donorParents$.subscribe(data => {
      this.donorParentField.templateOptions['items'] = data;
    }));
  }

  donorParentName(data) {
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
    data.id = this.entityId;
    //data.remove('businessName');
    this.apollo.mutate({
      mutation: UPDATE_ENTITY,
      variables: {
        data
      }
    }).subscribe(res => {
      this.cdr.markForCheck();
      this.model = this.normalizeData(res.data['updateDonor']);
      this.entityName.set(`${this.model['name'] || ''} ${this.model['email'] || ''} ${this.model['phoneNumber'] || ''}`.trim().split(' ')[0]);
      this.toastr.info(`
      <small>Successfully updated donor ${this.entityName()}</small>
      `, 'Updated Donor', {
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
      if (res.data.deleteDonor) {
        this.toastr.info(`
        <small>Successfully deleted donor ${this.entityName()}</small>
        `, 'Donor Deleted', {
            enableHtml: true
          });
        this.router.navigate(['/dashboard/donors']);
      }
    }, err => {
      toastError(this.toastr, err, 'Error Deleting Donor');
    });
  }
}
