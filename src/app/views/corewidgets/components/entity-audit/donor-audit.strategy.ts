import gql from 'graphql-tag';
import { AuditStrategy } from './audit-strategy';

/**
 * A donor as it was at one revision. Query and field names are PROVISIONAL until
 * techaid-server#266 (donors part) lands; change them here and in donor-history.spec.ts.
 * `referral` is audited too but left out: the donor form neither shows nor edits it.
 */
export interface DonorSnapshot {
  name: string | null;
  email: string | null;
  phoneNumber: string | null;
  postCode: string | null;
  isLeadContact: boolean | null;
  archived: boolean | null;
  donorParentId: number | null;
  /**
   * Asked of techaid-server#266: a donor can be moved to another parent donor, so the change has
   * to read well. The parent's CURRENT name; the id says which one it was. Parent donors are
   * organisations (out of GDPR scope by decision), so the name is not personal data.
   */
  donorParentName: string | null;
}

const QUERY_DONOR_AUDITS = gql`
  query getDonorAuditTrail($id: Long!) {
    donorAudits(where: $id) {
      type
      revision {
        id
        timestamp
        customUser
      }
      entity {
        name
        email
        phoneNumber
        postCode
        isLeadContact
        archived
        donorParentId
        donorParentName
      }
    }
  }
`;

const text = (v: unknown) => (v as string) || 'blank';
const yesNo = (v: unknown) => (v ? 'yes' : 'no');

/** "Lupita Ltd (#990)", or "#990" while the server sends no name. */
const parent = (id: number | null, s: DonorSnapshot) =>
  !id ? 'none' : s?.donorParentName ? `${s.donorParentName} (#${id})` : `#${id}`;

/**
 * History tab on the donor page (#234). A donor can be a private person, so the personal fields
 * are flagged `personal` (only "changed" is shown) until a data-protection decision says otherwise.
 */
export const DONOR_AUDIT: AuditStrategy<DonorSnapshot> = {
  title: 'Donor history',
  intro: 'Every saved change to this donor, newest first. Personal details show only that they changed.',
  noun: 'Donor',
  testIdPrefix: 'donor-history',
  permissions: ['app:admin', 'admin:donors'],
  query: QUERY_DONOR_AUDITS,
  revisions: data => data?.donorAudits,
  fields: [
    { key: 'name', label: 'Name', show: text, personal: true },
    { key: 'email', label: 'Email', show: text, personal: true },
    { key: 'phoneNumber', label: 'Phone', show: text, personal: true },
    // Labelled "Address" on the donor form.
    { key: 'postCode', label: 'Address', show: text, personal: true },
    { key: 'isLeadContact', label: 'Lead contact', show: yesNo },
    { key: 'donorParentId', label: 'Parent donor', show: parent },
    { key: 'archived', label: 'Archived', show: yesNo },
  ],
};
