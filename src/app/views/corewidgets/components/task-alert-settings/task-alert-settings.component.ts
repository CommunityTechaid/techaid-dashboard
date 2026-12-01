import { Component, OnInit, ChangeDetectionStrategy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Apollo } from 'apollo-angular';
import gql from 'graphql-tag';
import { ToastrService } from 'ngx-toastr';

// Embedded as the "Task alerts" tab of the Admin Panel (techaid-server#331, dashboard #278): the
// weekly task-alerts email. Same load/save shape as membership-settings.component.ts.

const CONFIG_QUERY = gql`
  query findTaskAlertSettings {
    adminConfig { id taskAlertDigestEnabled taskAlertDigestRecipients updatedAt }
  }
`;

// Every input field is optional server-side (null/absent = unchanged): send ONLY the digest fields.
const UPDATE_CONFIG = gql`
  mutation updateTaskAlertSettings($data: UpdateAdminConfigInput) {
    updateAdminConfig(data: $data) { id taskAlertDigestEnabled taskAlertDigestRecipients updatedAt }
  }
`;

interface Config {
  taskAlertDigestEnabled: boolean;
  taskAlertDigestRecipients: string;
}

@Component({
  selector: 'app-task-alert-settings',
  templateUrl: './task-alert-settings.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
})
export class TaskAlertSettingsComponent implements OnInit {
  readonly loading = signal(true);
  readonly unavailable = signal(false);
  readonly saving = signal(false);
  readonly enabled = signal(false);
  readonly recipients = signal('');
  private saved: Config = { taskAlertDigestEnabled: false, taskAlertDigestRecipients: '' };

  constructor(
    private apollo: Apollo,
    private toastr: ToastrService,
  ) {}

  ngOnInit(): void {
    this.apollo.query<{ adminConfig: Config }>({ query: CONFIG_QUERY, fetchPolicy: 'network-only' }).subscribe({
      next: ({ data, error }) => {
        if (error || !data?.adminConfig || typeof data.adminConfig.taskAlertDigestEnabled !== 'boolean') {
          this.unavailable.set(true);
        } else {
          this.apply(data.adminConfig);
        }
        this.loading.set(false);
      },
      error: () => {
        this.unavailable.set(true);
        this.loading.set(false);
      },
    });
  }

  get dirty(): boolean {
    return (
      this.enabled() !== this.saved.taskAlertDigestEnabled ||
      this.recipients().trim() !== this.saved.taskAlertDigestRecipients
    );
  }

  save(): void {
    this.saving.set(true);
    const data = {
      taskAlertDigestEnabled: this.enabled(),
      taskAlertDigestRecipients: this.recipients().trim(),
    };
    this.apollo.mutate<{ updateAdminConfig: Config }>({ mutation: UPDATE_CONFIG, variables: { data } }).subscribe({
      next: ({ data: res, error }) => {
        this.saving.set(false);
        if (error || !res?.updateAdminConfig) {
          this.toastr.error('Could not save task-alert settings');
          return;
        }
        this.apply(res.updateAdminConfig);
        this.toastr.success('Task-alert settings saved');
      },
      error: () => {
        this.saving.set(false);
        this.toastr.error('Could not save task-alert settings');
      },
    });
  }

  // Apollo responses are frozen: copy values into plain fields.
  private apply(c: Config): void {
    this.saved = {
      taskAlertDigestEnabled: !!c.taskAlertDigestEnabled,
      taskAlertDigestRecipients: c.taskAlertDigestRecipients ?? '',
    };
    this.enabled.set(this.saved.taskAlertDigestEnabled);
    this.recipients.set(this.saved.taskAlertDigestRecipients);
  }
}
