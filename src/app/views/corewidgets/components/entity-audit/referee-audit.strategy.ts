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
  intro: 'Every saved change to this referee, newest first. Personal details show only that they changed.',
  noun: 'Referee',
  testIdPrefix: 'referee-history',
  permissions: ['app:admin', 'admin:referees'],
  query: QUERY_REFEREE_AUDITS,
  revisions: data => data?.referringOrganisationContactAudits,
  fields: [
    // A referee is a person: their personal details say only THAT they changed (agreed with Tony,
    // 4 Dec, as a temporary protection until the team settles how GDPR fields are marked).
    { key: 'fullName', label: 'Name', show: text, personal: true },
    { key: 'email', label: 'Email', show: text, personal: true },
    { key: 'phoneNumber', label: 'Phone', show: text, personal: true },
    { key: 'address', label: 'Address', show: text, personal: true },
    { key: 'referringOrganisationId', label: 'Organisation', show: organisation },
    { key: 'archived', label: 'Archived', show: v => (v ? 'yes' : 'no') },
  ],
};
