# Invoice Organizer: סקירה מוצרית והשוואה למערכות דומות

> **About this document (English summary).** This is the product review that shaped the upgrade of Invoice Organizer, kept in its original Hebrew. On 2026-12-07 I ran the whole app end to end as a new user and compared it with 11 products (Expensify, Dext, Zoho Expense, SparkReceipt, BILL, Ramp, Melio, Rossum, Morning, Finbot, YNAB/Monarch).
>
> The main conclusions:
> - Pick one user: an Israeli freelancer or small business that handles supplier invoices before the accountant.
> - Follow one principle, **trust before automation**: the numbers must be right and checkable against the source document before any new feature is added.
> - Lead the roadmap with what no competitor checked: the **allocation number** (מספר הקצאה) on incoming invoices.
>
> The review describes the app **as it was before the fixes**. Where each finding stands now:
>
> | Finding (section 2) | Status |
> |---|---|
> | 1. Saved total ~4.7× too high (line total mapped as unit price) | Fixed in [#3](https://github.com/AharonM-dev/InvoiceOrganizer/pull/3): unit price and line total are separate fields, and the server checks the lines against the printed totals. Decimal quantities are still on the roadmap. |
> | 2. Review screen was read-only | Fixed in [#5](https://github.com/AharonM-dev/InvoiceOrganizer/pull/5): editable lines, add/remove a line, and a live total compared with the document. |
> | 3. Fake document preview | Fixed in [#5](https://github.com/AharonM-dev/InvoiceOrganizer/pull/5): the real uploaded file is shown beside the fields, served through an authenticated, owner-only endpoint. |
> | 4–5. Reports stuck loading, wrong monthly average and budget, no overspend alert | Fixed in [#4](https://github.com/AharonM-dev/InvoiceOrganizer/pull/4). The redesign later removed the reports and the budget ([#80](https://github.com/AharonM-dev/InvoiceOrganizer/pull/80)): see the note below the table. |
> | 6. New users had no categories | Fixed in [#6](https://github.com/AharonM-dev/InvoiceOrganizer/pull/6): 7 default categories on sign-up. |
> | 7. Supplier not matched or pre-filled | Fixed in [#5](https://github.com/AharonM-dev/InvoiceOrganizer/pull/5): matched by tax id, then name; otherwise "new supplier" opens pre-filled. |
> | 8. Invoice numbers limited to digits | Fixed in [#3](https://github.com/AharonM-dev/InvoiceOrganizer/pull/3). |
> | 9. Technical error text after a failed extraction | Fixed in [#3](https://github.com/AharonM-dev/InvoiceOrganizer/pull/3) (safe Hebrew message) and [#5](https://github.com/AharonM-dev/InvoiceOrganizer/pull/5) ("try again"). |
> | 10. No manual entry | Done: manual entry without a file in [#29](https://github.com/AharonM-dev/InvoiceOrganizer/pull/29), now part of the invoice screen ([#77](https://github.com/AharonM-dev/InvoiceOrganizer/pull/77)). The unsafe entity-bound `POST`/`PUT` endpoints were removed in [#2](https://github.com/AharonM-dev/InvoiceOrganizer/pull/2). |
> | 11. Invoices list: no details, edit or file | Done: the original file can be viewed from the list ([#5](https://github.com/AharonM-dev/InvoiceOrganizer/pull/5)), and a saved invoice opens in an edit screen ([#29](https://github.com/AharonM-dev/InvoiceOrganizer/pull/29)), now the invoice screen ([#77](https://github.com/AharonM-dev/InvoiceOrganizer/pull/77)). |
> | Dead buttons | Implemented or removed in [#5](https://github.com/AharonM-dev/InvoiceOrganizer/pull/5) and [#6](https://github.com/AharonM-dev/InvoiceOrganizer/pull/6). |
>
> After this review, the redesign replaced the dashboard, the reports and the monthly budget with Home's period view and the export for the accountant. See the [README](../README.md) for the app as it is now.
>
> "Tracks" in section 4 are the work streams of the upgrade plan. The amounts in section 2 come from fictitious test data.

---

**תאריך:** 07/12/2026
**איך נבדק:**
- המערכת הורצה מקומית (API על 5042, Angular על 4200) עם משתמש בדיקה ו-16 חשבוניות דמה.
- הועלתה חשבונית דמה (PNG).
- בסביבה אין מפתח Azure, ולכן ה-OCR נכשל. את תוצאת ה-OCR סימלצתי ב-DB לפי המיפוי שכתוב היום ב-`OcrEngine.cs`, ומשם הזרימה נבדקה עד השמירה.
- ההשוואה נעשתה מול 11 מוצרים: Expensify, Dext, Zoho Expense, SparkReceipt, BILL, Ramp, Melio, Rossum, Morning (חשבונית ירוקה), Finbot, YNAB/Monarch.

---

## 1. האיפיון בפועל: מה המערכת היא היום

| אזור | מה יש |
|---|---|
| דף נחיתה | "חשבוניות שמסתדרות בעצמן". מספרי דמה סטטיים (₪42,580), כפתורי "ניסיון חינם" ו"צפה בהדגמה", ושורת "בשימוש אצל" ריקה. |
| הרשמה | שם משתמש, אימייל וסיסמה, ואז מעבר לדשבורד ריק עם כפתור "העלאת חשבונית ראשונה". |
| העלאה | גרירה או בחירה (PDF/JPG/PNG/TIFF, עד 10MB, כמה קבצים). OCR ברקע עם עדכון ב-SignalR. |
| סקירה | מספר חשבונית, תאריך, ספק (בחירה או יצירה) ושורות פריטים. **חובה לבחור קטגוריה לכל שורה.** |
| חשבוניות | טבלה עם חיפוש לפי ספק או מספר, ומחיקה. |
| דשבורד | KPI של החודש (סה"כ, מספר חשבוניות, ספקים, קטגוריה מובילה), מגמה של 6 חודשים מול קו תקציב, התפלגות קטגוריות וחשבוניות אחרונות. |
| דוחות | מגמה יומית/שבועית/חודשית/שנתית, טווח תאריכים, KPI, קטגוריות, ספקים מובילים, ייצוא ל-Excel. |
| הגדרות | פרופיל ותקציב חודשי, קטגוריות, ספקים, ערכת נושא. |

**מודל הנתונים:** `Invoice`(מספר, תאריך, ספק, Total מחושב) ← `InvoiceItem`(שם, מחיר, כמות **int**, קטגוריה). `Supplier`(שם, SupNum **int**, פרטי קשר). `UploadedDocument`(סטטוס OCR, טיוטת JSON).

**הבעיה המרכזית באיפיון:** לא מוגדר מי המשתמש.
- תקציב חודשי וקטגוריות נראים כמו כלי לתקציב אישי (YNAB).
- ספקים, מספרי חשבונית וחשבונית מס נראים כמו כלי לעסק קטן (Morning/Dext).
- המערכת נמצאת באמצע ולא משרתת עד הסוף אף אחד מהשניים. למשל, אין מע"מ, למרות שזה הדבר הראשון שעסק בישראל צריך מחשבונית ספק.

---

## 2. ממצאים מההרצה

### א. פוגעים באמון במספרים (הכי חמור למוצר שכל ערכו הוא "המספרים נכונים")

1. **הסכום שנשמר שגוי פי 4.7.**
   - בחשבונית שנבדקה, הסכום שנשמר היה בערך פי 4.7 מהסה"כ המודפס עליה.
   - הסיבה: `OcrEngine.cs` ממפה את `Amount` של Azure (סה"כ לשורה) ל-`Price` (מחיר ליחידה). אחר כך `Total = Price × Quantity` מכפיל אותו שוב בכמות.
   - בנוסף:
     - הכמות היא `int`, ולכן ‎2.5 ליטר דלק או ‎1.2 ק"ג נחתכים.
     - אין מע"מ בכלל.
     - אין השוואה ל-`InvoiceTotal` שמופיע במסמך עצמו.
2. **אי אפשר לתקן את הטעות במסך הסקירה.** שם הפריט, הכמות והמחיר מוצגים לקריאה בלבד. אי אפשר להוסיף או למחוק שורה, ואין שורת "סה"כ" להשוואה מול המסמך. כלומר שלב ה"אימות" לא מאמת סכומים.
3. **תצוגת המסמך מזויפת.** במקום הקובץ שהועלה מוצג שלד אפור עם שם קובץ קבוע בקוד. אי אפשר להשוות את השדות למקור.
4. **מסך הדוחות:**
   - נתקע על "טוען דוחות…" עד שמשהו בדף נלחץ. הסיבה: האפליקציה zoneless, ו-`state` הוא שדה רגיל ולא signal.
   - "ממוצע חודשי" שווה לסה"כ הכולל: ₪11,255 על פני 4 חודשים.
   - "יתרת תקציב" משווה את כל ההוצאות מאז ומעולם לתקציב של חודש אחד, ולכן יוצא ‎−₪8,255.
5. **בדשבורד אין התראה על חריגה.** ההוצאה החודש ₪4,300 מול תקציב של ₪3,000, וכרטיסי ה-KPI לא מסמנים את זה.

### ב. חיכוך בזרימה העיקרית

6. **משתמש חדש מקבל אפס קטגוריות**, וכל שורה חייבת קטגוריה. החשבונית הראשונה נתקעת עד שהמשתמש מגלה שצריך ליצור קטגוריות.
7. **הספק לא מזוהה אוטומטית**, למרות שה-OCR זיהה שם וח.פ. גם הטופס "ספק חדש" **לא ממולא מראש** בנתונים שזוהו, אז מקלידים הכל מחדש.
8. **מספר חשבונית "2026-0457" נדחה** עם ההודעה "digits only" (באנגלית), למרות שהעמודה ב-DB כבר מסוג string.
9. **כשה-OCR נכשל**, המשתמש רואה הודעה טכנית באנגלית (`AzureDocumentIntelligence:Endpoint is required`). אין "נסה שוב" ואין "מלא ידנית".
10. **אין הזנה ידנית בכלל.** `POST /api/invoices` מחזיר 400, כי הוא מקבל את ה-entity עם השדות `User` ו-`Supplier` כשדות חובה. גם בממשק אין דרך ליצור חשבונית בלי קובץ.
11. **מסך החשבוניות:** אין מסך פרטים, אין עריכה ואין גישה לקובץ המקורי. אפשר רק למחוק.

### ג. כפתורים שלא עושים כלום

- "דחה" בסקירה.
- "היסטוריית העלאות".
- "מחק חשבון".
- בדף הנחיתה: "צפה בהדגמה" ו"בשימוש אצל".

בפרויקט לתיק עבודות, מראיין שלוחץ על כפתור מת מאבד אמון מהר. עדיף להסתיר כפתור עד שהוא עובד.

---

## 3. השוואה למערכות דומות

| יכולת | Invoice Organizer | מה מקובל בשוק | מי עושה |
|---|---|---|---|
| ערוצי קליטה | העלאת קובץ בלבד | כתובת מייל אישית להעברה, WhatsApp, מצלמה בנייד | כמעט כולם. WhatsApp: Morning, Finbot, Dext |
| תור "ממתין לאישור" | אין. מסמך שעבר OCR לא נגיש אחרי שעוזבים את דף ההעלאה | Inbox → אישור → מאושר. רק מסמך מאושר נספר בדוחות | Morning ("הוצאות לאישור"), Dext, Finbot, Melio, Rossum |
| סקירה | שלד מזויף, שדות נעולים | המסמך לצד השדות, ציון ביטחון לכל שדה, סימון שדות חשודים | Rossum, Finbot |
| רמת פירוט | חובה לסווג כל שורה | ברירת מחדל ברמת הכותרת (ספק, סכום, מע"מ). פירוט שורות הוא פיצ'ר פרימיום או הגדרה לפי ספק | Dext (לפי ספק), SparkReceipt Elite, Ramp Plus, Melio (כותרת בלבד) |
| כללי ספק / למידה | אין | קטגוריה ומע"מ ברירת מחדל לכל ספק, ולמידה מתיקונים | Dext, Expensify, Ramp, Morning |
| כפילויות | אין | ספק + מספר חשבונית, או סכום + תאריך, עם "פתור: לא כפול / מחק" | BILL, Ramp, Zoho, Expensify, Dext |
| מע"מ ושדות ישראליים | אין | לפני מע"מ / מע"מ / סה"כ, התראה כשהסכומים לא מסתדרים, סוג מסמך, אחוז הכרה במע"מ ובמס הכנסה | Finbot, Morning |
| מספר הקצאה | אין | חובה לקיזוז מע"מ מעל ₪5,000 לפני מע"מ (מיוני 2026). **לא מצאתי אף מוצר שבודק את זה בחשבוניות נכנסות** | פער בשוק |
| רואה חשבון | ייצוא Excel | חבילה חודשית (CSV + ZIP של מקורות), שליחה אוטומטית, גישת צפייה חינם | Morning, SparkReceipt, Dext |
| תשלום | אין | תאריך פירעון, שולם/לא שולם, תזכורת | Melio, BILL, Ramp |
| תקציב | תקציב חודשי אחד | תקציב לכל קטגוריה, צבעי סטטוס, גלגול יתרה בין חודשים | YNAB, Monarch |

**מה מקובל כבסיס ומה כפרימיום (לפי מחירונים):** קליטה, OCR וייצוא הם בסיס בכל המוצרים. פירוט שורות, כללים מבוססי AI, זיהוי כפילויות, אישורים מרובי שלבים וסנכרון להנה"ח הם פרימיום. **Invoice Organizer הפך את הסדר:** הוא דורש את הפיצ'ר הכבד ביותר (סיווג כל שורה) ומדלג על הבסיס (סכומים נכונים, מע"מ, תור אישור).

---

## 4. המלצות לשיפור החשיבה המוצרית

### 4.1 להחליט על משתמש אחד ועל משימה אחת

**ההמלצה:**
- **משתמש:** עצמאי או עסק קטן בישראל (עוסק מורשה, 5–80 חשבוניות ספק בחודש) שמנהל לבד את הניירת לפני רואה החשבון.
- **המשימה:** "לתפוס כל חשבונית ספק ברגע שהיא מגיעה, לוודא שהיא תקינה לקיזוז מע"מ, ולשלוח לרו"ח חבילה מסודרת בסוף החודש, בלי לרדוף אחרי ניירת."

למה דווקא זה:
- זה מצדיק את מה שכבר קיים (ספקים, מספרי חשבונית, OCR).
- זה נותן בידול מקומי אמיתי (מע"מ, מספר הקצאה, WhatsApp) שהמתחרים האמריקאים לא נותנים.
- התקציב החודשי נשאר, אבל כפיצ'ר משני.

**מדדי הצלחה שכדאי לכתוב באיפיון** (וגם להציג ב-README):
- זמן מהעלאה ועד אישור, בחציון.
- אחוז השדות שהמשתמש תיקן (מדד לאיכות ה-OCR/LLM).
- אחוז החשבוניות שאושרו בלי שום עריכה.
- אחוז החשבוניות שסכום השורות בהן תואם לסה"כ שבמסמך.

### 4.2 עקרון מוביל: "אמון לפני אוטומציה"

לפני כל פיצ'ר חדש, המספרים צריכים להיות נכונים וניתנים לאימות. עדיפויות:

**עכשיו: הבסיס (מתאים ל-Tracks A/B/C בתוכנית השדרוג)**

| # | שינוי | למה |
|---|---|---|
| 1 | **סכומי כותרת כשדות אמיתיים:** `Subtotal`, `VatAmount`, `Total` מהמסמך. ב-Track B, לבקש אותם בסכמת ה-JSON של ה-LLM. התראה כשסכום השורות לא שווה לסה"כ | פותר את באג ×4.7 ונותן בדיקת שפיות אוטומטית |
| 2 | **מיפוי נכון של השורה:** `LineTotal` ו-`UnitPrice` בנפרד. `Quantity` מסוג decimal | הבאג עצמו |
| 3 | **מסך סקירה אמיתי:** המסמך המקורי ליד השדות, כל השדות ניתנים לעריכה, הוספה ומחיקה של שורות, שורת סה"כ חיה | בלי זה אין "אימות" |
| 4 | **סטטוס לחשבונית:** `טיוטה → ממתינה לאישור → מאושרת`, ועמוד "ממתינות לאישור". דוחות ו-KPI סופרים רק מאושרות | התבנית הכי נפוצה בשוק. מחליפה את "היסטוריית העלאות" המת |
| 5 | **Onboarding:** קטגוריות ברירת מחדל בהרשמה (מזון, משרד, דלק, תחזוקה, תוכנה, אחר), או **קטגוריה ברמת החשבונית** עם פיצול שורות אופציונלי | מסיר את החסם בחשבונית הראשונה |
| 6 | **ספק:** התאמה אוטומטית לפי ח.פ. ואז לפי שם. אם לא נמצא, "ספק חדש" ממולא מראש. `SupNum` הופך ל-`TaxId` מסוג string | חוסך הקלדה, וח.פ. הוא מזהה, לא מספר לחישוב |
| 7 | **מסך פרטי חשבונית ועריכה,** והזנה ידנית בלי קובץ דרך DTO ולא דרך entity | בסיס CRUD שחסר |
| 8 | **תיקוני דוחות:** ממוצע לפי חודשים פעילים, השוואה לתקציב החודש הנוכחי בלבד, signals במסך הדוחות. התראת חריגה בדשבורד | הדוחות מציגים היום מספרים שגויים |
| 9 | **להסיר או לממש את הכפתורים המתים.** בדף הנחיתה, להחליף את מספרי הדמה בצילום מסך אמיתי | אמינות |
| 10 | **שגיאות ידידותיות בעברית, עם "נסה שוב" ו"מלא ידנית"** | כישלון OCR לא אמור להיות מבוי סתום |

**הבא: הבידול**

| # | שינוי | השראה |
|---|---|---|
| 11 | **שדות ישראליים:** סוג מסמך (חשבונית מס / קבלה / חשבונית מס-קבלה), סוג עוסק (מורשה/פטור), מע"מ 18% כברירת מחדל | Finbot, Morning |
| 12 | **שדה מספר הקצאה + אזהרה** כשהסכום לפני מע"מ מעל ₪5,000 וחסר מספר ("ללא מספר הקצאה לא ניתן לקזז מע"מ") | פער שלא מצאתי אצל אף מתחרה. **זה הבידול שהכי כדאי להבליט** |
| 13 | **זיהוי כפילויות** לפני שמירה (ספק + מספר חשבונית, או ספק + סכום + תאריך), עם באנר "ייתכן שזו כפילות" | BILL, Ramp, Zoho |
| 14 | **כללי ספק ולמידה:** קטגוריה אחרונה לכל ספק או פריט מוצעת אוטומטית, בלי לדרוס בחירה ידנית | Expensify, Dext |
| 15 | **חבילה לרו"ח:** ייצוא חודשי של CSV עם עמודות מע"מ, ZIP של המקורות וסיכום מע"מ תשומות | Morning, SparkReceipt |

**בהמשך: הרחבה**
- כתובת מייל אישית להעברת חשבוניות, ואחריה WhatsApp.
- תאריך פירעון, שולם/לא שולם ותזכורות.
- תקציב לכל קטגוריה עם צבעי סטטוס.
- ציון ביטחון לכל שדה (ב-LLM אפשר לבקש `confidence` לכל שדה בסכמה).

### 4.3 מודל נתונים מוצע (לאיפיון, לא לביצוע עכשיו)

```
Invoice:   + Status (Draft/PendingReview/Approved), + DocumentType, + Subtotal, + VatAmount,
           + Total (מהמסמך) מול ItemsTotal (מחושב), + Currency, + AllocationNumber,
           + DueDate?, + IsPaid, + UploadedDocumentId (קישור לקובץ המקורי)
InvoiceItem: Quantity → decimal, + UnitPrice, + LineTotal, CategoryId → nullable (אם הקטגוריה ברמת החשבונית)
Invoice:   + CategoryId (ברירת מחדל לכל השורות)
Supplier:  SupNum(int) → TaxId(string), + DealerType (מורשה/פטור/חברה), + DefaultCategoryId
```

### 4.4 חיבור לתוכנית השדרוג הקיימת

- **Track B (מעבר ל-LLM)** הוא בדיוק המקום להגדיר סכמת חילוץ עשירה: סכומי כותרת, מע"מ, סוג מסמך, מספר הקצאה וביטחון לכל שדה. כשמגדירים את הסכמה מחדש זה כמעט בחינם, ואחר כך יקר יותר.
- **Track C (Frontend)** יכול לכלול את תיקוני הדוחות, את מסך הסקירה האמיתי ואת הסרת הכפתורים המתים.
- **Track E (README)** כדאי לפתוח ב"משתמש + משימה + מדדי הצלחה" לפני הסטאק הטכנולוגי. זה מה שמבדיל פרויקט מוצרי מתרגיל CRUD.

---

## נספח: מקורות עיקריים

- Morning (חשבונית ירוקה):
  - https://www.greeninvoice.co.il/help-center/expenses-manage/
  - https://www.greeninvoice.co.il/help-center/expense-whatsapp/
- Finbot: https://finbot.helpjuice.com/he_IL/temp-account-doc-handling-scr
- Dext: https://help.dext.com/en/s/article/rules-and-automation-in-dext
- Ramp: https://support.ramp.com/ramp-bill-pay-ocr
- Rossum: https://knowledge-base.rossum.ai/docs/using-ai-confidence-thresholds-for-automation-in-rossum
- Zoho Expense: https://www.zoho.com/us/expense/kb/admin/expenses/detect-duplicates/
- SparkReceipt: https://sparkreceipt.com/pricing
- מספר הקצאה: https://www.gov.il/he/service/request-assignment-number-for-tax-invoice
- YNAB: https://support.ynab.com/en_us/how-to-use-targets-rk5kkI9ks
- Monarch: https://help.monarch.com/hc/en-us/articles/4411119762196-Rollover-Budgets

**לבדוק לפני הסתמכות:** ספי מספר ההקצאה לשנים 2024–2025 ופרטי התמחור של Expensify לא אומתו במקור ראשוני.
