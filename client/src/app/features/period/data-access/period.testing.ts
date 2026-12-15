import type { PeriodDto, WaitingItem } from './period.models';

/** Builders for the period feature's tests. */
export function period(overrides: Partial<PeriodDto> = {}): PeriodDto {
  return {
    start: '2026-12-01',
    end: '2026-12-31',
    state: 'open',
    invoiceCount: 4,
    pendingCount: 0,
    exportedAt: null,
    sentAt: null,
    previousSentAt: null,
    changed: false,
    vatDifference: 0,
    changes: [],
    ...overrides,
  };
}

export function waitingItem(overrides: Partial<WaitingItem> = {}): WaitingItem {
  return {
    id: 1,
    status: 'to-review',
    supplierName: 'ספק לדוגמה בע״מ',
    estimatedTotal: 837.8,
    date: '2026-12-05',
    dateIsUploadDate: false,
    uploadedAt: '2026-12-08T10:00:00Z',
    fileType: 'png',
    checkCount: 0,
    checks: [],
    failureCode: null,
    ...overrides,
  };
}
