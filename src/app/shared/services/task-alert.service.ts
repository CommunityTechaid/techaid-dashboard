import { Injectable } from '@angular/core';
import { Apollo } from 'apollo-angular';
import gql from 'graphql-tag';
import { Observable, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

export type TaskAlertKey = 'PREP_DUE' | 'PREPPED_FEWER_DEVICES' | 'INCOMPLETE_COLLECTION_DELIVERY' | 'READY_NOT_BOOKED';

export interface TaskAlert {
  key: TaskAlertKey | string;
  count: number;
  windowStart?: string | null;
  windowEnd?: string | null;
  cutoff?: string | null;
  thresholdDays?: number | null;
  unassignedCount?: number | null;
}

const TASK_ALERTS_QUERY = gql`
  query taskAlerts {
    taskAlerts {
      key
      count
      windowStart
      windowEnd
      cutoff
      thresholdDays
      unassignedCount
    }
  }
`;

/**
 * The single place the `taskAlerts` query is made (server epic techaid-server#331). The landing page
 * and the Distributions & Deliveries banner each call `load()` once on init; there is no polling.
 *
 * The widget is advisory: any failure (old server, no permission, network) yields an empty list and
 * no toast, so the host page simply renders nothing. The server decides which rules a user may see.
 */
@Injectable({ providedIn: 'root' })
export class TaskAlertService {
  constructor(private apollo: Apollo) {}

  load(): Observable<TaskAlert[]> {
    return this.apollo.query<{ taskAlerts: TaskAlert[] }>({ query: TASK_ALERTS_QUERY, fetchPolicy: 'network-only' }).pipe(
      // Copy out of the frozen Apollo result. Zero counts are kept: the landing-page cards always show
      // (ops manager, 3 Dec 2026); the D&D banner drops a zero itself.
      map(r => (r.data?.taskAlerts ?? []).map(a => ({ ...a }))),
      catchError(() => of([] as TaskAlert[])),
    );
  }
}

/** 'Fri 11 Dec' in Europe/London, whatever the browser's own zone. */
export function formatAlertDate(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return '';
  return d
    .toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' })
    .replace(/,/g, '');
}

/** '17:00' in Europe/London. */
export function formatAlertTime(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/London' });
}

export function requestsLabel(n: number): string {
  return n === 1 ? '1 request' : `${n} requests`;
}

/**
 * Query params for the D&D page: the prep window, arranged, and not yet prepped (or prepped, for
 * PREPPED_FEWER_DEVICES). `sales=all` because
 * the server counts commercial and non-commercial requests alike, while the D&D page otherwise
 * defaults to non-commercial only, so the list would come up short of the card's count.
 */
export function prepDueQueryParams(a: TaskAlert, prepped: 'yes' | 'no' = 'no'): Record<string, string> {
  const q: Record<string, string> = { prepped, status: 'PROCESSING_COLLECTION_DELIVERY_ARRANGED', sales: 'all' };
  if (a.windowStart) q['from'] = a.windowStart;
  if (a.windowEnd) q['to'] = a.windowEnd;
  return q;
}

/** Link target (route + query params) for an alert, or null for a key this client does not know. */
export function alertLink(a: TaskAlert): { path: string; queryParams: Record<string, string> } | null {
  switch (a.key) {
    case 'PREP_DUE':
      return { path: '/dashboard/distributions-and-deliveries', queryParams: prepDueQueryParams(a) };
    case 'PREPPED_FEWER_DEVICES':
      // D&D cannot filter on "fewer devices", so this lists every prepped request in the window; the
      // allocated/requested badges on each row show which ones are short.
      return { path: '/dashboard/distributions-and-deliveries', queryParams: prepDueQueryParams(a, 'yes') };
    case 'INCOMPLETE_COLLECTION_DELIVERY':
      return {
        path: '/dashboard/device-requests',
        queryParams: { status: 'PROCESSING_COLLECTION_DELIVERY_ARRANGED', ...(a.cutoff ? { collectionBefore: a.cutoff } : {}) },
      };
    case 'READY_NOT_BOOKED':
      return {
        path: '/dashboard/device-requests',
        queryParams: { status: 'PROCESSING_EQUALITIES_DATA_COMPLETE', ...(a.cutoff ? { statusBefore: a.cutoff } : {}) },
      };
    default:
      return null;
  }
}
