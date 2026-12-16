import { DestroyRef, Injector } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, map, merge, of, skip, switchMap, take } from 'rxjs';
import { InvoiceApi } from './invoice-api';
import { InvoiceEditor } from './invoice-editor';

/** How long the supplier and number must stay unchanged before the server is asked again. */
export const DUPLICATE_DEBOUNCE_MS = 400;

/**
 * The duplicate check (D-30, A1): asks the server whether the supplier and number on screen are
 * those of another saved invoice, as the invoice opens and then as the user edits them (debounced),
 * and gives the answer to the editor, which shows it as a warning while they still match. Only
 * the server can tell: the client never sees the other invoices. A failed call shows nothing: the
 * warning never blocks a save. Runs until the page is destroyed.
 *
 * @param excludeId The invoice on screen, when it is saved: it never repeats itself.
 */
export function watchDuplicate(
  editor: InvoiceEditor,
  api: InvoiceApi,
  excludeId: number | null,
  injector: Injector,
): void {
  const queries = toObservable(editor.duplicateQuery, { injector });
  merge(queries.pipe(take(1)), queries.pipe(skip(1), debounceTime(DUPLICATE_DEBOUNCE_MS)))
    .pipe(
      switchMap((query) =>
        query
          ? api.duplicate(query, excludeId).pipe(
              map(({ invoiceId }) => (invoiceId == null ? null : { query, invoiceId })),
              catchError(() => of(null)),
            )
          : of(null),
      ),
      takeUntilDestroyed(injector.get(DestroyRef)),
    )
    .subscribe((found) => editor.duplicate.set(found));
}
