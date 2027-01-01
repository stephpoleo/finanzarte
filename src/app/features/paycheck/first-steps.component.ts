import { Component, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { ExpenseService } from '../../core/services/expense.service';
import { CurrencyMxnPipe } from '../../shared/pipes/currency-mxn.pipe';
import { PayScheduleComponent } from './pay-schedule.component';
import { QuickExpenseComponent } from './quick-expense.component';

/** Three questions, once, and the app can tell what is left. */
@Component({
  selector: 'app-first-steps',
  standalone: true,
  imports: [CurrencyMxnPipe, PayScheduleComponent, QuickExpenseComponent],
  template: `
    <section class="page-card">
      @if (!hasIncome()) {
        <app-pay-schedule [guided]="true" (saved)="askExpenses()" (cancelled)="skipped.emit()" />
      } @else {
        <p class="step">Pregunta 3 de 3</p>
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
        <button type="button" class="primary-btn" [disabled]="finishing()" (click)="finish()">Ver cuánto me queda</button>
      }
    </section>
  `,
  styles: [`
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

  skipped = output<void>();
  finished = output<void>();

  private title = viewChild<ElementRef<HTMLElement>>('title');
  private quick = viewChild(QuickExpenseComponent);
  hasIncome = signal(false);
  finishing = signal(false);

  /** An expense written without touching "Agregar gasto" counts too: losing it would inflate what is left. */
  async finish(): Promise<void> {
    const quick = this.quick();
    if (quick?.hasDraft()) {
      this.finishing.set(true);
      await quick.add();
      this.finishing.set(false);
      if (quick.hasDraft()) return; // Not saved: its message says why
    }
    this.finished.emit();
  }

  askExpenses(): void {
    this.hasIncome.set(true);
    setTimeout(() => this.title()?.nativeElement.focus());
  }
}
