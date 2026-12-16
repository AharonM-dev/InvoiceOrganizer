/**
 * User-facing wording of the client, in one place (Q-10). Templates and components read their text
 * from here instead of writing Hebrew inline; a lint check in eslint.config.js warns about Hebrew
 * left in templates.
 *
 * Grouped by area. The text is today's, unchanged: the approved wording of REDESIGN_SPEC.md §7
 * arrives with the screens that show it. Where two places word the same thing differently today
 * (e.g. `auth.errors.invalidInput` and `auth.register.formInvalid`), both are kept, so nothing on screen changes;
 * each carries a "Same thing, worded differently" comment naming the other. They are an open
 * wording item in the plan: one text per pair is chosen when the new screens use it.
 *
 * `as const`, so each value is its literal type: an input that takes a default from here and also
 * accepts other text needs an explicit type, e.g. `input<string>(COPY.common.cancel)`.
 */
export const COPY = {
  /** Actions and words used by several areas. */
  common: {
    cancel: 'ביטול',
    /** Accessible name of every close button: dialogs, sheets, alerts and toasts (D-25). */
    dismiss: 'סגור',
    retry: 'נסה שוב',
    downloadFile: 'הורדת הקובץ',
    email: 'אימייל',
    password: 'סיסמה',
  },

  /** The signed-in shell: top bar, tabs, avatar menu and the way back from an invoice (spec §3). */
  shell: {
    /** Accessible name of the two tabs' navigation landmark. */
    mainNav: 'ניווט ראשי',
    home: 'בית',
    invoices: 'חשבוניות',
    /** Beside בית: what waits, as text and not a bare number (Q-05). Hidden at 0. */
    waiting: (count: number) => (count === 1 ? '1 מחכה' : `${count} מחכות`),
    /** Accessible name of the avatar button. */
    accountMenu: 'תפריט החשבון',
    settings: 'הגדרות',
    logout: 'יציאה',
    /** From an invoice under review (spec §3: "→ חזרה לבית"). */
    backToHome: 'חזרה לבית',
    /** From a saved invoice or manual entry (spec §3: "→ חזרה לחשבוניות"). */
    backToInvoices: 'חזרה לחשבוניות',
    /** Beside the brand in a demo account: quiet, not a banner (D-30, B7). */
    demo: 'הדגמה',
    /** Under the name in the avatar menu and sheet, instead of a demo's generated email (D-30, jj). */
    demoAccount: 'חשבון הדגמה',
  },

  /** The global capture action (spec §4.4, §7). */
  capture: {
    /** The button in the top bar (tablet and desktop). */
    upload: 'העלה חשבוניות',
    /** The phone's floating button, an icon with this name. */
    fab: 'הוסף חשבונית',
    /** The arrow beside the desktop button, which opens the other ways in. */
    more: 'עוד דרכים להוסיף חשבונית',
    /** Accessible name of the capture menu and sheet. */
    menu: 'הוספת חשבונית',
    photo: 'צלם חשבונית',
    pickFiles: 'בחר קבצים',
    manual: 'הזן ידנית, בלי קובץ',
    /** Toast after each upload; its action opens the invoice for review. */
    uploaded: 'הועלתה',
    open: 'פתח',
    /**
     * A file the client rejects before uploading (CAPTURE_EXTENSIONS, CAPTURE_MAX_MB). The toast is
     * plain text, so the name sits between LRI and PDI (a left-to-right isolate, as <bdi dir="ltr">):
     * ".txt" and "scan-1.pdf" keep their order in the Hebrew sentence (B5).
     */
    typeNotAllowed: (ext: string) =>
      `סוג הקובץ "\u2066${ext}\u2069" אינו נתמך. נא להעלות PDF, JPG, PNG או TIFF.`,
    tooLarge: (name: string, maxMb: number) =>
      `הקובץ "\u2066${name}\u2069" גדול מדי. גודל מקסימלי: ${maxMb}MB.`,
    /** Upload errors from the server, ending "נסה שוב" (D-25). */
    errors: {
      sessionExpired: 'פג תוקף ההתחברות. התחבר מחדש ונסה שוב.',
      tooLarge: 'הקובץ גדול מדי. הגודל המרבי הוא 10MB.',
      typeNotAllowed: 'סוג הקובץ אינו נתמך.',
      empty: 'הקובץ ריק.',
      invalid: 'הקובץ אינו תקין. בדוק אותו ונסה שוב.',
      failed: 'שגיאה בהעלאת הקובץ. אנא נסה שוב.',
      /** When extraction fails. */
      readFailed: 'לא ניתן היה לעבד את המסמך.',
    },
  },

  /** Status words, shown in a status pill with an icon (spec §5.4, §7). */
  status: {
    reading: 'בקריאה',
    toReview: 'לבדיקה',
    failed: 'לא הצלחנו לקרוא',
    allMatch: 'הכול תואם',
    toCheck: (count: number) => (count === 1 ? 'דבר אחד לבדוק' : `${count} דברים לבדוק`),
    /** Period states (spec §5.2). `no-invoices` has no tag. */
    open: 'פתוחה',
    ready: 'מוכנה לייצוא',
    awaitingSend: 'ממתינה לשליחה',
    sent: 'נשלחה לרו״ח',
    changed: 'השתנתה מאז הייצוא',
  },

  /** Home, area 1: what waits for the user, of every period (spec §4.1). */
  waiting: {
    title: 'מחכה לך',
    /** After the title while an older period is shown: the list is still of every period. */
    allPeriods: '(כל התקופות)',
    /** Opens the rows past the first five, in place. */
    showAll: (count: number) => `כל ה־${count}`,
    showLess: 'הצג פחות',
    /** Empty (spec §7, good moments). */
    upToDate: 'הכול מעודכן',
    upToDateLine: 'אין מה לעשות כרגע.',
    /** A row's name while the document has no supplier name, by its file type. */
    pdf: 'מסמך PDF',
    image: 'תמונה',
    document: 'מסמך',
    /** The short reason after "לא הצלחנו לקרוא", by the server's failure code. */
    failure: {
      'unsupported-file': 'סוג הקובץ לא נתמך',
      'service-unavailable': 'שירות הקריאה לא היה זמין',
      unreadable: 'המסמך לא קריא',
    },
    loadFailed: 'לא הצלחנו לטעון את מה שמחכה לך.',
  },

  /** Home = the period (spec §4.1, §5.2): the picker and areas 2–4. */
  period: {
    /** Accessible name of the page's heading area. */
    pageTitle: 'בית',
    months: [
      'ינואר',
      'פברואר',
      'מרץ',
      'אפריל',
      'מאי',
      'יוני',
      'יולי',
      'אוגוסט',
      'ספטמבר',
      'אוקטובר',
      'נובמבר',
      'דצמבר',
    ],
    /** For a two-month period, "נוב–דצמ 2026", and the chart's bar labels. */
    monthsShort: [
      'ינו',
      'פבר',
      'מרץ',
      'אפר',
      'מאי',
      'יונ',
      'יול',
      'אוג',
      'ספט',
      'אוק',
      'נוב',
      'דצמ',
    ],
    /** Accessible name of the period picker's list. */
    picker: 'בחירת תקופה',
    /** Each period in the picker: the state always comes with the count (spec §5.2). */
    invoices: (count: number) => (count === 1 ? 'חשבונית אחת' : `${count} חשבוניות`),
    noInvoices: 'אין חשבוניות',
    viewing: (label: string) => `מציג את ${label}`,
    backToCurrent: 'חזרה לתקופה הנוכחית',

    /** Area 2. */
    title: 'התקופה',
    totalLabel: 'כולל מע״מ',
    preVat: 'לפני מע״מ',
    vat: 'סכום המע״מ',
    /** "ועוד 4 שמחכות לבדיקה, כ־₪3,342, שעדיין לא בסכום"; no estimate when none has one. */
    pending: (count: number, estimate: string | null) => {
      const what = count === 1 ? 'ועוד אחת שמחכה לבדיקה' : `ועוד ${count} שמחכות לבדיקה`;
      return estimate === null
        ? `${what}, שעדיין לא בסכום`
        : `${what}, כ־${estimate}, שעדיין לא בסכום`;
    },
    empty: 'אין חשבוניות בתקופה',
    loadFailed: 'לא הצלחנו לטעון את נתוני התקופה.',

    /** The state line: tag, sentence, one action (spec §5.2, §9 item 16). */
    line: {
      waitingInPeriod: (count: number) =>
        count === 1 ? 'חשבונית אחת מהתקופה מחכה לבדיקה' : `${count} חשבוניות מהתקופה מחכות לבדיקה`,
      /** The end date and the days left (G4-05 b). */
      until: (date: string, daysLeft: number) => {
        if (daysLeft <= 0) return `עד ${date} · היום היום האחרון`;
        if (daysLeft === 1) return `עד ${date} · עוד יום אחד`;
        return `עד ${date} · עוד ${daysLeft} ימים`;
      },
      allApproved: (count: number) =>
        count === 1
          ? 'החשבונית היחידה שנקלטה לתקופה אושרה'
          : `כל ${count} החשבוניות שנקלטו לתקופה אושרו`,
      downloaded: (date: string) => `הקובץ הורד ב־${date}`,
      leftOut: (count: number) => `${count} לבדיקה לא נכללו`,
      sentOn: (date: string) => `סימנת שנשלחה ב־${date}`,
      previousSent: (date: string) => `שליחה קודמת: ${date}`,
      /** The parts of "1 נוספה ו־1 תוקנה מאז הייצוא ב־12/11". */
      added: (count: number) => (count === 1 ? '1 נוספה' : `${count} נוספו`),
      fixed: (count: number) => (count === 1 ? '1 תוקנה' : `${count} תוקנו`),
      deleted: (count: number) => (count === 1 ? '1 נמחקה' : `${count} נמחקו`),
      sinceExport: (parts: readonly string[], date: string) => {
        const list =
          parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ו־${parts.at(-1)}` : parts[0];
        return `${list} מאז הייצוא ב־${date}`;
      },
      reviewCount: (count: number) => `לבדיקה (${count})`,
      review: 'לבדיקה',
      exportAnyway: 'ייצוא בכל זאת',
      export: 'ייצוא לרו״ח',
      exportAgain: 'ייצוא שוב',
      exportUpdated: 'ייצוא מעודכן',
      markSent: 'סמן כנשלח',
      unmark: 'ביטול סימון',
      /** Opens the list of changed invoices (G4-05 a). */
      showChanges: 'מה השתנה',
      changeKind: { added: 'נוספה', fixed: 'תוקנה', deleted: 'נמחקה' },
      /** Accessible name of a changed invoice's link. */
      openInvoice: (kind: string, amount: string) => `חשבונית ש${kind}, ${amount}`,
      vatChange: (amount: string) => `מע״מ ${amount}`,
      vatDifference: (amount: string) => `הפרש המע״מ מאז הייצוא: ${amount}`,
    },

    /** The export (spec §5.1, §5.2 additions). */
    export: {
      title: 'ייצוא לרו״ח',
      fileName: (label: string) => `חשבוניות ${label}.xlsx`,
      /** The confirmation: the file name, the format and the row count. */
      summary: (fileName: string, rows: number) =>
        `הקובץ "${fileName}", בפורמט Excel, עם ${rows === 1 ? 'שורה אחת' : `${rows} שורות`}: חשבונית מאושרת בכל שורה.`,
      leftOut: (count: number) =>
        count === 1
          ? 'חשבונית אחת שמחכה לבדיקה לא תיכלל.'
          : `${count} חשבוניות שמחכות לבדיקה לא ייכללו.`,
      confirm: 'הורד את הקובץ',
      sheet: 'חשבוניות',
      columns: {
        supplier: 'ספק',
        taxId: 'ח.פ.',
        number: 'מספר',
        date: 'תאריך',
        documentType: 'סוג מסמך',
        preVat: 'לפני מע״מ',
        vat: 'סכום המע״מ',
        total: 'סה״כ',
        allocationNumber: 'מספר הקצאה',
      },
      failed: 'הייצוא נכשל. נסה שוב.',
      /** The export is recorded, but the file did not save. */
      fileFailed: 'הייצוא נרשם, אבל הקובץ לא נשמר. אפשר להוריד אותו שוב ב"ייצוא שוב".',
    },
    markSent: {
      title: 'סמן כנשלח',
      dateLabel: 'תאריך השליחה לרו״ח',
      future: 'תאריך השליחה לא יכול להיות בעתיד.',
      failed: 'הסימון נכשל. נסה שוב.',
    },
    unmark: {
      title: 'ביטול סימון',
      message: 'התקופה תחזור למצב "ממתינה לשליחה".',
      confirm: 'בטל את הסימון',
      failed: 'ביטול הסימון נכשל. נסה שוב.',
    },
    /** After a 409: the period was read again. */
    stateChanged: 'מצב התקופה השתנה בינתיים. מוצג המצב העדכני.',

    /** Area 3 (spec §4.1, §9 item 14). */
    comparison: {
      title: 'בהשוואה לתקופות קודמות',
      /** "‎+12% מהממוצע של 5 התקופות הקודמות, באותו מספר ימים". */
      sentence: (percent: number, periodsUsed: number, sameDays: boolean) => {
        const base =
          periodsUsed === 1 ? 'התקופה הקודמת' : `הממוצע של ${periodsUsed} התקופות הקודמות`;
        const days = sameDays ? ', באותו מספר ימים' : '';
        if (percent === 0) return `כמו ${base}${days}`;
        const sign = percent > 0 ? '+' : '−';
        return `‎${sign}${Math.abs(percent)}% מ${base}${days}`;
      },
      noEarlier: 'אין עדיין תקופות קודמות להשוואה.',
      noEarlierSpend: (periodsUsed: number) =>
        periodsUsed === 1
          ? 'בתקופה הקודמת לא היו הוצאות.'
          : `ב־${periodsUsed} התקופות הקודמות לא היו הוצאות.`,
      /** The chart image's name; the list after it holds every value. */
      chartLabel: 'תרשים עמודות של הסכום בכל תקופה, כולל מע״מ',
      values: 'הסכום בכל תקופה, כולל מע״מ',
      /** After the current bar's value while it covers part of the period. */
      soFar: 'עד היום',
      /** After an earlier bar's value while the current period is open (D-14). */
      firstDays: (days: number) => (days === 1 ? 'היום הראשון' : `${days} הימים הראשונים`),
      /**
       * Under the chart while the period is open: what the dark part of an earlier bar is, the
       * part the sentence compares (D-30, A2).
       */
      sameDaysLegend: (days: number) =>
        days === 1
          ? 'בכהה: היום הראשון של כל תקופה, שאותו משווים'
          : `בכהה: ${days} הימים הראשונים של כל תקופה, שאותם משווים`,
    },

    /** Area 4 (spec §4.1, §5.3). */
    money: {
      title: 'לאן הלך הכסף',
      categories: 'לפי קטגוריה',
      suppliers: 'לפי ספק',
      other: 'אחר',
      uncategorized: 'ללא קטגוריה',
      none: 'אין עדיין הוצאות מאושרות בתקופה.',
      allInvoices: (count: number) =>
        count === 1 ? 'החשבונית של התקופה ←' : `כל ${count} החשבוניות של התקופה ←`,
    },
  },

  /** The invoices list, the archive (spec §4.2, §5.1, B3 §4). */
  invoices: {
    title: 'חשבוניות',
    /** Accessible name of the search field. */
    search: 'חיפוש חשבוניות',
    searchPlaceholder: 'חיפוש לפי ספק, מספר או סכום',
    /** The phone's button, with the number of filters on. */
    filters: (count: number) => (count > 0 ? `מסננים (${count})` : 'מסננים'),
    /** Accessible name of the filter chips' group (tablet and desktop) and of the phone sheet. */
    filtersLabel: 'סינון החשבוניות',
    /** The phone sheet's button: the filters apply as they change, this closes it. */
    showResults: 'הצג תוצאות',
    period: 'תקופה',
    supplier: 'ספק',
    category: 'קטגוריה',
    range: 'טווח',
    rangeLabel: 'טווח תאריכים',
    allPeriods: 'כל התקופות',
    allSuppliers: 'כל הספקים',
    allCategories: 'כל הקטגוריות',
    noCategory: 'ללא קטגוריה',
    from: 'מתאריך',
    to: 'עד תאריך',
    /** An active range's chip, dates as dd/MM/yyyy. */
    rangeChip: (from: string | null, to: string | null) =>
      from && to ? `${from} – ${to}` : from ? `מ־${from}` : `עד ${to}`,
    /** Accessible name of an active filter's ✕. */
    removeFilter: (label: string) => `הסרת המסנן: ${label}`,
    clearFilters: 'ניקוי מסננים',
    /** The summary card (spec §5.1): approved invoices only, including VAT. */
    count: (count: number) => (count === 1 ? 'חשבונית אחת' : `${count} חשבוניות`),
    totalLabel: 'סה״כ כולל מע״מ',
    preVat: 'לפני מע״מ',
    vat: 'סכום המע״מ',
    notCounted: (count: number) =>
      count === 1
        ? 'ועוד אחת שמחכה לבדיקה ועדיין לא בסכום'
        : `ועוד ${count} שמחכות לבדיקה ועדיין לא בסכום`,
    columns: {
      supplier: 'ספק',
      date: 'תאריך',
      number: 'מספר',
      category: 'קטגוריה',
      total: 'סה״כ',
      source: 'מקור',
    },
    /** Accessible name of the table and the phone list. */
    listLabel: 'רשימת החשבוניות',
    uncategorized: 'ללא קטגוריה',
    unknownSupplier: 'ספק לא ידוע',
    /** The desktop "מקור" column without a file. */
    manual: 'הוזנה ידנית',
    /** The phone row's second line without a file (spec §7). */
    manualNoFile: 'הוזנה ידנית, אין קובץ',
    openSource: 'פתח מקור',
    /** The file sheet's second line and the viewer's name (spec §7). */
    invoiceNumber: (number: string) => `חשבונית #${number}`,
    originalFile: 'החשבונית המקורית',
    /** "עוד 20" in every list (G4-04). */
    more: 'עוד 20',
    /** Under the list, and announced after "עוד 20". */
    shown: (shown: number, total: number) =>
      total === 1 ? 'מוצגת חשבונית אחת' : `מוצגות ${shown} מתוך ${total} חשבוניות`,
    loading: 'טוען חשבוניות…',
    empty: 'עדיין אין כאן חשבוניות. הוסף את הראשונה והיא תופיע כאן.',
    noResults: 'אין חשבוניות שמתאימות לחיפוש ולמסננים.',
    loadFailed: 'לא הצלחנו לטעון את החשבוניות.',
  },

  layout: {
    /** The one-column shell of the login and register forms. */
    authLayout: {
      /** Accessible name of the brand link at the top, which goes back to the landing page. */
      homeLink: 'Invoice Organizer, לדף הבית',
    },
  },

  /** The landing page a guest sees at `/` (REDESIGN_SPEC §4.6). */
  landing: {
    /** Accessible name of the top bar. */
    nav: 'ראשי',
    login: 'כניסה',
    title: 'חשבוניות הספקים שלך, מסודרות לרו״ח',
    lead: 'לעצמאים ולעסקים קטנים. צלם חשבונית, המערכת קוראת אותה, ואתה רק בודק ומאשר.',
    register: 'הרשמה',
    /** The sample document beside the headline: synthetic, no real business. */
    document: {
      /** What the picture shows, for a screen reader (the figure is one image). */
      label: 'דוגמה לחשבונית שהמערכת קראה: הספק, ה־ח.פ., התאריך והסכום לתשלום מסומנים על המסמך.',
      supplier: 'ספק לדוגמה בע״מ',
      taxIdLabel: 'ח.פ.',
      taxId: '999999998',
      address: 'רחוב הדוגמה 1, עיר לדוגמה',
      title: 'חשבונית מס',
      number: 'DEMO-1001',
      dateLabel: 'תאריך',
      date: '12/11/2026',
      lines: [
        { description: 'מנוי חודשי לתוכנה', amount: '120.00' },
        { description: 'שעת ייעוץ טכני', amount: '500.00' },
        { description: 'נייר מדפסת A4', amount: '90.00' },
      ],
      vatLabel: 'מע״מ 18%',
      vat: '127.80',
      totalLabel: 'סה״כ לתשלום',
      total: '837.80',
      /** The tags the extraction puts on the document. */
      tags: {
        supplier: 'ספק',
        taxId: 'ח.פ.',
        date: 'תאריך',
        total: 'סכום',
      },
    },
  },

  auth: {
    /** The demo entry on the landing page (POST /api/account/demo). */
    demo: {
      enter: 'כניסה להדגמה',
      /** The button's text while the demo account is being made. */
      loading: 'מכין את ההדגמה…',
      /** 429: the per-connection limit of the demo endpoint. Never the server's own text (Q-10). */
      tooMany: 'נכנסו להדגמה יותר מדי פעמים מהחיבור הזה. נסה שוב מאוחר יותר, או הירשם בחינם.',
      failed: 'לא הצלחנו להכין את ההדגמה. נסה שוב.',
    },
    login: {
      title: 'ברוך שובך.',
      lead: 'המשך מהמקום שעצרת.',
      submit: 'כניסה',
      noAccount: 'אין לך חשבון?',
      registerLink: 'הרשמה',
    },
    register: {
      title: 'בוא נתחיל.',
      lead: 'הצטרף למהפכת הניהול הפיננסי החכם.',
      username: 'שם משתמש',
      usernamePlaceholder: 'שם משתמש',
      /** Same thing, worded differently: `auth.errors.usernameRequired`. */
      usernameRequired: 'שדה שם משתמש הוא חובה',
      /**
       * Also says the field is required. Same thing, worded differently:
       * `auth.errors.emailInvalid`, `supplierForm.emailInvalid`.
       */
      emailInvalid: 'כתובת אימייל חובה ותקינה',
      passwordHint: 'לפחות 6 תווים',
      /** Same thing, worded differently: `auth.errors.passwordTooShort`. */
      passwordInvalid: 'סיסמה חובה (לפחות 6 תווים)',
      submit: 'ליצירת חשבון חינם',
      haveAccount: 'כבר רשום במערכת?',
      loginLink: 'התחבר כאן',
      /** Same thing, worded differently: `auth.errors.invalidInput`. */
      formInvalid: 'אנא בדוק את הטופס, נראה שיש שדות חסרים או לא תקינים.',
      success: 'ההרשמה בוצעה בהצלחה! מועבר למערכת...',
    },
    /** Messages for errors from the account endpoints (see auth-error-message.ts). */
    errors: {
      badCredentials: 'אימייל או סיסמה שגויים',
      emailInUse: 'כתובת האימייל כבר קיימת במערכת',
      /** Same thing, worded differently: `auth.register.usernameRequired`. */
      usernameRequired: 'יש להזין שם משתמש',
      /**
       * Same thing, worded differently: `supplierForm.emailInvalid`, `auth.register.emailInvalid`.
       */
      emailInvalid: 'כתובת האימייל אינה תקינה',
      /** Same thing, worded differently: `auth.register.passwordInvalid`. */
      passwordTooShort: 'הסיסמה חייבת להכיל לפחות 6 תווים',
      /** One invalid field the client has no message of its own for. */
      invalidField: 'הנתונים שהוזנו אינם תקינים',
      /** Same thing, worded differently: `auth.register.formInvalid`. */
      invalidInput: 'הנתונים שהוזנו אינם תקינים. בדוק את הטופס ונסה שנית.',
      tooManyAttempts: 'יותר מדי ניסיונות. המתן מעט ונסה שנית.',
      loginFailed: 'אירעה שגיאה בהתחברות. נסה שנית',
      registerFailed: 'אירעה שגיאה ברישום. נסה שנית',
    },
  },

  /** The invoice screen, in its two modes "לבדיקה" and "שמורה" (spec §4.3, §5.2a, §7). */
  invoice: {
    title: 'חשבונית',
    titleNew: 'חשבונית חדשה',
    /** The mode, in a status pill beside the title (spec §3: לבדיקה → מאושרת). */
    toReview: 'לבדיקה',
    approved: 'מאושרת',
    loading: 'טוען את החשבונית…',
    /** Accessible name of the column with the fields. */
    fieldsRegion: 'פרטי החשבונית',
    fields: {
      supplier: 'ספק',
      /** The select's first option: no supplier from the list, so the one typed below. */
      supplierNew: 'ספק חדש, לא מהרשימה',
      supplierSearch: 'חפש ספק',
      noSuppliers: 'אין ספקים עדיין',
      noSupplierFound: 'לא נמצא ספק בשם הזה',
      supplierName: 'שם הספק',
      supplierTaxId: 'ח.פ.',
      /** A supplier the user doesn't have yet (spec §4.3). */
      newSupplier: 'ספק חדש · יישמר עם האישור',
      /** The same in manual entry, whose button is "שמור". */
      newSupplierOnSave: 'ספק חדש · יישמר כשתשמור',
      /** What the document says, under a supplier picked from the list. */
      inDocument: (details: string) => `במסמך: ${details}`,
      taxIdShort: (taxId: string) => `ח.פ. ${taxId}`,
      number: 'מספר חשבונית',
      date: 'תאריך',
      documentType: 'סוג מסמך',
      documentTypeNone: 'לא נבחר',
      category: 'קטגוריה',
      categoryNone: 'ללא קטגוריה',
      preVat: 'לפני מע״מ',
      vat: 'סכום המע״מ',
      total: 'סה״כ',
      allocationNumber: 'מספר הקצאה',
      /** A hint only: any value counts as present, as on the server. */
      allocationHint: 'מספר הקצאה הוא בן 9 ספרות',
      lines: 'פריטים',
      optional: 'לא חובה',
      lineName: 'שם פריט',
      unitPrice: 'מחיר ליחידה',
      quantity: 'כמות',
      lineAmount: 'סכום שורה',
      lineCategory: 'קטגוריה',
      /** A line with no category of its own counts under the invoice's. */
      lineCategoryDefault: 'כמו החשבונית',
      /** The accessible name of a line's group, and of its delete button. */
      line: (n: number) => `שורה ${n}`,
      removeLine: (n: number) => `מחק את שורה ${n}`,
      addLine: 'הוסף שורה',
      noLines: 'אין פריטים. אפשר לשמור בלעדיהם, כשיש סכום.',
      itemsSum: 'סכום הפריטים',
      /** After "סכום הפריטים": the printed pre-VAT amount it is compared with. */
      itemsSumAgainst: (amount: string) => `לפני מע״מ בחשבונית: ${amount}`,
      itemsSumMatches: 'תואם לחשבונית',
      more: 'פרטים נוספים',
      moreSummary: 'מטבע, תאריך לתשלום, שולמה',
      currency: 'מטבע',
      dueDate: 'תאריך לתשלום',
      paid: 'שולמה',
    },
    original: 'החשבונית המקורית',
    noFile: 'הוזנה ידנית, אין קובץ',
    hideOriginal: 'הסתר מקור',
    showOriginal: 'הצג מקור',
    /** The handle of the phone's sheet of fields (R5.3): a button, besides the drag. */
    sheet: {
      expand: 'הרחב שדות',
      collapse: 'צמצם שדות',
    },
    actions: {
      /** "לבדיקה" (spec §7): the next waiting invoice opens after it; on a phone the short one. */
      approveNext: 'אשר והמשך לבאה',
      approveNextShort: 'אשר והמשך',
      /** The last one waiting. */
      approve: 'אשר',
      approving: 'מאשר…',
      /** "שמורה", only while something changed. */
      save: 'שמור',
      saving: 'שומר…',
      delete: 'מחק מסמך',
      /** The "⋯" button of a saved invoice. */
      more: 'פעולות נוספות',
      fillByHand: 'מלא ידנית',
    },
    deleteConfirm: {
      title: 'מחק מסמך',
      message: 'המסמך יימחק ולא ייכלל בסכומים',
    },
    /** Toasts. */
    lastApproved: 'אושרה. זו הייתה האחרונה',
    /** After "אשר והמשך": how many still wait for review, the one that opens included. */
    approvedMore: (count: number) => `אושרה · עוד ${count}`,
    /** Leaving with changes not saved: the route guard's question. */
    leave: {
      title: 'לצאת בלי לשמור?',
      message: 'השינויים שעשית כאן לא יישמרו.',
      confirm: 'צא',
      stay: 'הישאר',
    },
    changesSaved: 'השינויים נשמרו',
    deleted: 'המסמך נמחק',
    /** In an exported or sent period (G4-05 a). */
    exportedNote:
      'התקופה של החשבונית כבר יוצאה לרו״ח. שמירה או מחיקה יסמנו אותה "השתנתה מאז הייצוא".',
    /** The document is not a draft to review (a 409 on load). */
    states: {
      readingLine: 'המערכת קוראת את החשבונית. השדות יופיעו כאן כשהקריאה תסתיים.',
      failedLine: 'אפשר לנסות לקרוא שוב, או למלא את הפרטים ידנית מול הקובץ.',
      rejected: 'המסמך נמחק, ולא נכלל בסכומים.',
      savedGone: 'החשבונית של המסמך הזה נמחקה.',
      notFound: 'החשבונית לא נמצאה.',
      documentNotFound: 'המסמך לא נמצא.',
      corrupt: 'לא הצלחנו לפתוח את מה שנקרא מהמסמך. אפשר למחוק אותו ולהעלות שוב.',
      loadFailed: 'לא הצלחנו לטעון את החשבונית. נסה שוב.',
    },
    /** The warnings at the top (spec §4.3, Q-10). */
    warnings: {
      /** Accessible name of the area. */
      region: 'דברים לבדוק',
      position: (index: number, count: number) => `${index} מתוך ${count}`,
      previous: 'הקודם',
      next: 'הבא',
      goTo: 'עבור לשדה',
      /** Under review only: a saved invoice is approved already (B4). */
      canApprove: 'אפשר לאשר גם כך',
      /** The duplicate warning's link to the saved invoice (D-30, A1). */
      open: 'פתח',
    },
    /** Checked before sending, and the server's 400s the client words itself. */
    errors: {
      numberRequired: 'יש להזין מספר חשבונית.',
      dateRequired: 'יש להזין תאריך.',
      supplierRequired: 'יש לבחור ספק מהרשימה, או להזין את שם הספק.',
      supplierNotFound: 'הספק שנבחר כבר לא ברשימה. בחר ספק אחר.',
      taxIdInvalid: 'ח.פ. הוא עד 9 ספרות.',
      currencyInvalid: 'קוד מטבע הוא 3 אותיות, למשל ILS.',
      dueBeforeDate: 'תאריך התשלום לא יכול להיות לפני תאריך החשבונית.',
      lineName: 'יש להזין שם לכל פריט.',
      linePrice: 'יש להזין מחיר ליחידה לכל פריט.',
      lineQuantity: 'הכמות בכל פריט צריכה להיות גדולה מ־0.',
      totalNeeded: 'בלי פריטים, יש להזין סה״כ, או לפני מע״מ וסכום המע״מ.',
      fixFields: 'יש שדות לתקן לפני השמירה. הם מסומנים למטה.',
      saveFailed: 'השמירה נכשלה. נסה שוב.',
      deleteFailed: 'המחיקה נכשלה. נסה שוב.',
      retryFailed: 'לא הצלחנו לשלוח לקריאה שוב. נסה שוב.',
      /** After a 409: the screen was loaded again. */
      stateChanged: 'מצב המסמך השתנה בינתיים. מוצג המצב העדכני.',
    },
  },

  /**
   * The checks of an invoice, worded from the server's codes (spec §5.2a, §7, Q-10). Each says the
   * next step. Amounts and dates arrive formatted.
   */
  checks: {
    'no-lines': 'לא נמצאו פריטים. אפשר להוסיף אותם, או לאשר בלעדיהם: נספרים הסכומים המודפסים.',
    'line-mismatch': (line: number, computed: string, printed: string) =>
      `שורה ${line}: מחיר כפול כמות הוא ${computed}, ובחשבונית ${printed}. כדאי לבדוק את המחיר והכמות.`,
    'lines-vs-subtotal': (computed: string, printed: string) =>
      `סכום הפריטים, ${computed}, שונה מהסכום לפני מע״מ, ${printed}. נספרים הסכומים המודפסים, כך שאפשר לאשר גם כך.`,
    'lines-vs-total': (computed: string, printed: string) =>
      `סכום הפריטים, ${computed}, שונה מהסה״כ, ${printed}. נספרים הסכומים המודפסים, כך שאפשר לאשר גם כך.`,
    'totals-mismatch': (sum: string, total: string) =>
      `לפני מע״מ ועוד המע״מ הם ${sum}, והסה״כ ${total}. כדאי להשוות לחשבונית.`,
    'tax-id-check-digit':
      'מספר ח.פ. לא עובר את בדיקת התקינות. כדאי להשוות לחשבונית. אם הוא זהה, אפשר לאשר.',
    'no-date': 'לא נמצא תאריך. כדאי להזין אותו מהחשבונית.',
    'future-date': (date: string) => `התאריך ${date} עוד לא הגיע. כדאי לבדוק את השנה.`,
    'old-date': (date: string, years: number) =>
      `התאריך ${date} ישן מ־${years} שנים. ייתכן שהשנה נקראה לא נכון.`,
    /** The allocation number: "לא נמצא בחשבונית", or "לא הוזן" with manual entry (spec §5.2a). */
    allocation: {
      notFound: 'לא נמצא בחשבונית',
      notEntered: 'לא הוזן',
      canApprove: 'אפשר לאשר גם בלעדיו',
      why: (threshold: string) =>
        `מעל ${threshold} לפני מע״מ, בלי מספר הקצאה אי אפשר לקזז את המע״מ.`,
    },
    /** Manual entry with amounts and no VAT (D-30, B1): nothing is derived. */
    'vat-missing': 'לא הוזן מע״מ, ייכלל כ־0. אם יש מע״מ בחשבונית, כדאי להזין אותו.',
    /** The same supplier and number as a saved invoice; "פתח" opens it (D-30, A1). */
    'duplicate-invoice': 'נראה שהחשבונית כבר נשמרה',
  },

  /** Where a field's value came from (S-02 level b, G3-03). */
  fieldMarks: {
    document: 'מהמסמך',
    edited: 'תוקן ידנית',
  },

  /** Labels of the server's DocumentType enum. */
  documentTypes: {
    TaxInvoice: 'חשבונית מס',
    Receipt: 'קבלה',
    TaxInvoiceReceipt: 'חשבונית מס / קבלה',
  },

  supplierForm: {
    addTitle: 'הוספת ספק חדש',
    editTitle: 'עריכת ספק',
    name: 'שם ספק',
    namePlaceholder: 'לדוגמה: חברת א\' בע"מ',
    nameRequired: 'שם ספק הוא שדה חובה (לפחות 2 תווים)',
    taxId: 'מספר ספק / ח.פ',
    taxIdPlaceholder: 'לדוגמה: 512345678',
    taxIdRequired: 'מספר ספק הוא שדה חובה',
    taxIdPattern: 'יש להזין עד 9 ספרות בלבד',
    defaultCategory: 'קטגוריית ברירת מחדל',
    defaultCategoryNone: 'ללא',
    /** Same thing, worded differently: `auth.errors.emailInvalid`, `auth.register.emailInvalid`. */
    emailInvalid: 'כתובת אימייל לא תקינה',
    phone: 'טלפון',
    address: 'כתובת',
    addressPlaceholder: 'רחוב, עיר',
    save: 'שמור ספק',
    duplicate: 'ספק עם ח.פ זה כבר קיים ברשימה.',
    saveFailed: 'שמירת הספק נכשלה. בדוק את הנתונים ונסה שוב.',
  },

  categoryForm: {
    title: 'הוספת קטגוריה חדשה',
    editTitle: 'שינוי שם קטגוריה',
    name: 'שם קטגוריה',
    namePlaceholder: 'לדוגמה: מזון, תחבורה',
    nameRequired: 'שם קטגוריה הוא שדה חובה (לפחות 2 תווים)',
    save: 'שמור קטגוריה',
    duplicate: 'קטגוריה בשם זה כבר קיימת.',
    saveFailed: 'שמירת הקטגוריה נכשלה. נסה שוב.',
  },

  /** Settings: one screen with five sections (spec §4.5, B3 §7). */
  settings: {
    title: 'הגדרות',
    /** Accessible name of the list of links to the sections. */
    sectionsNav: 'אזורי ההגדרות',
    sections: {
      profile: 'פרופיל',
      period: 'תקופת דיווח',
      suppliers: 'ספקים',
      categories: 'קטגוריות',
      deleteAccount: 'מחיקת חשבון',
    },
    loading: 'טוען…',
    profile: {
      username: 'שם משתמש',
      usernamePlaceholder: 'הכנס שם משתמש',
      usernameRequired: 'יש למלא שם משתמש',
      email: 'אימייל',
      emailHint: 'האימייל משמש לכניסה, ואי אפשר לשנות אותו כאן',
      /** A demo account, instead of its generated email (D-30, jj). */
      demoNote: 'חשבון הדגמה · נמחק אוטומטית תוך 24 שעות',
      save: 'שמור שינויים',
      saving: 'שומר…',
      saved: 'הפרופיל נשמר',
      saveFailed: 'שמירת הפרופיל נכשלה. נסה שוב.',
      loadFailed: 'טעינת הפרופיל נכשלה',
    },
    period: {
      sub: 'חודש או חודשיים, לפי הדיווח שלך למע״מ',
      /** Accessible name of the group of options. */
      legend: 'אורך תקופת הדיווח',
      month: 'חודש',
      twoMonths: 'חודשיים',
      /** D-7: period records are kept per length. */
      keptNote:
        'הייצוא וסימון "נשלחה לרו״ח" נשמרים לכל אורך תקופה בנפרד, וחוזרים כשחוזרים לאורך הקודם.',
      saved: 'תקופת הדיווח עודכנה',
      saveFailed: 'שמירת תקופת הדיווח נכשלה. נסה שוב.',
    },
    suppliers: {
      sub: 'קטגוריית ברירת המחדל של ספק נבחרת מראש בחשבוניות שלו',
      add: 'הוסף ספק',
      name: 'שם',
      taxId: 'ח.פ.',
      defaultCategory: 'קטגוריית ברירת מחדל',
      actions: 'פעולות',
      actionsFor: (name: string) => `פעולות עבור ${name}`,
      noCategory: 'ללא קטגוריה',
      edit: 'ערוך',
      delete: 'מחק',
      loadFailed: 'טעינת רשימת הספקים נכשלה',
      empty: 'לא הוגדרו ספקים עדיין',
      added: 'הספק נוסף',
      updated: 'הספק עודכן',
      deleted: 'הספק נמחק',
      deleteTitle: 'מחיקת ספק',
      deleteMessage: (name: string) => `הספק "${name}" יימחק מהרשימה.`,
      deleteConfirm: 'מחק ספק',
      /** The server refuses (409) while invoices use the supplier. */
      inUse: 'אי אפשר למחוק את הספק, כי יש לו חשבוניות.',
      deleteFailed: 'מחיקת הספק נכשלה. נסה שוב.',
    },
    categories: {
      sub: 'הקטגוריות זמינות לבחירה בכל חשבונית',
      add: 'הוסף קטגוריה',
      name: 'שם',
      actions: 'פעולות',
      actionsFor: (name: string) => `פעולות עבור ${name}`,
      /** Tag of a category every user has; it has no actions. */
      global: 'ברירת מחדל',
      rename: 'שנה שם',
      delete: 'מחק',
      loadFailed: 'טעינת הקטגוריות נכשלה',
      empty: 'לא הוגדרו קטגוריות עדיין',
      added: 'הקטגוריה נוספה',
      renamed: 'שם הקטגוריה שונה',
      deleted: 'הקטגוריה נמחקה',
      deleteTitle: 'מחיקת קטגוריה',
      deleteMessage: (name: string) => `הקטגוריה "${name}" תימחק.`,
      /** Deleting a category clears it as the default of the suppliers that use it. */
      suppliersLoseDefault: (count: number) =>
        count === 1
          ? 'ספק אחד משתמש בה כקטגוריית ברירת מחדל, והוא יישאר בלי קטגוריה.'
          : `${count} ספקים משתמשים בה כקטגוריית ברירת מחדל, והם יישארו בלי קטגוריה.`,
      deleteConfirm: 'מחק קטגוריה',
      /** The server's own message is shown when it sends one; this is the fallback. */
      inUse: 'אי אפשר למחוק קטגוריה שכבר משויכת לחשבוניות.',
      deleteFailed: 'מחיקת הקטגוריה נכשלה. נסה שוב.',
    },
    deleteAccount: {
      sub: 'מחיקת החשבון וכל הנתונים שלו. אי אפשר לבטל אותה.',
      open: 'מחק חשבון',
      title: 'מחיקת חשבון',
      warning:
        'כל החשבוניות, הספקים, הקטגוריות והקבצים שהעלית יימחקו לצמיתות, ואי אפשר לשחזר אותם.',
      typeEmail: 'לאישור, הקלד את האימייל שלך:',
      confirm: 'מחק את החשבון לצמיתות',
      mismatch: 'האימייל שהוקלד לא תואם לחשבון.',
      failed: 'מחיקת החשבון נכשלה. נסה שוב.',
      /** A demo account: one plain confirmation, nothing to type (D-30, jj). */
      demo: {
        section: 'סיום ההדגמה',
        sub: 'ההדגמה נמחקת מעצמה תוך 24 שעות. אפשר לסיים אותה כבר עכשיו.',
        open: 'סיים את ההדגמה',
        title: 'לסיים את ההדגמה?',
        warning: 'החשבון וכל מה שהעלית בהדגמה יימחקו, ואי אפשר לשחזר אותם.',
        confirm: 'סיים את ההדגמה',
        failed: 'לא הצלחנו לסיים את ההדגמה. נסה שוב.',
      },
    },
  },

  documentViewer: {
    /** Name of the file when the viewer has no label of its own. */
    document: 'מסמך',
    zoomOut: 'הקטנה',
    resetZoom: 'איפוס זום',
    zoomIn: 'הגדלה',
    rotate: 'סיבוב 90°',
    /** The phone's "⋯" menu (spec §4.3: rotate and download in ⋯). */
    more: 'פעולות על הקובץ',
    rotateShort: 'סובב',
    download: 'הורד',
    /** PDFs: from 768px beside the browser's viewer; on a phone, a card instead of it (R5.4). */
    openInNewTab: 'פתח בלשונית חדשה',
    openFile: 'פתח את הקובץ',
    pdfOnPhone: 'קובץ PDF. אפשר לפתוח אותו בלשונית חדשה או להוריד אותו.',
    loading: 'טוען את המסמך…',
    notFound: 'הקובץ המקורי לא נמצא.',
    loadFailed: 'לא ניתן לטעון את המסמך.',
    noPreview: 'תצוגה מקדימה לא זמינה לסוג הקובץ הזה.',
  },

  /** Generic error messages for any screen. */
  errors: {
    /** The server could not be reached (status 0), on every screen, sign-in included (D-25). */
    network: 'לא ניתן להתחבר לשרת. בדוק את החיבור ונסה שוב.',
  },
} as const;
