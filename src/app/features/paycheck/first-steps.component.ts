import { Component, computed, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ExpenseService } from '../../core/services/expense.service';
import { IncomeSourceService } from '../../core/services/income-source.service';
import { IncomeFrequency } from '../../models';
import { AmountInputDirective } from '../../shared/directives/amount-input.directive';
import { CurrencyMxnPipe } from '../../shared/pipes/currency-mxn.pipe';
import { QuickExpenseComponent } from './quick-expense.component';

/** Three questions that give someone who just arrived their first closing. */
@Component({
  selector: 'app-first-steps',
  standalone: true,
  imports: [FormsModule, AmountInputDirective, CurrencyMxnPipe, QuickExpenseComponent],
  template: `
    <section class="page-card">
      <p class="step">Pregunta {{ step() }} de 3</p>

      @if (step() === 1) {
        <h2 #title tabindex="-1">¿Cada cuándo te pagan?</h2>
        <div class="choices">
          @for (f of frequencies; track f.value) {
            <button type="button" class="choice" (click)="choose(f.value)">{{ f.label }}</button>
          }
        </div>
        <button type="button" class="text-btn" (click)="skipped.emit()">Ahora no</button>
      }

      @if (step() === 2) {
        <form (ngSubmit)="saveIncome()">
          <h2 #title tabindex="-1" id="income-question">{{ incomeQuestion() }}</h2>
          <p class="card-note">Lo que llega a tu cuenta, ya sin impuestos. Si varía, pon lo normal.</p>
          <div class="field">
            <input appAmountInput name="income" aria-labelledby="income-question" [(ngModel)]="income" />
          </div>
          @if (message()) {
            <p class="form-error" role="alert">{{ message() }}</p>
          }
          <button type="submit" class="primary-btn" [disabled]="saving()">Seguir</button>
          <button type="button" class="text-btn" (click)="step.set(1)">Atrás</button>
        </form>
      }

      @if (step() === 3) {
        <h2 #title tabindex="-1">¿Qué pagas cada mes?</h2>
        <p class="card-note">Empieza con los dos o tres más grandes. Después puedes agregar más.</p>
        @if (expenses.expenses().length) {
          <ul aria-label="Gastos agregados">
            @for (e of expenses.expenses(); track e.id) {
              <li><span>{{ e.name }}</span><strong>{{ e.amount | currencyMxn }}</strong></li>
            }
          </ul>
        }
        <app-quick-expense />
        <button type="button" class="primary-btn" (click)="finished.emit()">Ver mi quincena</button>
      }
    </section>
  `,
  styles: [`
    .step {
      margin: 0 0 4px;
      font-size: 0.8125rem;
      font-weight: 600;
      color: var(--accent-strong);
    }

    h2 {
      margin: 0;
      font-size: 1.375rem;
      font-weight: 700;
      outline: none;
    }

    .choices {
      display: grid;
      gap: 10px;
      margin-top: 16px;
    }

    .choice {
      min-height: 56px;
      padding: 0 16px;
      border: 1px solid #d1d5db;
      border-radius: 12px;
      background: white;
      color: #1f2937;
      font-family: inherit;
      font-size: 1rem;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
    }

    ul {
      margin: 12px 0 0;
      padding: 0;
      list-style: none;
    }

    li {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 0;
      border-bottom: 1px solid #e5e7eb;
      font-size: 0.875rem;
    }

    li span {
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `],
  styleUrl: './paycheck-form.scss'
})
export class FirstStepsComponent {
  expenses = inject(ExpenseService);
  private incomeSources = inject(IncomeSourceService);

  skipped = output<void>();
  finished = output<void>();

  private title = viewChild<ElementRef<HTMLElement>>('title');

  step = signal<1 | 2 | 3>(1);
  frequency = signal<IncomeFrequency>('biweekly');
  income = 0;
  saving = signal(false);
  message = signal('');

  frequencies: { value: IncomeFrequency; label: string }[] = [
    { value: 'biweekly', label: 'Cada quincena' },
    { value: 'weekly', label: 'Cada semana' },
    { value: 'monthly', label: 'Una vez al mes' }
  ];

  incomeQuestion = computed(() => {
    const unit: Partial<Record<IncomeFrequency, string>> = { biweekly: 'cada quincena', weekly: 'cada semana', monthly: 'cada mes' };
    return `¿Cuánto te llega ${unit[this.frequency()]}?`;
  });

  choose(frequency: IncomeFrequency): void {
    this.frequency.set(frequency);
    this.go(2);
  }

  async saveIncome(): Promise<void> {
    if (this.saving()) return;
    if (!(this.income > 0)) {
      this.message.set('Escribe cuánto te llega.');
      return;
    }

    this.saving.set(true);
    this.message.set('');
    const { error } = await this.incomeSources.addIncomeSource({
      name: 'Sueldo',
      amount: this.income,
      frequency: this.frequency()
    });
    this.saving.set(false);
    if (error) {
      this.message.set('No se pudo guardar. Revisa tu conexión e intenta de nuevo.');
      return;
    }
    this.go(3);
  }

  /** Moves the focus to the new question, so a screen reader announces it. */
  private go(step: 2 | 3): void {
    this.step.set(step);
    setTimeout(() => this.title()?.nativeElement.focus());
  }
}
