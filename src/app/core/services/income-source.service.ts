import { Injectable, signal, computed } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { EnvironmentService } from './environment.service';
import { IncomeSource, IncomeFrequency, PaySchedule, toMonthlyAmount } from '../../models';
import { MOCK_INCOME_SOURCES } from '../../data/mock-data';

@Injectable({
  providedIn: 'root'
})
export class IncomeSourceService {
  private incomeSourcesData = signal<IncomeSource[]>([]);

  incomeSources = computed(() => this.incomeSourcesData());

  /** False until a load succeeds: an empty list may just be a failed one. */
  loaded = signal(false);

  totalIncome = computed(() =>
    this.incomeSourcesData().reduce((sum, s) => sum + toMonthlyAmount(s), 0)
  );

  constructor(
    private supabase: SupabaseService,
    private env: EnvironmentService
  ) {
    if (this.env.isDevMode) {
      this.incomeSourcesData.set([...MOCK_INCOME_SOURCES]);
      this.loaded.set(true);
    }
  }

  async loadIncomeSources(): Promise<IncomeSource[]> {
    const access = this.env.checkAccess();

    if (access.mode === 'dev') {
      return this.incomeSourcesData();
    }

    if (access.mode === 'error') {
      console.error('Error loading income sources:', access.error.message);
      return [];
    }

    const { data, error } = await this.supabase.client
      .from('income_sources')
      .select('*')
      .eq('user_id', access.userId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error loading income sources:', error);
      this.loaded.set(false);
      return [];
    }

    this.incomeSourcesData.set(data || []);
    this.loaded.set(true);
    return data || [];
  }

  async addIncomeSource(incomeSource: {
    name: string;
    amount: number;
    is_gross?: boolean;
    gross_amount?: number;
    frequency?: IncomeFrequency;
  } & Partial<PaySchedule>): Promise<{ data: IncomeSource | null; error: Error | null }> {
    const access = this.env.checkAccess();
    const { month_end_amount, is_variable, pay_weekday } = incomeSource;
    const schedule = { month_end_amount, is_variable, pay_weekday };
    const now = new Date().toISOString();

    if (access.mode === 'dev') {
      const newSource: IncomeSource = {
        id: Date.now().toString(),
        user_id: access.userId,
        name: incomeSource.name,
        amount: incomeSource.amount,
        is_gross: incomeSource.is_gross || false,
        gross_amount: incomeSource.gross_amount,
        frequency: incomeSource.frequency || 'monthly',
        ...schedule,
        created_at: now,
        updated_at: now
      };
      this.incomeSourcesData.update(sources => [newSource, ...sources]);
      return { data: newSource, error: null };
    }

    if (access.mode === 'error') {
      return { data: null, error: access.error };
    }

    const { data, error } = await this.supabase.client
      .from('income_sources')
      .insert({
        user_id: access.userId,
        name: incomeSource.name,
        amount: incomeSource.amount,
        is_gross: incomeSource.is_gross || false,
        gross_amount: incomeSource.gross_amount,
        frequency: incomeSource.frequency || 'monthly',
        ...schedule // what is undefined is not sent
      })
      .select()
      .single();

    if (!error && data) {
      this.incomeSourcesData.update(sources => [data, ...sources]);
    }

    return {
      data,
      error: error ? new Error(error.message) : null
    };
  }

  async updateIncomeSource(
    id: string,
    updates: Partial<Omit<IncomeSource, 'id' | 'user_id' | 'created_at'>>
  ): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();

    if (access.mode === 'dev') {
      this.incomeSourcesData.update(sources =>
        sources.map(s => s.id === id ? { ...s, ...updates } : s)
      );
      return { error: null };
    }

    if (access.mode === 'error') {
      return { error: access.error };
    }

    const { error } = await this.supabase.client
      .from('income_sources')
      .update(updates)
      .eq('id', id);

    if (!error) {
      this.incomeSourcesData.update(sources =>
        sources.map(s => s.id === id ? { ...s, ...updates } : s)
      );
    }

    return { error: error ? new Error(error.message) : null };
  }

  async deleteIncomeSource(id: string): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();

    if (access.mode === 'dev') {
      this.incomeSourcesData.update(sources =>
        sources.filter(s => s.id !== id)
      );
      return { error: null };
    }

    if (access.mode === 'error') {
      return { error: access.error };
    }

    const { error } = await this.supabase.client
      .from('income_sources')
      .delete()
      .eq('id', id);

    if (!error) {
      this.incomeSourcesData.update(sources =>
        sources.filter(s => s.id !== id)
      );
    }

    return { error: error ? new Error(error.message) : null };
  }

  clearIncomeSources(): void {
    if (this.env.isDevMode) {
      this.incomeSourcesData.set([...MOCK_INCOME_SOURCES]);
    } else {
      this.incomeSourcesData.set([]);
    }
  }
}
