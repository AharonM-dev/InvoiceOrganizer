import { CanDeactivateFn } from '@angular/router';
import type { InvoicePage } from './invoice-page';

/**
 * Leaving the invoice screen with edits not saved asks "לצאת בלי לשמור?" first (B2). The page owns
 * the question and the answer; after a save, an approval or a delete it lets the navigation through.
 */
export const unsavedChangesGuard: CanDeactivateFn<InvoicePage> = (page) =>
  // No page when the route never rendered (a navigation that replaced it before it loaded).
  page?.canLeave() ?? true;
