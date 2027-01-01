import { Injectable, computed, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { EnvironmentService } from './environment.service';
import { ExpenseService } from './expense.service';
import { IncomeSourceService } from './income-source.service';
import { HouseholdService } from './household.service';
import { DebtService } from './debt.service';
import {
  amountInQuincena,
  Expense,
  HouseholdTransfer,
  isPaydayReached,
  PaycheckClosing,
  PaycheckItem,
  Quincena,
  quincenaAfter,
  quincenaOf,
  toCents
} from '../../models';

/** What comes in, what has to be paid and what is left in one quincena. */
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
  private closingsData = signal<PaycheckClosing[]>([]);
  private transfersData = signal<HouseholdTransfer[]>([]);
  private recordsLoaded = signal(this.env.isDevMode);

  /** The quincena in progress and the next one: the only two that can be closed. */
  options = computed<[Quincena, Quincena]>(() => {
    const current = quincenaOf(this.today());
    return [current, quincenaAfter(current)];
  });

  selectedStart = signal('');

  quincena = computed(() => {
    const [current, next] = this.options();
    return [current, next].find(q => q.start === this.selectedStart())
      ?? (isPaydayReached(current, this.today()) ? next : current);
  });

  /** Every figure below is wrong if one of its parts failed to load. */
  ready = computed(() =>
    this.recordsLoaded() && this.expenses.loaded() && this.incomeSources.loaded()
    && this.debts.loaded() && this.household.detailLoaded()
  );

  closing = computed(() => this.closingsData().find(c => c.period_start === this.quincena().start) ?? null);

  /** Closings of earlier quincenas, newest first */
  previousClosings = computed(() =>
    this.closingsData()
      .filter(c => c.period_start < this.options()[0].start)
      .sort((a, b) => b.period_start.localeCompare(a.period_start))
      .slice(0, 3)
  );

  estimatedIncome = computed(() => toCents(this.incomeSources.totalIncome() / 2));

  /** Expenses of the user and the couple, including those with nothing to pay in this quincena */
  items = computed<PaycheckItem[]>(() => {
    const hasPartner = !!this.household.partner();
    const mine = this.expenses.expenses().map(e => this.toItem(e, true, hasPartner && this.household.isSharedExpense(e.id)));
    const theirs = hasPartner ? this.household.getPartnerSharedExpenses().map(e => this.toItem(e, false, true)) : [];
    return [...mine, ...theirs].sort((a, b) => b.mine - a.mine);
  });

  debtPayment = computed(() => this.debts.totalMinimumPayment() / 2);

  /** The user's part of everything: their expenses, their share of the couple's and their debts */
  committed = computed(() => toCents(this.items().reduce((sum, i) => sum + i.mine, this.debtPayment())));

  sharedTotal = computed(() => toCents(this.sum(i => i.shared ? i.amount : 0)));
  mySharedPart = computed(() => toCents(this.sum(i => i.shared ? i.mine : 0)));
  sharedPaidByMe = computed(() => toCents(this.sum(i => i.shared && i.paidByMe ? i.amount : 0)));
  sharedPaidByPartner = computed(() => toCents(this.sum(i => i.shared && !i.paidByMe ? i.amount : 0)));

  transfersSent = computed(() => this.transfersFrom(this.env.getUserId(), this.household.partner()?.user_id));
  transfersReceived = computed(() => this.transfersFrom(this.household.partner()?.user_id, this.env.getUserId()));
  totalSent = computed(() => this.transfersSent().reduce((sum, t) => sum + t.amount, 0));
  totalReceived = computed(() => this.transfersReceived().reduce((sum, t) => sum + t.amount, 0));

  /** Positive: the user still has to pass this to their partner. Negative: the partner does. */
  balance = computed(() =>
    toCents(this.sum(i => i.shared ? i.mine - (i.paidByMe ? i.amount : 0) : 0) - this.totalSent() + this.totalReceived())
  );

  private sum(part: (item: PaycheckItem) => number): number {
    return this.items().reduce((total, item) => total + part(item), 0);
  }

  private toItem(expense: Expense, own: boolean, shared: boolean): PaycheckItem {
    const amount = amountInQuincena(expense, this.quincena().half);
    return {
      expense,
      own,
      shared,
      amount,
      mine: shared
        ? this.household.calculateMyShare(amount, this.incomeSources.totalIncome(), this.household.getPartnerIncome())
        : amount,
      paidByMe: !shared || own !== this.household.isPaidByPartner(expense.id)
    };
  }

  private transfersFrom(from?: string, to?: string): HouseholdTransfer[] {
    return this.transfersData().filter(t =>
      t.period_start === this.quincena().start && t.from_user === from && t.to_user === to
    );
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

  /** Closings and transfers. RLS returns only those the user may see. */
  async loadRecords(): Promise<void> {
    this.today.set(new Date());
    const access = this.env.checkAccess();
    if (access.mode !== 'prod') return;

    const [closings, transfers] = await Promise.all([
      this.supabase.client.from('paycheck_closings').select('*')
        .eq('user_id', access.userId).order('period_start', { ascending: false }).limit(6),
      this.supabase.client.from('household_transfers').select('*')
        .gte('period_start', quincenaOf(new Date()).start)
    ]);

    if (closings.data) this.closingsData.set(closings.data);
    if (transfers.data) this.transfersData.set(transfers.data);
    this.recordsLoaded.set(!closings.error && !transfers.error);
  }

  // ==================== Save ====================

  /** Closes the selected quincena, or updates it if it was already closed. */
  async close(income: number): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();
    if (access.mode === 'error') return { error: access.error };

    const row = {
      user_id: access.userId,
      period_start: this.quincena().start,
      income,
      committed: this.committed(),
      closed_at: new Date().toISOString()
    };
    let saved: PaycheckClosing = { id: row.period_start, ...row };

    if (access.mode === 'prod') {
      const { data, error } = await this.supabase.client
        .from('paycheck_closings')
        .upsert(row, { onConflict: 'user_id,period_start' })
        .select()
        .single();
      if (error) return { error: new Error(error.message) };
      saved = data;
    }

    this.closingsData.update(list => [saved, ...list.filter(c => c.period_start !== saved.period_start)]);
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
      period_start: this.quincena().start,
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

  /** Removes what the user marked as passed in the selected quincena. */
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
