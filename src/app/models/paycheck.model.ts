import { Expense } from './expense.model';
import { IncomeSource, toMonthlyAmount } from './income-source.model';

export type PayFrequency = 'weekly' | 'biweekly' | 'monthly';

/** The days that one payment has to last. */
export interface PayCycle {
  frequency: PayFrequency;
  /** First day, as YYYY-MM-DD */
  start: string;
  /** Which half of the month it is, for who is paid every quincena */
  half?: 'first' | 'second';
  nextPayday: Date;
}

/** One payment that was different from the usual. Only the user sees it. */
export interface PayCorrection {
  id: string;
  user_id: string;
  frequency: PayFrequency;
  period_start: string;
  amount: number;
}

/** Money one person already passed to the other for a month. */
export interface HouseholdTransfer {
  id: string;
  household_id: string;
  month: string;
  from_user: string;
  to_user: string;
  amount: number;
  created_at: string;
}

/** An expense as it counts for the user. */
export interface PaycheckItem {
  expense: Expense;
  /** The user's part of the whole month */
  monthly: number;
  /** The user's part in the current pay cycle */
  mine: number;
  shared: boolean;
  /** Added by the user, who is the only one who can change it */
  own: boolean;
  paidByMe: boolean;
}

/** An unfinished goal and what the user sets aside for it every month. */
export interface PaycheckSaving {
  id: string;
  name: string;
  /** Goals with a date live in their own table */
  shortTerm: boolean;
  /** The emergency fund, a percentage instead of an amount */
  emergency?: boolean;
  shared: boolean;
  /** What the goal says, for both people if it is shared */
  goalMonthly: number;
  /** The user's part of the month */
  monthly: number;
  /** The user's part in the current pay cycle */
  mine: number;
}

/** Same number of weeks in a month as INCOME_FREQUENCIES */
const WEEKS_PER_MONTH = 4.33;
const FRIDAY = 5;

export function toDateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** A payday that falls on a weekend moves to the Friday before. */
function payday(year: number, month: number, day: number): Date {
  const date = new Date(year, month, day);
  const weekday = date.getDay();
  if (weekday === 6) date.setDate(date.getDate() - 1);
  if (weekday === 0) date.setDate(date.getDate() - 2);
  return date;
}

/** The source that brings in the most. */
export function mainIncome(sources: IncomeSource[]): IncomeSource | null {
  return sources.reduce<IncomeSource | null>(
    (main, s) => !main || toMonthlyAmount(s) > toMonthlyAmount(main) ? s : main, null);
}

/** The cycle that today's money is for, in the device's own time zone. */
export function payCycleOf(today: Date, main: IncomeSource | null): PayCycle {
  const year = today.getFullYear();
  const month = today.getMonth();
  const day = today.getDate();

  if (main?.frequency === 'weekly') {
    const daysSincePayday = (today.getDay() - (main.pay_weekday ?? FRIDAY) + 7) % 7;
    return {
      frequency: 'weekly',
      start: toDateKey(new Date(year, month, day - daysSincePayday)),
      nextPayday: new Date(year, month, day - daysSincePayday + 7)
    };
  }

  // From payday on, the money is for the days that follow.
  const monthEnd = payday(year, month + 1, 0);
  const nextMonth = today >= monthEnd;
  const first = new Date(year, nextMonth ? month + 1 : month, 1);
  const firstYear = first.getFullYear();
  const firstMonth = first.getMonth();

  if (main?.frequency === 'biweekly') {
    const middle = payday(firstYear, firstMonth, 15);
    return !nextMonth && today >= middle
      ? { frequency: 'biweekly', half: 'second', start: toDateKey(new Date(year, month, 16)), nextPayday: monthEnd }
      : { frequency: 'biweekly', half: 'first', start: toDateKey(first), nextPayday: middle };
  }

  return { frequency: 'monthly', start: toDateKey(first), nextPayday: payday(firstYear, firstMonth + 1, 0) };
}

/** Even part of a monthly amount that belongs to one cycle */
export function monthlyToCycle(amount: number, cycle: PayCycle): number {
  if (cycle.frequency === 'weekly') return amount / WEEKS_PER_MONTH;
  return cycle.frequency === 'biweekly' ? amount / 2 : amount;
}

/** What a source brings in one cycle. The first half of the month lives on the month-end payment. */
export function incomeInCycle(source: IncomeSource, cycle: PayCycle): number {
  if (source.frequency !== cycle.frequency) return monthlyToCycle(toMonthlyAmount(source), cycle);
  return cycle.half === 'first' ? source.month_end_amount ?? source.amount : source.amount;
}

/** What has to be set aside in one cycle for a monthly expense. */
export function expenseInCycle(expense: Expense, cycle: PayCycle): number {
  const period = expense.pay_period ?? 'both';
  if (!cycle.half || period === 'both') return monthlyToCycle(expense.amount, cycle);
  return period === cycle.half ? expense.amount : 0;
}

/** Ignores capital letters, accents and outer spaces */
const plain = (text: string) => text.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Some people write their saving down as an expense: it must not count twice. */
export function isSavingExpense(name: string, goalNames: string[]): boolean {
  return /\bahorr/.test(plain(name)) || goalNames.some(goal => plain(goal) === plain(name));
}

/** Rounds to cents the same way for both signs, so the couple sees the same figure. */
export function toCents(amount: number): number {
  return Math.sign(amount) * Math.round(Math.abs(amount) * 100 + 1e-6) / 100;
}

/** How the app names the cycle, and how long its money has to last. */
export function cycleLabels(cycle: PayCycle): { title: string; until: string } {
  const title = { weekly: 'Tu semana', biweekly: 'Tu quincena', monthly: 'Tu mes' }[cycle.frequency];
  if (cycle.frequency === 'monthly') {
    const [year, month] = cycle.start.split('-').map(Number);
    return { title, until: `Para todo ${new Date(year, month - 1, 1).toLocaleDateString('es-MX', { month: 'long' })}` };
  }
  const date = cycle.nextPayday.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
  return { title, until: `Hasta tu próximo pago, el ${date}` };
}

const SALARY_NAME = /sueldo|salario|nomina/;
const OTHER_INCOME_NAME = /\brentas?\b|alquiler|extra/;

export const isSalaryName = (name: string) => SALARY_NAME.test(plain(name));

/** Incomes that a payslip can fill. By name or, without one, the income that brings in the most. */
export function salariesOf(sources: IncomeSource[]): IncomeSource[] {
  const named = sources.filter(s => isSalaryName(s.name));
  if (named.length) return named;
  const main = mainIncome(sources.filter(s => !OTHER_INCOME_NAME.test(plain(s.name))));
  return main ? [main] : [];
}
