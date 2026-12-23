import { adminLicenseRenewalsControllerDocumentFile } from '../api/generated/sdk.gen';
import type { LicenseRenewalDocumentType } from '../api/generated/types.gen';
import { DOCUMENT_LABELS } from '../lib/licenseRenewals';
import { PrivateDocumentViewer } from './PrivateDocumentViewer';

interface Props {
  requestId: string;
  document: { id: string; type: LicenseRenewalDocumentType };
}

/** A renewal document (health data, #267). */
export function RenewalDocumentViewer({ requestId, document }: Props) {
  return (
    <PrivateDocumentViewer
      label={DOCUMENT_LABELS[document.type]}
      load={(signal) =>
        adminLicenseRenewalsControllerDocumentFile({
          path: { id: requestId, docId: document.id },
          parseAs: 'blob',
          cache: 'no-store',
          signal,
        })
      }
    />
  );
}
