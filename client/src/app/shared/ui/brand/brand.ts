import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** sm: a compact row. md: the shell's top bar and the auth pages. lg: home page header and footer. */
export type BrandSize = 'sm' | 'md' | 'lg';

/**
 * The app's brand mark: the logo (two stacked invoices with a check, an inline SVG) and the
 * "Invoice Organizer" name. Below 340px only the logo shows; the name stays for screen readers.
 *
 * The logo is decorative (`aria-hidden`); the name is plain text, so the mark reads as
 * "Invoice Organizer". It is neither a link nor a heading; the placement decides that.
 *
 * The host is the flex row, so a placement can change its gap or direction with a class on
 * `<app-brand>`. A placement that must hide the name responsively sets
 * `--app-brand-name-display: none` from its own stylesheet.
 */
@Component({
  selector: 'app-brand',
  templateUrl: './brand.html',
  styleUrl: './brand.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-size]': 'size()' },
})
export class Brand {
  readonly size = input<BrandSize>('md');
}
