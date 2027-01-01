import { Injectable, computed, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { EnvironmentService } from './environment.service';
import { ExpenseService } from './expense.service';
import { IncomeSourceService } from './income-source.service';
import { HouseholdService } from './household.service';
import { DebtService } from './debt.service';
import { SavingsGoalService } from './savings-goal.service';
import { ShortTermGoalService } from './short-term-goal.service';
import { UserSettingsService } from './user-settings.service';
import { PayHistoryService } from './pay-history.service';
import {
  averagePay,
  countedRecords,
  cycleLabels,
  EMERGENCY_BASE_AMOUNT,
  EMERGENCY_LAST_MONTHS,
  Expense,
  expenseInCycle,
  HouseholdTransfer,
  incomeInCycle,
  isSavingExpense,
  mainIncome,
  salariesOf,
  monthlyToCycle,
  PayCorrection,
  PaycheckItem,
  PaycheckSaving,
  payCycleOf,
  pendingMonthlySaving,
  toCents,
  toDateKey
} from '../../models';

/**
 * What is left until the next payday once the payments and the savings are set
 * aside. It works by itself from what is already saved. Between the couple everything is monthly, because each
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
  private goals = inject(SavingsGoalService);
  private shortTermGoals = inject(ShortTermGoalService);
  private settings = inject(UserSettingsService);
  private history = inject(PayHistoryService);

  private today = signal(new Date());
  private correctionsData = signal<PayCorrection[]>([]);
  private transfersData = signal<HouseholdTransfer[]>([]);
  private recordsLoaded = signal(this.env.isDevMode);

  /** Changed in one place, with a payslip or by hand. Other incomes are edited in the start page. */
  salaries = computed(() => salariesOf(this.incomeSources.incomeSources()));
  /** The salary sets the rhythm, and is what a payslip changes. A rent does so only if there is no salary. */
  main = computed(() => mainIncome(this.salaries()) ?? mainIncome(this.incomeSources.incomeSources()));
  cycle = computed(() => payCycleOf(this.today(), this.main()));
  labels = computed(() => cycleLabels(this.cycle()));
  month = computed(() => toDateKey(new Date(this.today().getFullYear(), this.today().getMonth(), 1)));

  /** Every figure below is wrong if one of its parts failed to load. */
  ready = computed(() =>
    this.recordsLoaded() && this.expenses.loaded() && this.incomeSources.loaded()
    && this.debts.loaded() && this.household.detailLoaded()
    && this.goals.loaded() && this.shortTermGoals.loaded() && this.settings.loaded()
    && (!this.household.household() || this.goals.householdLoaded())
  );

  /** Only to inform: what can be spent comes from the least of the last payments */
  average = computed(() => {
    const main = this.main();
    return main && main.frequency !== 'annual' ? averagePay(main.frequency, countedRecords(this.history.records(), main)) : null;
  });

  correction = computed(() => this.correctionsData().find(c =>
    c.frequency === this.cycle().frequency && c.period_start === this.cycle().start) ?? null);

  usualIncome = computed(() =>
    toCents(this.incomeSources.incomeSources().reduce((sum, s) => sum + incomeInCycle(s, this.cycle()), 0))
  );
  /** The even part, in this cycle, of what does not come from the main income */
  otherIncome = computed(() => {
    const main = this.main();
    return main ? toCents(this.usualIncome() - incomeInCycle(main, this.cycle())) : 0;
  });
  income = computed(() => this.correction()?.amount ?? this.usualIncome());

  /** Expenses of the user and the couple, including those with nothing to pay in this cycle */
  items = computed<PaycheckItem[]>(() => {
    const hasPartner = !!this.household.partner();
    const mine = this.expenses.expenses().map(e => this.toItem(e, true, hasPartner && this.household.isSharedExpense(e.id)));
    const theirs = hasPartner ? this.household.getPartnerSharedExpenses().map(e => this.toItem(e, false, true)) : [];
    return [...mine, ...theirs].sort((a, b) => b.mine - a.mine);
  });

  debtPayment = computed(() => monthlyToCycle(this.debts.totalMinimumPayment(), this.cycle()));

  /** The user's part of the whole month, debts included. Every tab uses this same total. */
  monthlyExpenses = computed(() => toCents(this.sum(i => i.monthly) + this.debts.totalMinimumPayment()));
  monthlyLeft = computed(() => Math.max(0, toCents(this.incomeSources.totalIncome() - this.monthlyExpenses())));

  /** The user's part of everything: their expenses, their share of the couple's and their debts */
  committed = computed(() => toCents(this.sum(i => i.mine) + this.debtPayment()));

  // ==================== Savings, set aside before showing what is left ====================

  /** Unfinished goals, also those without a monthly amount */
  goalSavings = computed<PaycheckSaving[]>(() => {
    const household = this.household.household();
    const hasPartner = !!this.household.partner();
    const ofCouple = household ? this.goals.householdGoals().filter(g => g.household_id === household.id) : [];
    return [
      ...this.goals.goals().map(goal => ({ goal, monthly: goal.monthly_target, shortTerm: false, shared: false })),
      ...this.shortTermGoals.goals().map(goal => ({ goal, monthly: goal.monthly_contribution, shortTerm: true, shared: false })),
      ...ofCouple.map(goal => ({ goal, monthly: goal.monthly_target, shortTerm: false, shared: hasPartner }))
    ]
      .filter(({ goal }) => goal.current_amount < goal.target_amount)
      .map(({ goal, monthly, shortTerm, shared }) => {
        const part = this.myPart(pendingMonthlySaving(goal, monthly), shared);
        return {
          id: goal.id,
          name: goal.name,
          shortTerm,
          shared,
          goalMonthly: monthly ?? 0,
          monthly: part,
          mine: monthlyToCycle(part, this.cycle())
        };
      })
      .sort((a, b) => b.monthly - a.monthly);
  });

  /** Savings the user wrote down as an expense, already inside `committed` */
  savedAsExpense = computed(() => {
    const names = this.goalSavings().map(s => s.name);
    return toCents(this.sum(i => isSavingExpense(i.expense.name, names) ? i.monthly : 0));
  });

  /** What the goals ask for in this cycle */
  savingsGoal = computed(() => {
    return toCents(monthlyToCycle(this.goalsPending() + this.emergencyMonthly(), this.cycle()));
  });

  /** What the goals ask for by month, without what is already an expense */
  private goalsPending = computed(() =>
    Math.max(0, this.goalSavings().reduce((sum, s) => sum + s.monthly, 0) - this.savedAsExpense())
  );

  /** What the goals take by month, never more than what is left */
  monthlySaving = computed(() => toCents(Math.min(
    this.monthlyLeft(), this.goalsPending()
  )));

  /** After the payments and the goals. The emergency fund takes its part from here. */
  monthlyUnassigned = computed(() => toCents(this.monthlyLeft() - this.monthlySaving()));

  /** The user's choice, or null if they have not chosen */
  emergencyPct = this.settings.emergencyMonthlyPct;
  /** What the fund needs to reach its last goal */
  emergencyMissing = computed(() => toCents(Math.max(0,
    Math.max(EMERGENCY_BASE_AMOUNT, EMERGENCY_LAST_MONTHS * this.monthlyExpenses()) - this.settings.emergencyCurrentSavings()
  )));
  emergencyFor = (pct: number) => toCents(Math.min(this.emergencyMissing(), this.monthlyUnassigned() * pct / 100));
  emergencyMonthly = computed(() => this.emergencyFor(this.emergencyPct() ?? 0));

  /** Everything that is set aside: the goals and the emergency fund */
  savings = computed<PaycheckSaving[]>(() => {
    const monthly = this.emergencyMonthly();
    if (!this.emergencyPct() || !this.emergencyMissing()) return this.goalSavings();
    return [...this.goalSavings(), {
      id: 'emergencia',
      name: 'Fondo de emergencia',
      shortTerm: false,
      emergency: true,
      shared: false,
      goalMonthly: monthly,
      monthly,
      mine: monthlyToCycle(monthly, this.cycle())
    }];
  });

  private afterPayments = computed(() => toCents(this.income() - this.committed()));

  /** What the payments leave room for: savings never make the figure negative */
  savingsSetAside = computed(() => Math.min(this.savingsGoal(), Math.max(0, this.afterPayments())));

  /** Negative when what has to be paid is more than what came in */
  free = computed(() => toCents(this.afterPayments() - this.savingsSetAside()));

  savesSomething = computed(() => this.savedAsExpense() > 0 || this.savings().some(s => s.monthly > 0));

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

  private myPart(amount: number, shared: boolean): number {
    return shared
      ? this.household.calculateMyShare(amount, this.incomeSources.totalIncome(), this.household.getPartnerIncome())
      : amount;
  }

  private toItem(expense: Expense, own: boolean, shared: boolean): PaycheckItem {
    return {
      expense,
      own,
      shared,
      monthly: this.myPart(expense.amount, shared),
      mine: this.myPart(expenseInCycle(expense, this.cycle()), shared),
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
      this.goals.loadGoals(),
      this.shortTermGoals.loadGoals(),
      this.settings.loadSettings(),
      this.loadHousehold(),
      this.loadRecords()
    ]);
  }

  /** The household and the couple's goals */
  async loadHousehold(): Promise<void> {
    await this.household.loadHousehold();
    await this.loadHouseholdGoals();
  }

  async loadHouseholdGoals(): Promise<void> {
    const household = this.household.household();
    if (household) await this.goals.loadHouseholdGoals(household.id);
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
        .eq('month', this.month()),
      this.history.load()
    ]);

    if (corrections.data) this.correctionsData.set(corrections.data);
    if (transfers.data) this.transfersData.set(transfers.data);
    this.recordsLoaded.set(!corrections.error && !transfers.error);
  }

  // ==================== Save ====================

  /** Changes what a goal sets aside every month. Zero stops setting aside. */
  setMonthlySaving(saving: PaycheckSaving, amount: number): Promise<{ error: Error | null }> {
    return saving.shortTerm
      ? this.shortTermGoals.updateGoal(saving.id, { monthly_contribution: amount })
      : this.goals.updateGoal(saving.id, { monthly_target: amount || null });
  }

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
