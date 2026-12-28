// כל הטקסטים של ספר הרכב. לא כותבים כאן שמות של אנשים: הריפו ציבורי.
import type { CarState, Kind } from '../carlog/model'

export type FieldDef = {
  id: string
  label: string
  type?: 'text' | 'area' | 'choice'
  hint?: string
  options?: { id: string; label: string; note?: string }[]
}

const dept: FieldDef = {
  id: 'dept',
  label: 'מחלקה',
  type: 'choice',
  options: [
    { id: 'mechanical', label: 'מכנית' },
    { id: 'electric', label: 'חשמל' },
    { id: 'telemetry', label: 'טלמטריה' },
    { id: 'shell', label: 'מעטפת' },
  ],
}

export const carLog = {
  title: 'ספר הרכב',
  car: 'אורנע 2.5',
  metaTitle: 'ספר הרכב – Afeka Racing Team',
  testBanner: 'סביבת ניסיון. מה שנרשם כאן לא נכנס לספר האמיתי.',

  gate: {
    noKeyTitle: 'העמוד פתוח רק למי שקיבל קישור',
    noKey: 'בקשו מהצוות את הקישור המלא ופתחו אותו שוב.',
    denied: 'הקישור הזה כבר לא תקף. בקשו מהצוות את הקישור החדש.',
    nameTitle: 'מי מדווח?',
    name: 'השם יופיע ליד כל דבר שתרשמו. הטלפון יזכור אותו.',
    nameLabel: 'שם מלא',
    enter: 'כניסה לספר הרכב',
  },
  loading: 'טוען את ספר הרכב…',
  loadError: 'לא הצלחנו לטעון את ספר הרכב.',
  retry: 'לנסות שוב',
  stale: 'אין חיבור. המצב שמוצג נכון לשעה',
  paused: 'המסך לא היה בשימוש והעדכון נעצר. נגיעה במסך תעדכן.',

  state: {
    unknown: { label: 'עוד אין דיווחים', note: 'מצב הרכב ייקבע לפי מה שתדווחו.', icon: '?' },
    ok: { label: 'אין תקלה שמונעת נסיעה', note: 'לפי מה שדווח כאן. זה לא מחליף בדיקה לפני נסיעה.', icon: '✓' },
    limited: { label: 'מוגבל', note: 'נוסעים רק לפי המגבלות שכתובות כאן.', icon: '!' },
    blocked: { label: 'מושבת. אסור לנסוע', note: 'עד שהתקלה נסגרת באישור ראש צוות.', icon: '✕' },
  } satisfies Record<CarState, { label: string; note: string; icon: string }>,
  activeTitle: 'תקלות פתוחות',
  limitMissing: 'המגבלה עוד לא נכתבה [להשלים]',

  kinds: {
    fault: { label: 'תקלה', add: 'תקלה', hint: 'משהו לא תקין', icon: '⚠️', saved: 'התקלה נרשמה' },
    change: { label: 'שינוי ברכב', add: 'שינוי ברכב', hint: 'משהו הוחלף או כוון', icon: '🔧', saved: 'השינוי נרשם' },
    note: { label: 'הערה', add: 'הערה', hint: 'כל דבר אחר', icon: '📝', saved: 'ההערה נרשמה' },
  } satisfies Record<Kind, { label: string; add: string; hint: string; icon: string; saved: string }>,

  severity: {
    S1: { label: 'משבית', note: 'אסור לנסוע' },
    S2: { label: 'מגביל', note: 'נוסעים עם מגבלה' },
    S3: { label: 'מעקב', note: 'אפשר לנסוע' },
  } as Record<string, { label: string; note: string }>,
  status: { open: 'פתוחה', working: 'בטיפול', closed: 'נסגרה' } as Record<string, string>,

  /** main: תמיד מוצג. more: מתקפל, לא חובה. */
  forms: {
    fault: {
      main: [
        { id: 'title', label: 'מה לא תקין?', hint: 'משפט אחד מספיק' },
        {
          id: 'severity',
          label: 'עד כמה זה חמור?',
          type: 'choice',
          options: [
            { id: 'S1', label: 'משבית', note: 'אסור לנסוע' },
            { id: 'S2', label: 'מגביל', note: 'נוסעים עם מגבלה' },
            { id: 'S3', label: 'מעקב', note: 'אפשר לנסוע' },
          ],
        },
        { id: 'limit', label: 'מה המגבלה?', hint: 'למשל: רק בשטח חניה, במהירות נמוכה' },
      ],
      more: [dept, { id: 'details', label: 'פרטים ומיקום ברכב', type: 'area' }, { id: 'owner', label: 'מי מטפל?' }],
    },
    change: {
      main: [{ id: 'title', label: 'מה השתנה?', hint: 'משפט אחד מספיק' }],
      more: [
        dept,
        { id: 'why', label: 'למה?', type: 'area' },
        { id: 'before', label: 'איך היה לפני' },
        { id: 'after', label: 'איך עכשיו' },
        { id: 'revert', label: 'איך מחזירים אחורה', type: 'area' },
      ],
    },
    note: { main: [{ id: 'title', label: 'מה לרשום?', type: 'area' }], more: [] },
  } as Record<Kind, { main: FieldDef[]; more: FieldDef[] }>,
  closeForm: [
    { id: 'cause', label: 'מה גרם לתקלה?' },
    { id: 'fix', label: 'מה תוקן?' },
    { id: 'verified', label: 'איך בדקתם שזה תוקן?' },
  ] as FieldDef[],
  approvedBy: { id: 'approvedBy', label: 'איזה ראש צוות אישר?', hint: 'תקלה משביתה יורדת רק באישור ראש צוות' } as FieldDef,
  cancelForm: [{ id: 'cancelled', label: 'למה לבטל?', hint: 'הרשומה תישאר גלויה ומסומנת "בוטלה"' }] as FieldDef[],

  photos: {
    title: 'תמונות (לא חובה)',
    one: 'תמונה',
    many: 'תמונות',
    camera: '📷 צילום',
    choose: '🖼️ בחירת תמונה',
    open: 'הגדלת תמונה',
    remove: 'הסרת תמונה',
    close: 'סגירת התמונה',
    preparing: 'מכין את התמונה…',
    sending: 'מעלה תמונות…',
    loading: 'טוען…',
    loadError: 'לא נטען. לנסות שוב',
    sendError: 'התמונה לא עלתה, ולכן הדיווח עוד לא נשמר. השאירו את החלון פתוח ונסו שוב.',
    bad: 'לא הצלחנו לפתוח את התמונה. נסו לצלם מחדש או לבחור תמונה אחרת.',
    tooMany: 'אפשר לצרף עד 6 תמונות לדיווח. השאר לא נוספו.',
    full: 'הגעתם ל-6 תמונות, שזה המקסימום לדיווח.',
    unsaved: 'התמונות יעלו כשתלחצו על שמירה. עד אז לא לסגור את החלון.',
  },
  updateForm: [{ id: 'update', label: 'מה התעדכן?', type: 'area' }] as FieldDef[],
  reopenForm: [{ id: 'update', label: 'מה חזר?', type: 'area' }] as FieldDef[],

  ui: {
    addUpdate: 'הוספת עדכון',
    updateEmpty: 'כתבו מה התעדכן, או צרפו תמונה',
    ownOnly: 'את הפרטים יכול לשנות רק מי שדיווח:',
    now: 'עכשיו',
    minutesAgo: (n: number) => (n === 1 ? 'לפני דקה' : `לפני ${n} דקות`),
    hoursAgo: (n: number) => (n === 1 ? 'לפני שעה' : n === 2 ? 'לפני שעתיים' : `לפני ${n} שעות`),
    report: 'דיווח מהיר',
    reportTitle: 'מה לרשום?',
    more: 'עוד פרטים (לא חובה)',
    save: 'שמירה',
    saving: 'שומר…',
    back: 'חזרה',
    close: 'סגירת החלון',
    draft: 'המשך של דיווח שלא נשלח.',
    clearDraft: 'להתחיל מחדש',
    offline: 'אין חיבור לשרת, ולכן זה עוד לא נשמר. מה שכתבתם נשאר בטלפון. נסו שוב כשתהיה קליטה.',
    offlineEdit: 'אין חיבור לשרת, ולכן זה עוד לא נשמר. השאירו את החלון פתוח ונסו שוב.',
    edit: 'עריכה',
    start: 'התחלתי לטפל',
    closeFault: 'התקלה תוקנה',
    reopen: 'התקלה חזרה',
    cancel: 'ביטול הרשומה',
    cancelled: 'בוטלה',
    cancelReason: 'סיבת הביטול',
    reported: 'מי דיווח',
    reportedBy: 'דיווח:',
    updatedBy: 'עדכון אחרון:',
    signedAs: 'יירשם על שם',
    updated: 'עדכון אחרון',
    history: 'עדכונים ושינויים',
    historyFirst: 'הדיווח הראשון',
    historyError: 'לא הצלחנו לטעון את הגרסאות.',
    empty: 'ריק',
    timeline: 'ציר זמן',
    all: 'הכל',
    none: 'עוד לא נרשם כאן כלום.',
    changeName: 'החלפת שם',
    updatedAt: 'מעודכן לשעה',
    statusField: 'סטטוס',
  },
  conflict: {
    title: 'מישהו עדכן את זה בזמן שכתבתם',
    who: 'העדכון של',
    theirs: 'עכשיו שמור',
    mine: 'אתם כתבתם',
    keepMine: 'לשמור גם את השינוי שלי',
    drop: 'לוותר על השינוי שלי',
  },

  howTitle: 'איך זה עובד',
  how: [
    'כל הרשומות נשמרות במסד נתונים אחד בענן. מה שאחד רושם, כולם רואים תוך כמה שניות, בלי לרענן.',
    'שום דבר לא נמחק, גם לא תמונות. עריכה יוצרת גרסה חדשה, והקודמת נשמרת עם השם והשעה.',
    'רק מי שדיווח משנה את הפרטים. כל השאר מוסיפים עדכון או תמונה, מטפלים וסוגרים תקלה.',
    'השעה נקבעת בשרת, ואי אפשר לשנות אותה.',
    'אם שניים עורכים יחד, השני מקבל הודעה ובוחר מה לשמור.',
    'מצב הרכב נקבע לפי התקלה הפתוחה הכי חמורה. אי אפשר לשנות אותו בלי רשומה.',
    'מי שיש לו את הקישור יכול להיכנס ולרשום. אל תעבירו אותו מחוץ לצוות.',
    'השם הוא מה שכל אחד כתב על עצמו. אין כאן אימות של זהות.',
  ],

  missingTitle: 'מה עוד לא כאן',
  missingLead: 'זו גרסה ראשונה וקטנה. אלה הדברים מהתוכנית המלאה שעוד צריך להוסיף, לפי הסדר:',
  /** הרשימה שממנה מזכירים מה עוד חסר. כשמוסיפים משהו, מוחקים אותו מכאן. */
  missing: [
    { title: 'גיבוי שבועי', text: 'קובץ אקסל, קובץ JSON והתמונות, פעם בשבוע' },
    { title: 'בדיקה לפני נסיעה', text: 'רשימה לכל מחלקה, עם "לא תקין" שפותח תקלה לבד' },
    { title: 'רישום נסיעות', text: 'ק"מ, נהגים והקפות, וחסימה כשהרכב מושבת' },
    { title: 'מה בנוי ברכב', text: 'תצורה לכל מחלקה, תמונות מצב נעולות והשוואה בין ניסויים' },
    { title: 'אישור DR לשינויים', text: 'שינוי שמחכה לאישור, וקישור למחשבון' },
    { title: 'רכיבים', text: 'ספירת ק"מ ושעות, ומגבלות שימוש' },
    { title: 'חלקי חילוף', text: 'מלאי, מינימום, רשימת קניות ותקלה שמחכה לחלק' },
    { title: 'תחזוקה, ניסוי והחלפת רכיב', text: 'סוגי רשומות נוספים' },
    { title: 'סרטונים', text: 'צירוף סרטון קצר לתקלה או לשינוי' },
    { title: 'התראות לטלפון', text: 'כולל הוספה למסך הבית' },
    { title: 'התחברות והרשאות', text: 'חשבון אפקה, ותפקידים של צופה, חבר צוות וראש צוות' },
    { title: 'סיכומים, QR ושיתוף לוואטסאפ', text: 'סיכום שבועי, מדבקה לרכב וכפתור שיתוף' },
  ],
}
