import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Apollo } from 'apollo-angular';
import { errorToastText } from '@app/shared/utils/error-toast';
import { AuditStrategy, Revision } from './audit-strategy';

export interface AuditRow {
  id: number;
  when: number;
  who: string;
  /** One line per field that differs from the revision before, e.g. "Email: a@x → b@x". */
  changes: string[];
}

/**
 * Turns the server's revisions (oldest first) into table rows (newest first), each saying what
 * changed since the revision before it. Same rules as the organisation History tab (#331).
 */
export function toAuditRows<S>(strategy: AuditStrategy<S>, revisions: Revision<S>[]): AuditRow[] {
  return revisions.map((rev, i) => {
    const prev = i > 0 ? revisions[i - 1].entity : null;
    const now = rev.entity;
    let changes: string[];
    if (rev.type === 'DEL') {
      changes = [`${strategy.noun} deleted`];
    } else if (rev.type === 'ADD' || !prev) {
      changes = [rev.type === 'ADD' ? `${strategy.noun} created` : 'Earliest recorded revision'];
    } else {
      changes = strategy.fields
        .filter(f => (prev[f.key] ?? null) !== (now[f.key] ?? null))
        .map(f => f.personal
          ? `${f.label} changed`
          : `${f.label}: ${f.show(prev[f.key], prev)} → ${f.show(now[f.key], now)}`);
      if (!changes.length) {
        changes = ['Saved with no change to these fields'];
      }
    }
    return {
      id: rev.revision.id,
      when: rev.revision.timestamp,
      who: rev.revision.customUser?.split('|')[1] || 'System',
      changes,
    };
  }).reverse();
}

/**
 * A History tab's content for any audited entity (#234). What differs between entities comes from
 * the strategy; the page holding the tab decides whether to show it (canViewAudit).
 */
@Component({
  selector: 'entity-audit',
  templateUrl: './entity-audit.component.html',
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EntityAuditComponent implements OnChanges {
  @Input({ required: true }) strategy: AuditStrategy<any>;
  @Input() entityId: number;
  /** Changes whenever the entity is saved (its updatedAt), so the history reloads. */
  @Input() version: string;

  rows: AuditRow[] | null = null;
  error = '';

  constructor(private apollo: Apollo, private cdr: ChangeDetectorRef) {}

  ngOnChanges() {
    if (!this.entityId) {
      return;
    }
    this.apollo.query({
      query: this.strategy.query,
      variables: { id: this.entityId },
      fetchPolicy: 'network-only',
    }).subscribe({
      next: res => {
        this.rows = toAuditRows(this.strategy, this.strategy.revisions(res.data) ?? []);
        this.error = '';
        this.cdr.markForCheck();
      },
      error: err => {
        // Friendly or deliberate text plus the request's ref (#381), never the raw server text.
        this.error = errorToastText(err);
        this.cdr.markForCheck();
      },
    });
  }
}
