import gql from 'graphql-tag';
import { AuditStrategy } from './audit-strategy';

/**
 * A referee as it was at one revision. Query and field names are PROVISIONAL until
 * techaid-server#266 (referees part) lands; change them here and in referee-history.spec.ts.
 */
export interface RefereeSnapshot {
  fullName: string | null;
  email: string | null;
  phoneNumber: string | null;
  address: string | null;
  archived: boolean | null;
  referringOrganisationId: number | null;
  /**
   * Asked of techaid-server#266: a referee can be moved to another organisation, so the change has
   * to read well. This is the organisation's CURRENT name; the id says which one it was.
   */
  referringOrganisationName: string | null;
}

const QUERY_REFEREE_AUDITS = gql`
  query getRefereeAuditTrail($id: Long!) {
    referringOrganisationContactAudits(where: $id) {
      type
      revision {
        id
        timestamp
        customUser
      }
      entity {
        fullName
        email
        phoneNumber
        address
        archived
        referringOrganisationId
        referringOrganisationName
      }
    }
  }
`;

const text = (v: unknown) => (v as string) || 'blank';

/** "Old Org (#913)", or "#913" while the server sends no name. */
const organisation = (id: number | null, s: RefereeSnapshot) =>
  !id ? 'none' : s?.referringOrganisationName ? `${s.referringOrganisationName} (#${id})` : `#${id}`;

/** History tab on the referee page (#234). */
export const REFEREE_AUDIT: AuditStrategy<RefereeSnapshot> = {
  title: 'Referee history',
  intro: 'Every saved change to this referee, newest first.',
  noun: 'Referee',
  testIdPrefix: 'referee-history',
  permissions: ['app:admin', 'admin:referees'],
  query: QUERY_REFEREE_AUDITS,
  revisions: data => data?.referringOrganisationContactAudits,
  fields: [
    { key: 'fullName', label: 'Name', show: text },
    { key: 'email', label: 'Email', show: text },
    { key: 'phoneNumber', label: 'Phone', show: text },
    { key: 'address', label: 'Address', show: text },
    { key: 'referringOrganisationId', label: 'Organisation', show: organisation },
    { key: 'archived', label: 'Archived', show: v => (v ? 'yes' : 'no') },
  ],
};
