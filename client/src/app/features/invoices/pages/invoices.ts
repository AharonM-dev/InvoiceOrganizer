import { Component, computed, signal } from '@angular/core';
import { Invoice } from '../../../shared/data-access/invoices/invoice.model';
import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { ConfirmDialog } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { WfDialog } from '../../../shared/ui/dialog/wf-dialog';
import { InvoiceService } from '../data-access/invoice.service';
import { TopBarComponent } from '../../../layout/top-bar/top-bar';
import { DocumentViewer } from '../../../shared/components/document-viewer/document-viewer';
import { Alert } from '../../../shared/ui/alert/alert';

@Component({
  selector: 'app-invoices-list',
  standalone: true,
  imports: [
    DecimalPipe,
    RouterLink,
    TopBarComponent,
    ConfirmDialog,
    WfDialog,
    DocumentViewer,
    Alert,
  ],
  templateUrl: './invoices.html',
  styleUrl: './invoices.css',
})
export class Invoices {
  search = signal('');

  // Page-level error shown above the table (load or delete failures).
  errorMessage = signal<string | null>(null);

  // Invoice awaiting delete confirmation; the dialog is open while it is set.
  pendingDelete = signal<Invoice | null>(null);
  isDeleting = signal(false);

  // Invoice whose original file is open in the side sheet.
  viewingInvoice = signal<Invoice | null>(null);

  private allInvoices = signal<Invoice[]>([]);

  /* Filtered invoices — searches across the fields the list endpoint
     actually returns (invoiceNumber + vendor/supplierName). Category and
     status are not part of the list contract, so they're not searchable. */
  filteredInvoices = computed(() => {
    const term = this.search().toLowerCase();
    if (!term) return this.allInvoices();
    return this.allInvoices().filter((inv) => {
      return (
        (inv.vendor ?? '').toLowerCase().includes(term) ||
        (inv.invoiceNumber ?? '').toLowerCase().includes(term)
      );
    });
  });

  /* Total count for the footer line. */
  totalCount = computed(() => this.allInvoices().length);

  constructor(private invoiceService: InvoiceService) {
    this.loadInvoices();
  }

  loadInvoices() {
    this.invoiceService.getAll().subscribe({
      next: (data) => this.allInvoices.set(data),
      error: (err: HttpErrorResponse) =>
        this.errorMessage.set(this.httpErrorMessage(err, 'טעינת החשבוניות נכשלה.')),
    });
  }

  onSearchChange(value: string) {
    this.search.set(value);
  }

  requestDelete(invoice: Invoice) {
    this.pendingDelete.set(invoice);
  }

  cancelDelete() {
    if (this.isDeleting()) return;
    this.pendingDelete.set(null);
  }

  confirmDelete() {
    const invoice = this.pendingDelete();
    if (!invoice || this.isDeleting()) return;

    this.isDeleting.set(true);
    this.errorMessage.set(null);
    this.invoiceService.delete(invoice.id).subscribe({
      next: () => {
        this.isDeleting.set(false);
        this.pendingDelete.set(null);
        this.allInvoices.update((list) => list.filter((inv) => inv.id !== invoice.id));
      },
      error: (err: HttpErrorResponse) => {
        this.isDeleting.set(false);
        this.pendingDelete.set(null);
        const message =
          err.status === 404
            ? 'מחיקת החשבונית נכשלה. החשבונית לא נמצאה, ייתכן שכבר נמחקה.'
            : this.httpErrorMessage(err, 'מחיקת החשבונית נכשלה.');
        this.errorMessage.set(message);
        // The list may be stale (e.g. already deleted elsewhere), so refresh it.
        if (err.status === 404) this.loadInvoices();
      },
    });
  }

  openFile(invoice: Invoice) {
    this.viewingInvoice.set(invoice);
  }

  closeFile() {
    this.viewingInvoice.set(null);
  }

  dismissError() {
    this.errorMessage.set(null);
  }

  private httpErrorMessage(err: HttpErrorResponse, action: string): string {
    if (err.status === 0) return `${action} לא ניתן להתחבר לשרת.`;
    if (err.status === 401 || err.status === 403) return `${action} אין הרשאה לפעולה זו.`;
    return `${action} נסה שנית.`;
  }
}
