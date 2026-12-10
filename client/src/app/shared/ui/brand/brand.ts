import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** sm: sidebar row. md: auth pages. lg: home page header and footer. */
export type BrandSize = 'sm' | 'md' | 'lg';

/**
 * The app's brand mark: the "IO" logo and the "Invoice Organizer" name.
 *
 * The logo is decorative (`aria-hidden`); the name is plain text, so the mark reads as
 * "Invoice Organizer". It is neither a link nor a heading; the placement decides that.
 *
 * The host is the flex row, so a placement can change its gap or direction with a class on
 * `<app-brand>`. A placement that must hide the name responsively (the sidebar's desktop rail)
 * sets `--app-brand-name-display: none` from its own stylesheet.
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
