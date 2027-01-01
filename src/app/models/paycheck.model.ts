import { Expense } from './expense.model';

/** One of the two halves of a month: 1st to 15th, or 16th to the end. */
export interface Quincena {
  /** First day, as YYYY-MM-DD. It identifies the half in the database. */
  start: string;
  half: 'first' | 'second';
  /** Payday that ends it, which is also the day of the next closing */
  nextPayday: Date;
}

/** The user's confirmation that a quincena is settled. Only they can see it. */
export interface PaycheckClosing {
  id: string;
  user_id: string;
  period_start: string;
  income: number;
  committed: number;
  closed_at: string;
}

/** Money one person already passed to the other for a quincena. */
export interface HouseholdTransfer {
  id: string;
  household_id: string;
  period_start: string;
  from_user: string;
  to_user: string;
  amount: number;
  created_at: string;
}

/** An expense as it counts in one quincena. */
export interface PaycheckItem {
  expense: Expense;
  /** What is paid in this quincena, before splitting it */
  amount: number;
  /** The user's part of that amount */
  mine: number;
  shared: boolean;
  /** Added by the user, who is the only one who can change it */
  own: boolean;
  paidByMe: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Paydays are the 15th and the last day of the month, or the Friday before a weekend. */
function payday(year: number, month: number, day: number): Date {
  const date = new Date(year, month, day);
  const weekday = date.getDay();
  if (weekday === 6) date.setDate(date.getDate() - 1);
  if (weekday === 0) date.setDate(date.getDate() - 2);
  return date;
}

/** The quincena a day belongs to, in the device's own time zone. */
export function quincenaOf(date: Date): Quincena {
  const year = date.getFullYear();
  const month = date.getMonth();
  const first = date.getDate() <= 15;
  return {
    start: `${year}-${pad(month + 1)}-${first ? '01' : '16'}`,
    half: first ? 'first' : 'second',
    nextPayday: first ? payday(year, month, 15) : payday(year, month + 1, 0)
  };
}

export function quincenaAfter(quincena: Quincena): Quincena {
  const [year, month] = quincena.start.split('-').map(Number);
  return quincenaOf(quincena.half === 'first' ? new Date(year, month - 1, 16) : new Date(year, month, 1));
}

/** From payday on, the money is for the quincena that follows. */
export function isPaydayReached(quincena: Quincena, today: Date): boolean {
  return today >= quincena.nextPayday;
}

/** Part of a monthly expense that is paid in a quincena. */
export function amountInQuincena(expense: Expense, half: Quincena['half']): number {
  const period = expense.pay_period ?? 'both';
  if (period === 'both') return expense.amount / 2;
  return period === half ? expense.amount : 0;
}

/** Rounds to cents the same way for both signs, so the couple sees the same figure. */
export function toCents(amount: number): number {
  return Math.sign(amount) * Math.round(Math.abs(amount) * 100 + 1e-6) / 100;
}
