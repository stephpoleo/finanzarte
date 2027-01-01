import { Component, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ExpenseService } from '../../core/services/expense.service';
import { ExpenseCategory, ExpenseType, PayPeriod } from '../../models';
import { AmountInputDirective } from '../../shared/directives/amount-input.directive';
import { PayPeriodPickerComponent } from './pay-period-picker.component';

interface Suggestion {
  name: string;
  category: ExpenseCategory;
  type: ExpenseType;
}

const SUGGESTIONS: Suggestion[] = [
  { name: 'Renta', category: 'rent', type: 'fixed' },
  { name: 'Luz', category: 'utilities', type: 'fixed' },
  { name: 'Internet', category: 'utilities', type: 'fixed' },
  { name: 'Despensa', category: 'food', type: 'variable' },
  { name: 'Transporte', category: 'transport', type: 'variable' }
];

/** Adds a monthly expense with only what the closing needs. */
@Component({
  selector: 'app-quick-expense',
  standalone: true,
  imports: [FormsModule, AmountInputDirective, PayPeriodPickerComponent],
  template: `
    <form (ngSubmit)="add()">
      <div class="chips" role="group" aria-label="Gastos comunes">
        @for (s of suggestions; track s.name) {
          <button type="button" class="chip" [class.active]="name === s.name" [attr.aria-pressed]="name === s.name" (click)="name = s.name">{{ s.name }}</button>
        }
      </div>

      <label class="field">
        <span>¿Qué es?</span>
        <input type="text" name="name" maxlength="80" autocomplete="off" placeholder="Ej.: Gimnasio" [(ngModel)]="name" />
      </label>
      <label class="field">
        <span>¿Cuánto es al mes?</span>
        <input appAmountInput name="amount" [(ngModel)]="amount" />
      </label>
      <p class="field-label" id="when">¿Cuándo lo pagas?</p>
      <app-pay-period-picker labelledBy="when" [value]="period()" (valueChange)="period.set($event)" />

      @if (message()) {
        <p class="form-error" role="alert">{{ message() }}</p>
      }
      <button type="submit" class="secondary-btn" [disabled]="saving()">Agregar gasto</button>
    </form>
  `,
  styleUrl: './paycheck-form.scss'
})
export class QuickExpenseComponent {
  private expenses = inject(ExpenseService);

  added = output<void>();

  suggestions = SUGGESTIONS;
  name = '';
  amount = 0;
  period = signal<PayPeriod>('both');
  saving = signal(false);
  message = signal('');

  async add(): Promise<void> {
    if (this.saving()) return;
    const name = this.name.trim();
    if (!name || !(this.amount > 0)) {
      this.message.set('Escribe qué es y cuánto pagas al mes.');
      return;
    }

    this.saving.set(true);
    this.message.set('');
    const known = SUGGESTIONS.find(s => s.name.toLowerCase() === name.toLowerCase());
    const { error } = await this.expenses.addExpense({
      name,
      amount: this.amount,
      type: known?.type ?? 'fixed',
      category: known?.category ?? 'other',
      pay_period: this.period()
    });
    this.saving.set(false);

    if (error) {
      this.message.set('No se pudo guardar. Revisa tu conexión e intenta de nuevo.');
      return;
    }
    this.name = '';
    this.amount = 0;
    this.period.set('both');
    this.added.emit();
  }
}
