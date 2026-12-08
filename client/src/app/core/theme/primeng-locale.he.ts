import { Translation } from 'primeng/api';

/**
 * Hebrew strings for the PrimeNG components the app keeps (DatePicker,
 * Select). PrimeNG merges this shallowly over its English defaults, so
 * keys left out stay English.
 *
 * Deliberately left out:
 * - `dateFormat`: changing it changes the text shown in date inputs.
 * - `aria`: a nested object that would replace PrimeNG's whole default
 *   `aria` set, not merge into it.
 */
export const primeNgLocaleHe: Translation = {
  firstDayOfWeek: 0,
  dayNames: ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'],
  dayNamesShort: ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'],
  dayNamesMin: ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'],
  monthNames: [
    'ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני',
    'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר',
  ],
  monthNamesShort: [
    'ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני',
    'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳',
  ],
  today: 'היום',
  clear: 'נקה',
  weekHeader: 'שבוע',
  chooseDate: 'בחר תאריך',
  chooseMonth: 'בחר חודש',
  chooseYear: 'בחר שנה',
  prevMonth: 'החודש הקודם',
  nextMonth: 'החודש הבא',
  prevYear: 'השנה הקודמת',
  nextYear: 'השנה הבאה',
  prevDecade: 'העשור הקודם',
  nextDecade: 'העשור הבא',
  emptyMessage: 'אין אפשרויות זמינות',
  emptyFilterMessage: 'לא נמצאו תוצאות',
};
