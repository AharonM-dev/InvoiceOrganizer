/** Uploaded document lifecycle (server: Constants/OcrStatuses). */
export type DocumentStatus = 'Pending' | 'PendingValidation' | 'Saved' | 'Failed' | 'Rejected';

/** A row of GET /api/documents (server: DTOs/Documents/DocumentListItemDto). */
export interface DocumentListItem {
  id: number;
  /** ISO date-time, UTC. */
  uploadedAt: string;
  status: DocumentStatus;
  /** 'pdf' | 'png' | 'jpg' | 'tiff', or '' when unknown. */
  fileType: string;
  /** Hebrew, user-facing; only for failed documents. */
  errorMessage?: string | null;
}

/** Which file to load: an uploaded document, or the file a saved invoice was created from. */
export type DocumentSource = { documentId: number } | { invoiceId: number };
