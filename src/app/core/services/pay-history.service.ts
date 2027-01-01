import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { EnvironmentService } from './environment.service';
import { IncomeSourceService } from './income-source.service';
import { countedRecords, IncomeSource, isSamePayment, PayFrequency, Payment, PayRecord, scheduleFromPayments } from '../../models';

/** The payments the user confirmed. Nobody else can see them, not even their partner. */
@Injectable({ providedIn: 'root' })
export class PayHistoryService {
  private supabase = inject(SupabaseService);
  private env = inject(EnvironmentService);
  private incomeSources = inject(IncomeSourceService);

  private data = signal<PayRecord[]>([]);
  records = this.data.asReadonly();
  /** False until a load succeeds: without the saved payments, a new one would be compared with nothing. */
  loaded = signal(this.env.isDevMode);

  async load(): Promise<void> {
    const access = this.env.checkAccess();
    if (access.mode !== 'prod') return;
    const { data, error } = await this.supabase.client.from('pay_records').select('*')
      .eq('user_id', access.userId).order('pay_date', { ascending: false }).limit(500);
    if (data) this.data.set(data);
    this.loaded.set(!error);
  }

  /** Saving the same payment again replaces it. */
  async save(sourceId: string, frequency: PayFrequency, payments: Payment[]): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();
    if (access.mode === 'error') return { error: access.error };

    const rows = payments.map(({ pay_date, amount }) => ({
      user_id: access.userId, income_source_id: sourceId, frequency, pay_date, amount
    }));
    let saved: PayRecord[] = rows.map(r => ({ id: `${sourceId} ${r.pay_date}`, ...r }));
    if (access.mode === 'prod') {
      const { data, error } = await this.supabase.client.from('pay_records')
        .upsert(rows, { onConflict: 'income_source_id,pay_date' }).select();
      if (error) return { error: new Error(error.message) };
      saved = data;
    }

    const ids = saved.map(r => r.id);
    const replaced = this.data().filter(r => r.income_source_id === sourceId && !ids.includes(r.id)
      && r.frequency === frequency && saved.some(s => isSamePayment(frequency, r, s)));
    this.data.update(list => [...saved, ...list.filter(r => !ids.includes(r.id))]);
    return replaced.length ? this.delete(replaced) : { error: null };
  }

  /** Forgets payments, and what the user gets is calculated again with the rest. */
  async remove(records: PayRecord[], source: IncomeSource): Promise<{ error: Error | null }> {
    const counted = countedRecords(this.data(), source);
    const { error } = await this.delete(records);
    if (error) return { error };

    const left = countedRecords(this.data(), source);
    if (!left.length || left.length === counted.length) return { error: null };
    return this.incomeSources.updateIncomeSource(source.id, scheduleFromPayments(left[0].frequency, left, source));
  }

  private async delete(records: PayRecord[]): Promise<{ error: Error | null }> {
    const ids = records.map(r => r.id);
    if (this.env.checkAccess().mode === 'prod') {
      const { error } = await this.supabase.client.from('pay_records').delete().in('id', ids);
      if (error) return { error: new Error(error.message) };
    }
    this.data.update(list => list.filter(r => !ids.includes(r.id)));
    return { error: null };
  }
}
