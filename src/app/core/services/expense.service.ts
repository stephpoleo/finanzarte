import { Injectable, signal, computed } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { EnvironmentService } from './environment.service';
import { AnalyticsService } from './analytics.service';
import { Expense, ExpenseType, ExpenseCategory, PayPeriod } from '../../models';
import { MOCK_EXPENSES } from '../../data/mock-data';

@Injectable({
  providedIn: 'root'
})
export class ExpenseService {
  private expensesData = signal<Expense[]>([]);

  expenses = computed(() => this.expensesData());

  /** False until a load succeeds: an empty list may just be a failed one. */
  loaded = signal(false);

  fixedExpenses = computed(() =>
    this.expensesData().filter(e => e.type === 'fixed')
  );

  variableExpenses = computed(() =>
    this.expensesData().filter(e => e.type === 'variable')
  );

  totalExpenses = computed(() =>
    this.expensesData().reduce((sum, e) => sum + e.amount, 0)
  );

  totalFixedExpenses = computed(() =>
    this.fixedExpenses().reduce((sum, e) => sum + e.amount, 0)
  );

  totalVariableExpenses = computed(() =>
    this.variableExpenses().reduce((sum, e) => sum + e.amount, 0)
  );

  constructor(
    private supabase: SupabaseService,
    private env: EnvironmentService,
    private analytics: AnalyticsService
  ) {
    if (this.env.isDevMode) {
      this.expensesData.set([...MOCK_EXPENSES]);
      this.loaded.set(true);
    }
  }

  async loadExpenses(): Promise<Expense[]> {
    const access = this.env.checkAccess();

    if (access.mode === 'dev') {
      return this.expensesData();
    }

    if (access.mode === 'error') {
      console.error('Error loading expenses:', access.error.message);
      return [];
    }

    const { data, error } = await this.supabase.client
      .from('expenses')
      .select('*')
      .eq('user_id', access.userId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error loading expenses:', error);
      this.loaded.set(false);
      return [];
    }

    this.expensesData.set(data || []);
    this.loaded.set(true);
    return data || [];
  }

  async addExpense(expense: {
    name: string;
    amount: number;
    type: ExpenseType;
    category: ExpenseCategory;
    pay_period?: PayPeriod;
  }): Promise<{ data: Expense | null; error: Error | null }> {
    const access = this.env.checkAccess();
    const now = new Date().toISOString();

    if (access.mode === 'dev') {
      const newExpense: Expense = {
        id: Date.now().toString(),
        user_id: access.userId,
        name: expense.name,
        amount: expense.amount,
        type: expense.type,
        category: expense.category,
        pay_period: expense.pay_period,
        created_at: now,
        updated_at: now
      };
      this.expensesData.update(expenses => [newExpense, ...expenses]);
      return { data: newExpense, error: null };
    }

    if (access.mode === 'error') {
      return { data: null, error: access.error };
    }

    const { data, error } = await this.supabase.client
      .from('expenses')
      .insert({
        user_id: access.userId,
        name: expense.name,
        amount: expense.amount,
        type: expense.type,
        category: expense.category,
        ...(expense.pay_period ? { pay_period: expense.pay_period } : {})
      })
      .select()
      .single();

    if (!error && data) {
      this.expensesData.update(expenses => [data, ...expenses]);
      void this.trackIfFirst(access.userId);
    }

    return {
      data,
      error: error ? new Error(error.message) : null
    };
  }

  /** Asks the database: the list in memory may not be loaded when adding an expense. */
  private async trackIfFirst(userId: string): Promise<void> {
    const { data } = await this.supabase.client
      .from('expenses')
      .select('id')
      .eq('user_id', userId)
      .limit(2);

    if (data?.length === 1) this.analytics.track('primer_gasto', userId);
  }

  async updateExpense(
    id: string,
    updates: Partial<Omit<Expense, 'id' | 'user_id' | 'created_at'>>
  ): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();

    if (access.mode === 'dev') {
      this.expensesData.update(expenses =>
        expenses.map(e => e.id === id ? { ...e, ...updates } : e)
      );
      return { error: null };
    }

    if (access.mode === 'error') {
      return { error: access.error };
    }

    const { error } = await this.supabase.client
      .from('expenses')
      .update(updates)
      .eq('id', id);

    if (!error) {
      this.expensesData.update(expenses =>
        expenses.map(e => e.id === id ? { ...e, ...updates } : e)
      );
    }

    return { error: error ? new Error(error.message) : null };
  }

  async deleteExpense(id: string): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();

    if (access.mode === 'dev') {
      this.expensesData.update(expenses =>
        expenses.filter(e => e.id !== id)
      );
      return { error: null };
    }

    if (access.mode === 'error') {
      return { error: access.error };
    }

    const { error } = await this.supabase.client
      .from('expenses')
      .delete()
      .eq('id', id);

    if (!error) {
      this.expensesData.update(expenses =>
        expenses.filter(e => e.id !== id)
      );
    }

    return { error: error ? new Error(error.message) : null };
  }

  clearExpenses(): void {
    if (this.env.isDevMode) {
      this.expensesData.set([...MOCK_EXPENSES]);
    } else {
      this.expensesData.set([]);
    }
  }
}
