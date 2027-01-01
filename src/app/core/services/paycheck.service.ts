import { Injectable, computed, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { EnvironmentService } from './environment.service';
import { ExpenseService } from './expense.service';
import { IncomeSourceService } from './income-source.service';
import { HouseholdService } from './household.service';
import { DebtService } from './debt.service';
import {
  cycleLabels,
  Expense,
  expenseInCycle,
  HouseholdTransfer,
  incomeInCycle,
  mainIncome,
  monthlyToCycle,
  PayCorrection,
  PaycheckItem,
  payCycleOf,
  toCents,
  toDateKey
} from '../../models';

/**
 * What the user can spend until their next payday. It works by itself from what
 * is already saved. Between the couple everything is monthly, because each
 * person may be paid on different days.
 */
@Injectable({
  providedIn: 'root'
})
export class PaycheckService {
  private supabase = inject(SupabaseService);
  private env = inject(EnvironmentService);
  private expenses = inject(ExpenseService);
  private incomeSources = inject(IncomeSourceService);
  private household = inject(HouseholdService);
  private debts = inject(DebtService);

  private today = signal(new Date());
  private correctionsData = signal<PayCorrection[]>([]);
  private transfersData = signal<HouseholdTransfer[]>([]);
  private recordsLoaded = signal(this.env.isDevMode);

  main = computed(() => mainIncome(this.incomeSources.incomeSources()));
  cycle = computed(() => payCycleOf(this.today(), this.main()));
  labels = computed(() => cycleLabels(this.cycle()));
  month = computed(() => toDateKey(new Date(this.today().getFullYear(), this.today().getMonth(), 1)));

  /** Every figure below is wrong if one of its parts failed to load. */
  ready = computed(() =>
    this.recordsLoaded() && this.expenses.loaded() && this.incomeSources.loaded()
    && this.debts.loaded() && this.household.detailLoaded()
  );

  correction = computed(() => this.correctionsData().find(c =>
    c.frequency === this.cycle().frequency && c.period_start === this.cycle().start) ?? null);

  usualIncome = computed(() =>
    toCents(this.incomeSources.incomeSources().reduce((sum, s) => sum + incomeInCycle(s, this.cycle()), 0))
  );
  income = computed(() => this.correction()?.amount ?? this.usualIncome());

  /** Expenses of the user and the couple, including those with nothing to pay in this cycle */
  items = computed<PaycheckItem[]>(() => {
    const hasPartner = !!this.household.partner();
    const mine = this.expenses.expenses().map(e => this.toItem(e, true, hasPartner && this.household.isSharedExpense(e.id)));
    const theirs = hasPartner ? this.household.getPartnerSharedExpenses().map(e => this.toItem(e, false, true)) : [];
    return [...mine, ...theirs].sort((a, b) => b.mine - a.mine);
  });

  debtPayment = computed(() => monthlyToCycle(this.debts.totalMinimumPayment(), this.cycle()));

  /** The user's part of everything: their expenses, their share of the couple's and their debts */
  committed = computed(() => toCents(this.sum(i => i.mine) + this.debtPayment()));

  /** Negative when what has to be paid is more than what came in */
  free = computed(() => toCents(this.income() - this.committed()));

  // ==================== Between the couple, by month ====================

  sharedTotal = computed(() => toCents(this.sum(i => i.shared ? i.expense.amount : 0)));
  mySharedPart = computed(() => toCents(this.sum(i => i.shared ? i.monthly : 0)));
  sharedPaidByMe = computed(() => toCents(this.sum(i => i.shared && i.paidByMe ? i.expense.amount : 0)));
  sharedPaidByPartner = computed(() => toCents(this.sharedTotal() - this.sharedPaidByMe()));

  transfersSent = computed(() => this.transfersFrom(this.env.getUserId(), this.household.partner()?.user_id));
  totalSent = computed(() => this.transfersSent().reduce((sum, t) => sum + t.amount, 0));
  totalReceived = computed(() =>
    this.transfersFrom(this.household.partner()?.user_id, this.env.getUserId()).reduce((sum, t) => sum + t.amount, 0)
  );

  /** Positive: the user still has to pass this to their partner. Negative: the partner does. */
  balance = computed(() =>
    toCents(this.sum(i => i.shared ? i.monthly - (i.paidByMe ? i.expense.amount : 0) : 0) - this.totalSent() + this.totalReceived())
  );

  private sum(part: (item: PaycheckItem) => number): number {
    return this.items().reduce((total, item) => total + part(item), 0);
  }

  private toItem(expense: Expense, own: boolean, shared: boolean): PaycheckItem {
    const part = (amount: number) => shared
      ? this.household.calculateMyShare(amount, this.incomeSources.totalIncome(), this.household.getPartnerIncome())
      : amount;
    return {
      expense,
      own,
      shared,
      monthly: part(expense.amount),
      mine: part(expenseInCycle(expense, this.cycle())),
      paidByMe: !shared || own !== this.household.isPaidByPartner(expense.id)
    };
  }

  private transfersFrom(from?: string, to?: string): HouseholdTransfer[] {
    return this.transfersData().filter(t => t.month === this.month() && t.from_user === from && t.to_user === to);
  }

  // ==================== Load ====================

  async load(): Promise<void> {
    await Promise.all([
      this.incomeSources.loadIncomeSources(),
      this.expenses.loadExpenses(),
      this.debts.loadDebts(),
      this.household.loadHousehold(),
      this.loadRecords()
    ]);
  }

  /** Corrections and transfers. RLS returns only those the user may see. */
  async loadRecords(): Promise<void> {
    this.today.set(new Date());
    const access = this.env.checkAccess();
    if (access.mode !== 'prod') return;

    const [corrections, transfers] = await Promise.all([
      this.supabase.client.from('pay_corrections').select('*')
        .eq('user_id', access.userId).order('period_start', { ascending: false }).limit(10),
      this.supabase.client.from('household_transfers').select('*')
        .eq('month', this.month())
    ]);

    if (corrections.data) this.correctionsData.set(corrections.data);
    if (transfers.data) this.transfersData.set(transfers.data);
    this.recordsLoaded.set(!corrections.error && !transfers.error);
  }

  // ==================== Save ====================

  /** Uses another amount for the current cycle only. */
  async correctIncome(amount: number): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();
    if (access.mode === 'error') return { error: access.error };

    const row = {
      user_id: access.userId,
      frequency: this.cycle().frequency,
      period_start: this.cycle().start,
      amount
    };
    let saved: PayCorrection = { id: row.period_start, ...row };

    if (access.mode === 'prod') {
      const { data, error } = await this.supabase.client
        .from('pay_corrections')
        .upsert(row, { onConflict: 'user_id,frequency,period_start' })
        .select()
        .single();
      if (error) return { error: new Error(error.message) };
      saved = data;
    }

    this.correctionsData.update(list => [
      saved,
      ...list.filter(c => c.period_start !== saved.period_start || c.frequency !== saved.frequency)
    ]);
    return { error: null };
  }

  /** Goes back to the usual amount. */
  async removeCorrection(): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();
    if (access.mode === 'error') return { error: access.error };

    const id = this.correction()?.id;
    if (!id) return { error: null };
    if (access.mode === 'prod') {
      const { error } = await this.supabase.client.from('pay_corrections').delete().eq('id', id);
      if (error) return { error: new Error(error.message) };
    }

    this.correctionsData.update(list => list.filter(c => c.id !== id));
    return { error: null };
  }

  /** Records that the user passed the pending amount to their partner. */
  async markAsPassed(): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();
    if (access.mode === 'error') return { error: access.error };

    const household = this.household.household();
    const partner = this.household.partner();
    const amount = this.balance();
    if (!household || !partner || amount <= 0) return { error: new Error('No hay nada pendiente') };

    // It may have been marked from another device: marking it twice would reverse the debt.
    await this.loadRecords();
    if (this.balance() !== amount) return { error: new Error('El monto cambió. Revísalo antes de marcarlo.') };

    const row = {
      household_id: household.id,
      month: this.month(),
      from_user: access.userId,
      to_user: partner.user_id,
      amount
    };
    let saved: HouseholdTransfer = { id: String(Date.now()), created_at: new Date().toISOString(), ...row };

    if (access.mode === 'prod') {
      const { data, error } = await this.supabase.client
        .from('household_transfers')
        .insert(row)
        .select()
        .single();
      if (error) return { error: new Error(error.message) };
      saved = data;
    }

    this.transfersData.update(list => [...list, saved]);
    return { error: null };
  }

  /** Removes what the user marked as passed this month. */
  async undoPassed(): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();
    if (access.mode === 'error') return { error: access.error };

    const ids = this.transfersSent().map(t => t.id);
    if (access.mode === 'prod') {
      const { error } = await this.supabase.client
        .from('household_transfers')
        .delete()
        .in('id', ids);
      if (error) return { error: new Error(error.message) };
    }

    this.transfersData.update(list => list.filter(t => !ids.includes(t.id)));
    return { error: null };
  }
}
