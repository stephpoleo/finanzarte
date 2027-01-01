import { IncomeSource, PaySchedule } from './income-source.model';
import { PayFrequency, toCents } from './paycheck.model';

/** A payment the user confirmed. Only its date and amount are kept, never the payslip. */
export interface PayRecord {
  id: string;
  user_id: string;
  income_source_id: string;
  frequency: PayFrequency;
  /** YYYY-MM-DD */
  pay_date: string;
  amount: number;
}

export type Payment = Pick<PayRecord, 'pay_date' | 'amount'>;

/** The least of this many recent payments is what the user can count on. In a quincena, for each half of the month. */
const RECENT: Record<PayFrequency, number> = { weekly: 4, biweekly: 3, monthly: 3 };
/** Two payments closer than this are the same one, written with another date */
const SAME_PAYMENT_DAYS: Record<PayFrequency, number> = { weekly: 2, biweekly: 5, monthly: 10 };
/** The average looks back this many payments */
const AVERAGED = 24;

/** Paydays near the 15th. The rest are the payment at the end of the month. */
export const isMidMonth = (payDate: string) => { const day = Number(payDate.slice(8)); return day >= 8 && day <= 22; };
export const isUniform = (amounts: number[]) => Math.max(...amounts) - Math.min(...amounts) < 1;

const newestFirst = (a: Payment, b: Payment) => b.pay_date.localeCompare(a.pay_date);
const daysBetween = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

export const isSamePayment = (frequency: PayFrequency, a: Payment, b: Payment) =>
  daysBetween(a.pay_date, b.pay_date) <= SAME_PAYMENT_DAYS[frequency];

/** Adds payments to others, without counting the same one twice. What was added last wins. */
export function mergePayments<T extends Payment>(frequency: PayFrequency, saved: T[], added: T[]): T[] {
  return added.reduce<T[]>((all, p) => [...all.filter(o => !isSamePayment(frequency, o, p)), p], saved).sort(newestFirst);
}

/** Payments that still say how much the user gets, newest first */
export function countedRecords(records: PayRecord[], source: IncomeSource): PayRecord[] {
  return records
    .filter(r => r.income_source_id === source.id && r.frequency === source.frequency
      && (!source.pay_history_from || r.pay_date >= source.pay_history_from))
    .sort(newestFirst);
}

/**
 * How the user gets paid according to their payments: each 15th is compared with the
 * other 15ths, and each end of month with its own. `current` fills the half without payments.
 */
export function scheduleFromPayments(
  frequency: PayFrequency,
  payments: Payment[],
  current?: Pick<PaySchedule, 'amount' | 'frequency' | 'month_end_amount'> | null
): Pick<PaySchedule, 'amount' | 'month_end_amount' | 'is_variable'> {
  const recent = (list: Payment[]) => [...list].sort(newestFirst).slice(0, RECENT[frequency]).map(p => p.amount);
  if (frequency !== 'biweekly') {
    const amounts = recent(payments);
    return { amount: Math.min(...amounts), month_end_amount: null, is_variable: !isUniform(amounts) };
  }

  const mid = recent(payments.filter(p => isMidMonth(p.pay_date)));
  const end = recent(payments.filter(p => !isMidMonth(p.pay_date)));
  const known = current?.frequency === 'biweekly' && current.month_end_amount != null ? current : null;
  const amount = mid.length ? Math.min(...mid) : known?.amount ?? Math.min(...end);
  const monthEnd = end.length ? Math.min(...end) : known?.month_end_amount ?? amount;
  return {
    amount: Math.abs(amount - monthEnd) < 1 ? Math.min(amount, monthEnd) : amount,
    month_end_amount: Math.abs(amount - monthEnd) < 1 ? null : monthEnd,
    is_variable: [mid, end].some(half => half.length > 0 && !isUniform(half))
  };
}

/** What the user gets on average. Only to know it: spending by the average would fall short half of the time. */
export function averagePay(frequency: PayFrequency, payments: Payment[]): { amount: number; count: number } | null {
  const used = [...payments].sort(newestFirst).slice(0, AVERAGED);
  if (used.length < 2) return null;
  const average = (list: Payment[]) => list.reduce((sum, p) => sum + p.amount, 0) / list.length;
  // Three payments of the 15th and one of the end of the month must not weigh three to one
  const halves = frequency === 'biweekly'
    ? [used.filter(p => isMidMonth(p.pay_date)), used.filter(p => !isMidMonth(p.pay_date))].filter(h => h.length)
    : [used];
  return { amount: toCents(halves.reduce((sum, h) => sum + average(h), 0) / halves.length), count: used.length };
}
