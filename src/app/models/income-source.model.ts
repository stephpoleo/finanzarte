export type IncomeFrequency = 'monthly' | 'biweekly' | 'weekly' | 'annual';

export interface IncomeSource {
  id: string;
  user_id: string;
  name: string;
  amount: number;
  is_gross: boolean; // true if calculated from gross salary
  gross_amount?: number; // original gross if calculated
  frequency: IncomeFrequency;
  /** Only when the two payments of the month differ: then `amount` is the one on the 15th */
  month_end_amount?: number | null;
  /** Every payment differs, and `amount` is the least the user usually gets */
  is_variable?: boolean;
  /** Payday of a weekly income, 0 is Sunday. Missing means Friday */
  pay_weekday?: number;
  /** Payments before this date no longer count: the user changed the amount by hand */
  pay_history_from?: string | null;
  created_at: string;
  updated_at: string;
}

export const INCOME_FREQUENCIES: { value: IncomeFrequency; label: string; multiplier: number }[] = [
  { value: 'monthly', label: 'Mensual', multiplier: 1 },
  { value: 'biweekly', label: 'Quincenal', multiplier: 2 },
  { value: 'weekly', label: 'Semanal', multiplier: 4.33 },
  { value: 'annual', label: 'Anual', multiplier: 1/12 }
];

/** What a person answers about how they get paid. A payslip could fill it too. */
export type PaySchedule = Pick<IncomeSource, 'amount' | 'frequency' | 'month_end_amount' | 'is_variable' | 'pay_weekday'>;

/** Monthly equivalent of an income source. Keep in sync with get_household_income_summary in SQL. */
export function toMonthlyAmount(source: Pick<IncomeSource, 'amount' | 'frequency' | 'month_end_amount'>): number {
  if (source.frequency === 'biweekly' && source.month_end_amount != null) return source.amount + source.month_end_amount;
  const multiplier = INCOME_FREQUENCIES.find(f => f.value === source.frequency)?.multiplier ?? 1;
  return source.amount * multiplier;
}
