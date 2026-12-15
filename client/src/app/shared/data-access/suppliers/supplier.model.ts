import { COPY } from '../../../core/copy/he';

/** Server enum, serialized by name: עוסק מורשה / עוסק פטור / חברה. */
export type DealerType = 'Licensed' | 'Exempt' | 'Company';

export const DEALER_TYPE_LABELS = COPY.dealerTypes satisfies Record<DealerType, string>;

export interface Supplier {
  id: number;
  name: string;
  /** ח.פ / ע.מ: 9 digits with leading zeros, or null when unknown. A string, never a number. */
  taxId: string | null;
  dealerType?: DealerType | null;
  defaultCategoryId?: number | null;
  contactEmail?: string;
  phoneNumber?: string;
  address?: string;
}

export interface CreateSupplierDto {
  name: string;
  /** Up to 9 digits; the server pads it to 9. Optional. */
  taxId?: string | null;
  dealerType?: DealerType | null;
  defaultCategoryId?: number | null;
  contactEmail?: string;
  phoneNumber?: string;
  address?: string;
}
