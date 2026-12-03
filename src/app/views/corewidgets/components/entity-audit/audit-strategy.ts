import type { DocumentNode } from 'graphql';

/** One revision as the server sends it (Hibernate Envers): what happened, when, by whom, and the entity as it was. */
export interface Revision<S> {
  type: 'ADD' | 'MOD' | 'DEL';
  /** customUser is "email|name"; null or empty means a change made by the system. */
  revision: { id: number; timestamp: number; customUser: string | null };
  entity: S;
}

/**
 * One field to compare between revisions, and how to show its value. Revisions are compared on
 * `key` only; `show` also gets the whole snapshot, for a value read better with another field
 * (an organisation id shown with its name).
 */
export interface AuditField<S> {
  key: keyof S;
  label: string;
  show: (value: any, snapshot: S) => string;
  /**
   * Personal data (GDPR): the row says only "Email changed", never the old or new value. Pending a
   * data-protection decision; drop the flag if showing the values is fine.
   */
  personal?: boolean;
}

/**
 * What varies between the History tabs of different entities (#234). The entity-audit component
 * does the rest: loading, comparing each revision with the one before, who and when, and the
 * loading / error / empty states.
 *
 * Organisations still use their own component (referring-organisation-audit, #331). Moving them
 * onto this strategy needs three OPTIONAL hooks, left out until then because nothing uses them yet:
 *   - extraColumns?: { header: string; value: (snap: S) => string }[]   (Tier, Membership start/end)
 *   - highlight?: (changed: AuditField<S>[]) => boolean                  (yellow row on a membership change)
 *   - comparable?: (field: AuditField<S>, prev: S) => boolean            (skip membership fields on
 *     revisions from before membership existed, 28 Oct 2026)
 */
export interface AuditStrategy<S> {
  /** Card heading, e.g. "Referee history". */
  title: string;
  /** The grey line under the heading. */
  intro: string;
  /** "Referee" → "Referee created" / "Referee deleted". */
  noun: string;
  /** "referee-history" → data-testid="referee-history-row", "-changes", "-error". */
  testIdPrefix: string;
  /** Any one of these shows the tab. This only HIDES it: the server must check the same names. */
  permissions: string[];
  /** Takes one variable, $id: Long!, the entity's id. */
  query: DocumentNode;
  /** Picks the revisions (oldest first) out of the query's data. */
  revisions: (data: any) => Revision<S>[] | null | undefined;
  fields: AuditField<S>[];
}

/** Whether the user may see this strategy's History tab. Used by the page that holds the tab. */
export function canViewAudit(strategy: Pick<AuditStrategy<unknown>, 'permissions'>, authorities: Record<string, boolean> | undefined): boolean {
  return strategy.permissions.some(p => !!authorities?.[p]);
}
