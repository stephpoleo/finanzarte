import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { trashOutline } from 'ionicons/icons';
import { PayHistoryService } from '../../core/services/pay-history.service';
import { averagePay, countedRecords, IncomeSource, Payment, PayRecord, toDateKey } from '../../models';
import { ConfirmDeleteService } from '../../shared/confirm-delete.service';
import { AmountInputDirective } from '../../shared/directives/amount-input.directive';
import { CurrencyMxnPipe } from '../../shared/pipes/currency-mxn.pipe';

const SHOWN = 6;

/** The payments the user confirmed, and what they get on average. */
@Component({
  selector: 'app-pay-history',
  standalone: true,
  imports: [FormsModule, IonIcon, AmountInputDirective, CurrencyMxnPipe],
  template: `
    <h2 id="history-title">Tus pagos</h2>
    @if (!history.loaded()) {
      <p class="card-note" role="alert">No pudimos cargar tus pagos guardados. Revisa tu conexión y vuelve a abrir esta pantalla.</p>
    } @else {
      @if (average(); as avg) {
        <p class="average">En promedio ganas <strong>{{ avg.amount | currencyMxn }}</strong> {{ unit() }}.</p>
        <p class="card-note">Con tus últimos {{ avg.count }} pagos. Para tus cuentas usamos el menor de los más recientes{{ source().frequency === 'biweekly' ? ', comparando los del 15 entre sí y los de fin de mes entre sí' : '' }}, para que no te falte.</p>
      } @else if (records().length) {
        <p class="card-note">Con dos pagos o más te decimos cuánto ganas en promedio.</p>
      } @else {
        <p class="card-note">Aún no hay pagos guardados. Cada recibo que confirmes se suma aquí, y con más pagos el cálculo es más exacto.</p>
      }

      @if (records().length) {
        <ul aria-labelledby="history-title">
          @for (record of shown(); track record.id) {
            <li>
              <div class="pay-info">
                <span class="pay-date">{{ dateOf(record, 'short') }}</span>
                @if (!counts(record)) {
                  <span class="pay-old">Ya no cuenta: cambiaste cómo cobras</span>
                }
              </div>
              <span class="pay-amount">{{ record.amount | currencyMxn }}</span>
              <button type="button" class="row-action danger" [attr.aria-label]="'Borrar el pago del ' + dateOf(record)" (click)="remove(record)">
                <ion-icon aria-hidden="true" name="trash-outline"></ion-icon>
              </button>
            </li>
          }
        </ul>
        @if (records().length > limit) {
          <button type="button" class="text-btn" [attr.aria-expanded]="showAll()" (click)="showAll.set(!showAll())">{{ showAll() ? 'Ver menos' : 'Ver los ' + records().length + ' pagos' }}</button>
        }
        <p class="card-note">¿Te subieron el sueldo? Cámbialo a mano arriba y los pagos anteriores dejan de contar.</p>
      }

      @if (adding()) {
        <form (ngSubmit)="add()">
          <label class="field"><span>¿Qué día te pagaron?</span><input type="date" name="date" [max]="today" [(ngModel)]="date" /></label>
          <label class="field"><span>¿Cuánto llegó a tu cuenta?</span><input appAmountInput name="payment" [(ngModel)]="amount" /></label>
          @if (message()) {
            <p class="form-error" role="alert">{{ message() }}</p>
          }
          <button type="submit" class="secondary-btn">Revisar</button>
          <button type="button" class="text-btn" (click)="adding.set(false)">Cancelar</button>
        </form>
      } @else {
        <button type="button" class="secondary-btn" (click)="startAdding()">Agregar un pago sin recibo</button>
      }
      @if (records().length > 1) {
        <button type="button" class="text-btn" (click)="removeAll()">Borrar todos mis pagos</button>
      }
      <p class="card-note">Solo guardamos la fecha y el monto. Solo tú los ves.</p>
    }
  `,
  styles: [`
    :host {
      display: block;
    }

    h2 {
      margin: 0;
      font-size: 1rem;
      font-weight: 600;
    }

    .average {
      margin: 8px 0 0;
      font-size: 1.0625rem;
      line-height: 1.4;
      color: #1f2937;
    }

    ul {
      margin: 12px 0 0;
      padding: 0;
      list-style: none;
    }

    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: 4px 10px;
      padding: 6px 0;
      border-top: 1px solid #e5e7eb;
    }

    .pay-info {
      flex: 1 1 7rem;
    }

    .pay-date,
    .pay-old {
      display: block;
      font-size: 0.9375rem;
      color: #1f2937;
    }

    .pay-old {
      font-size: 0.8125rem;
      color: #4b5563;
    }

    .pay-amount {
      font-weight: 600;
      color: #1f2937;
    }
  `],
  styleUrl: './paycheck-form.scss'
})
export class PayHistoryComponent {
  history = inject(PayHistoryService);
  private confirmDelete = inject(ConfirmDeleteService);

  source = input.required<IncomeSource>();
  /** A payment written by hand, to confirm what changes with it */
  added = output<Payment>();

  limit = SHOWN;
  today = toDateKey(new Date());
  showAll = signal(false);
  adding = signal(false);
  message = signal('');
  date = '';
  amount = 0;

  records = computed(() => this.history.records().filter(r => r.income_source_id === this.source().id)
    .sort((a, b) => b.pay_date.localeCompare(a.pay_date)));
  shown = computed(() => this.showAll() ? this.records() : this.records().slice(0, SHOWN));
  private counted = computed(() => new Set(countedRecords(this.records(), this.source())));
  average = computed(() => {
    const { frequency } = this.source();
    return frequency === 'annual' ? null : averagePay(frequency, [...this.counted()]);
  });
  unit = computed(() => ({ weekly: 'por semana', biweekly: 'por quincena', monthly: 'al mes', annual: '' })[this.source().frequency]);

  constructor() {
    addIcons({ trashOutline });
  }

  counts(record: PayRecord): boolean {
    return this.counted().has(record);
  }

  dateOf(record: PayRecord, month: 'short' | 'long' = 'long'): string {
    return new Date(record.pay_date + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month, year: 'numeric' });
  }

  startAdding(): void {
    this.date = '';
    this.amount = 0;
    this.message.set('');
    this.adding.set(true);
  }

  add(): void {
    if (!this.date || this.date > this.today) {
      this.message.set('Elige el día en que te pagaron, hasta hoy.');
      return;
    }
    if (!(this.amount > 0)) {
      this.message.set('Escribe cuánto llegó a tu cuenta.');
      return;
    }
    this.adding.set(false);
    this.added.emit({ pay_date: this.date, amount: this.amount });
  }

  async remove(record: PayRecord): Promise<void> {
    await this.confirmDelete.ask({
      name: 'este pago',
      detail: this.counted().size > 1 && this.counts(record) ? 'Volvemos a calcular cuánto cobras con los demás.' : 'Cuánto cobras se queda como está.',
      action: () => this.history.remove([record], this.source())
    });
  }

  async removeAll(): Promise<void> {
    await this.confirmDelete.ask({
      name: 'todos tus pagos',
      detail: 'Se borran de tu cuenta. Cuánto cobras se queda como está.',
      action: () => this.history.remove(this.records(), this.source())
    });
  }
}
