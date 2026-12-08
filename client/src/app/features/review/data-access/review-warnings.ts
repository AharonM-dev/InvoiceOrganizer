/** Server extraction warnings grouped by the review-screen field they are shown next to. */
export interface ReviewWarnings {
  date: string[];
  supplier: string[];
  items: string[];
  totals: string[];
  other: string[];
}

/**
 * Groups the Hebrew warnings produced by the server's ExtractedDataValidator.
 *
 * Two kinds are dropped on purpose, because the review screen re-checks them live as the user
 * edits the lines: "שורה N: …" (unit price × quantity vs. the printed line amount) and
 * "סכום השורות …" (sum of lines vs. the printed subtotal / total). Showing the static text
 * would keep warning about a mismatch the user has already fixed.
 */
export function classifyWarnings(warnings: string[]): ReviewWarnings {
  const result: ReviewWarnings = { date: [], supplier: [], items: [], totals: [], other: [] };

  for (const warning of warnings) {
    if (/^שורה \d+:/.test(warning) || warning.startsWith('סכום השורות')) continue;

    if (warning.includes('ח.פ') || warning.includes('ע.מ')) result.supplier.push(warning);
    else if (warning.includes('תאריך')) result.date.push(warning);
    else if (warning.includes('פריטים')) result.items.push(warning);
    else if (warning.includes('מע״מ') || warning.includes('סך החשבונית')) result.totals.push(warning);
    else result.other.push(warning);
  }

  return result;
}
