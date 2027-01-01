import { Component, computed, ElementRef, inject, input, OnInit, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IncomeSourceService } from '../../core/services/income-source.service';
import { IncomeFrequency, IncomeSource, PaySchedule } from '../../models';
import { AmountInputDirective } from '../../shared/directives/amount-input.directive';

type Kind = 'same' | 'two' | 'varies';

/** How often and how much the user gets paid. They answer it once. */
@Component({
  selector: 'app-pay-schedule',
  standalone: true,
  imports: [FormsModule, AmountInputDirective],
  template: `
    @if (!frequencyChosen()) {
      @if (!source()) {
        <p class="step">Pregunta 1 de 3</p>
      }
      <h2 #title tabindex="-1">¿Cada cuándo te pagan?</h2>
      <div class="choices">
        @for (f of frequencies; track f.value) {
          <button type="button" class="choice" [class.active]="source() && frequency() === f.value" (click)="choose(f.value)">{{ f.label }}</button>
        }
      </div>
      <button type="button" class="text-btn" (click)="cancelled.emit()">{{ source() ? 'Cancelar' : 'Ahora no' }}</button>
    } @else {
      <form (ngSubmit)="save()">
        @if (!source()) {
          <p class="step">Pregunta 2 de 3</p>
        }
        <h2 #title tabindex="-1" id="amount-question">¿Cuánto te pagan {{ unit() }}?</h2>
        <p class="card-note">Lo que llega a tu cuenta, ya sin impuestos. Lo guardas una sola vez.</p>

        <div class="choices kinds" role="group" aria-label="¿Cobras lo mismo en cada pago?">
          @for (k of kinds(); track k.value) {
            <button type="button" class="chip" [class.active]="kind() === k.value" [attr.aria-pressed]="kind() === k.value" (click)="kind.set(k.value)">{{ k.label }}</button>
          }
        </div>

        @if (kind() === 'two') {
          <label class="field"><span>El pago del día 15</span><input appAmountInput name="amount" [(ngModel)]="amount" /></label>
          <label class="field"><span>El pago de fin de mes</span><input appAmountInput name="monthEnd" [(ngModel)]="monthEndAmount" /></label>
        } @else {
          <label class="field">
            <span>{{ kind() === 'varies' ? 'Lo mínimo que sueles cobrar' : 'Monto de cada pago' }}</span>
            <input appAmountInput name="amount" [(ngModel)]="amount" />
          </label>
          @if (kind() === 'varies') {
            <p class="card-note">Calculamos con el mínimo para que no te falte. Si un pago es mayor, puedes corregirlo.</p>
          }
        }

        @if (frequency() === 'weekly') {
          <p class="field-label" id="weekday">¿Qué día te pagan?</p>
          <div class="chips" role="group" aria-labelledby="weekday">
            @for (d of weekdays; track d.value) {
              <button type="button" class="chip" [class.active]="weekday() === d.value" [attr.aria-pressed]="weekday() === d.value" (click)="weekday.set(d.value)">{{ d.label }}</button>
            }
          </div>
        }

        @if (message()) {
          <p class="form-error" role="alert">{{ message() }}</p>
        }
        <button type="submit" class="primary-btn" [disabled]="saving()">{{ source() ? 'Guardar' : 'Seguir' }}</button>
        <button type="button" class="text-btn" (click)="frequencyChosen.set(false)">Atrás</button>
      </form>
    }
  `,
  styleUrl: './paycheck-form.scss'
})
export class PayScheduleComponent implements OnInit {
  private incomeSources = inject(IncomeSourceService);

  /** The income to change. Without one, it adds the first. */
  source = input<IncomeSource | null>(null);
  saved = output<void>();
  cancelled = output<void>();

  private title = viewChild<ElementRef<HTMLElement>>('title');

  frequencyChosen = signal(false);
  frequency = signal<IncomeFrequency>('biweekly');
  kind = signal<Kind>('same');
  weekday = signal(5);
  amount = 0;
  monthEndAmount = 0;
  saving = signal(false);
  message = signal('');

  frequencies: { value: IncomeFrequency; label: string }[] = [
    { value: 'weekly', label: 'Cada semana' },
    { value: 'biweekly', label: 'Cada quincena' },
    { value: 'monthly', label: 'Una vez al mes' }
  ];

  weekdays = [
    { value: 1, label: 'Lunes' },
    { value: 2, label: 'Martes' },
    { value: 3, label: 'Miércoles' },
    { value: 4, label: 'Jueves' },
    { value: 5, label: 'Viernes' },
    { value: 6, label: 'Sábado' },
    { value: 0, label: 'Domingo' }
  ];

  unit = computed(() => ({ weekly: 'cada semana', biweekly: 'cada quincena', monthly: 'al mes', annual: 'al año' })[this.frequency()]);

  kinds = computed<{ value: Kind; label: string }[]>(() => [
    { value: 'same', label: 'Siempre lo mismo' },
    ...(this.frequency() === 'biweekly' ? [{ value: 'two' as Kind, label: 'Dos montos distintos' }] : []),
    { value: 'varies', label: 'Cambia cada vez' }
  ]);

  ngOnInit(): void {
    const source = this.source();
    if (!source) return;
    this.frequency.set(source.frequency);
    this.amount = source.amount;
    this.monthEndAmount = source.month_end_amount ?? 0;
    this.weekday.set(source.pay_weekday ?? 5);
    this.kind.set(source.is_variable ? 'varies' : source.month_end_amount != null ? 'two' : 'same');
  }

  choose(frequency: IncomeFrequency): void {
    // A monthly amount is not a weekly one: it has to be written again.
    if (frequency !== this.frequency()) this.amount = this.monthEndAmount = 0;
    this.frequency.set(frequency);
    if (this.kind() === 'two' && frequency !== 'biweekly') this.kind.set('same');
    this.frequencyChosen.set(true);
    // Moves the focus to the new question, so a screen reader announces it.
    setTimeout(() => this.title()?.nativeElement.focus());
  }

  async save(): Promise<void> {
    if (this.saving()) return;
    const two = this.kind() === 'two';
    if (!(this.amount > 0) || (two && !(this.monthEndAmount > 0))) {
      this.message.set(two ? 'Escribe los dos montos.' : 'Escribe cuánto te pagan.');
      return;
    }

    this.saving.set(true);
    this.message.set('');
    const schedule: PaySchedule = {
      amount: this.amount,
      frequency: this.frequency(),
      month_end_amount: two ? this.monthEndAmount : null,
      is_variable: this.kind() === 'varies',
      pay_weekday: this.weekday()
    };
    const source = this.source();
    const { error } = source
      ? await this.incomeSources.updateIncomeSource(source.id, schedule)
      : await this.incomeSources.addIncomeSource({ name: 'Sueldo', ...schedule });
    this.saving.set(false);

    if (error) this.message.set('No se pudo guardar. Revisa tu conexión e intenta de nuevo.');
    else this.saved.emit();
  }
}
