/**
 * User-facing wording of the client, in one place (Q-10). Templates and components read their text
 * from here instead of writing Hebrew inline; a lint check in eslint.config.js warns about Hebrew
 * left in templates.
 *
 * Grouped by area. The text is today's, unchanged: the approved wording of REDESIGN_SPEC.md §7
 * arrives with the screens that show it. Where two places word the same thing differently today
 * (e.g. `errors.network` and `auth.errors.network`), both are kept, so nothing on screen changes;
 * each carries a "Same thing, worded differently" comment naming the other. They are an open
 * wording item in the plan: one text per pair is chosen when the new screens use it.
 *
 * `as const`, so each value is its literal type: an input that takes a default from here and also
 * accepts other text needs an explicit type, e.g. `input<string>(COPY.common.cancel)`.
 *
 * Screens that are deleted or rebuilt in later phases (upload, reports, dashboard, home, review,
 * invoices, invoice form, settings) still hold their own text until they go.
 */
export const COPY = {
  /** Actions and words used by several areas. */
  common: {
    cancel: 'ביטול',
    /**
     * Accessible name of a dialog's close button. Same thing, worded differently: `common.dismiss`.
     */
    close: 'סגירה',
    /**
     * Accessible name of an alert's close button. Same thing, worded differently: `common.close`.
     */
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
    /** A file the client rejects before uploading (the same rule as file-upload). */
    typeNotAllowed: (ext: string) =>
      `סוג הקובץ "${ext}" אינו נתמך. נא להעלות PDF, JPG, PNG או TIFF.`,
    tooLarge: (name: string, maxMb: number) =>
      `הקובץ "${name}" גדול מדי. גודל מקסימלי: ${maxMb}MB.`,
    /** Upload errors from the server, as the upload page words them today. */
    errors: {
      sessionExpired: 'פג תוקף ההתחברות. התחבר מחדש ונסה שנית.',
      tooLarge: 'הקובץ גדול מדי. הגודל המרבי הוא 10MB.',
      typeNotAllowed: 'סוג הקובץ אינו נתמך.',
      empty: 'הקובץ ריק.',
      invalid: 'הקובץ אינו תקין. בדוק אותו ונסה שנית.',
      failed: 'שגיאה בהעלאת הקובץ. אנא נסה שנית.',
      /** The upload page's wording when extraction fails. */
      readFailed: 'לא ניתן היה לעבד את המסמך.',
    },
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
      /** Same thing, worded differently: `errors.network`. */
      network: 'לא ניתן להתחבר לשרת. בדוק את החיבור ונסה שנית.',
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

  /** Labels of the server's DocumentType enum. */
  documentTypes: {
    TaxInvoice: 'חשבונית מס',
    Receipt: 'קבלה',
    TaxInvoiceReceipt: 'חשבונית מס / קבלה',
  },

  /** Labels of the server's DealerType enum. */
  dealerTypes: {
    Licensed: 'עוסק מורשה',
    Exempt: 'עוסק פטור',
    Company: 'חברה',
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
    },
  },

  documentViewer: {
    /** Name of the file when the viewer has no label of its own. */
    document: 'מסמך',
    zoomOut: 'הקטנה',
    resetZoom: 'איפוס זום',
    zoomIn: 'הגדלה',
    rotate: 'סיבוב 90°',
    loading: 'טוען את המסמך…',
    notFound: 'הקובץ המקורי לא נמצא.',
    loadFailed: 'לא ניתן לטעון את המסמך.',
    noPreview: 'תצוגה מקדימה לא זמינה לסוג הקובץ הזה.',
  },

  /** Generic error messages for any screen. */
  errors: {
    /**
     * The server could not be reached (status 0). Same thing, worded differently:
     * `auth.errors.network`.
     */
    network: 'לא ניתן להתחבר לשרת. בדוק את החיבור ונסה שוב.',
  },
} as const;
