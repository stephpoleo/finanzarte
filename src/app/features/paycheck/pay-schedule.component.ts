import { Component, computed, ElementRef, inject, input, OnInit, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IncomeSourceService } from '../../core/services/income-source.service';
import { IncomeFrequency, IncomeSource, PaySchedule } from '../../models';
import { AmountInputDirective } from '../../shared/directives/amount-input.directive';
import { CurrencyMxnPipe } from '../../shared/pipes/currency-mxn.pipe';
import { isComplete, Payslip, PayslipError, PayslipResult, toPaySchedule } from './payslip';
import { readPayslips } from './payslip-reader';

type Kind = 'same' | 'two' | 'varies';

/** How often and how much the user gets paid. They answer it once, or a payslip does. */
@Component({
  selector: 'app-pay-schedule',
  standalone: true,
  imports: [FormsModule, AmountInputDirective, CurrencyMxnPipe],
  template: `
    @if (confirming()) {
      <p class="step">Leímos tu recibo</p>
      <h2 #title tabindex="-1">
        @if (kind() === 'two') {
          Cobras {{ amount | currencyMxn }} el día 15 y {{ monthEndAmount | currencyMxn }} a fin de mes, ¿es correcto?
        } @else {
          Cobras {{ kind() === 'varies' ? 'al menos ' : '' }}{{ amount | currencyMxn }} {{ unit() }}{{ frequency() === 'weekly' ? ', el ' + weekdayName() : '' }}, ¿es correcto?
        }
      </h2>
      @if (kind() === 'varies') {
        <p class="card-note">Tus recibos traen montos distintos. Calculamos con el menor para que no te falte.</p>
      }
      @for (note of notes(); track note) {
        <p class="card-note">{{ note }}</p>
      }
      @if (message()) {
        <p class="form-error" role="alert">{{ message() }}</p>
      }
      <button type="button" class="primary-btn" [disabled]="saving() || reading()" (click)="save()">Sí, es correcto</button>
      <button type="button" class="text-btn" [disabled]="saving() || reading()" (click)="correct()">Corregir</button>
      @if (canAddOther()) {
        <p class="other-note" id="other-note">¿La otra quincena te pagan distinto? Agrega también ese recibo. Es opcional.</p>
        <input #other type="file" hidden multiple [accept]="accept" (change)="readFiles(other, true)" />
        <button type="button" class="secondary-btn other-btn" aria-describedby="other-note" [disabled]="saving() || reading()" (click)="other.click()">{{ reading() ? 'Leyendo…' : 'Agregar el otro recibo' }}</button>
      }
    } @else if (!frequencyChosen()) {
      @if (guided()) {
        <p class="step">Pregunta 1 de 3</p>
      }
      @if (payslipAmount()) {
        <h2 #title tabindex="-1" id="frequency-question">¿Cada cuándo te pagan?</h2>
        <p class="card-note" role="status">Leímos que cobras {{ amount | currencyMxn }}. Solo falta este dato.</p>
      } @else {
        <h2 #title tabindex="-1">¿Cómo te pagan?</h2>
        @if (source(); as now) {
          <p class="current">{{ now.name }}, hoy: <strong>{{ now.is_variable ? 'al menos ' : '' }}{{ now.amount | currencyMxn }}{{ now.frequency === 'biweekly' && now.month_end_amount != null ? ' y ' + (now.month_end_amount | currencyMxn) : '' }}</strong> {{ unit() }}</p>
        }
        <p class="card-note" id="payslip-note">Sube tu recibo de nómina (XML o PDF) y de ahí sacamos cada cuándo y cuánto cobras. Se lee en tu teléfono y no lo guardamos.</p>
        <input #file type="file" hidden multiple [accept]="accept" (change)="readFiles(file)" />
        <button type="button" class="primary-btn" aria-describedby="payslip-note" [disabled]="reading()" (click)="file.click()">{{ reading() ? 'Leyendo…' : 'Usar mi recibo de nómina' }}</button>
        @if (message()) {
          <p class="form-error" role="alert">{{ message() }}</p>
        }
        <p class="card-note">Con uno basta. Si cobras distinto en cada pago, elige dos o más a la vez.</p>
        <h3 class="by-hand" id="frequency-question">O sin recibo: ¿Cada cuándo te pagan?</h3>
      }
      <div class="choices" role="group" aria-labelledby="frequency-question">
        @for (f of frequencies; track f.value) {
          <button type="button" class="choice" [class.active]="source() && frequency() === f.value" (click)="choose(f.value)">{{ f.label }}</button>
        }
      </div>
      <button type="button" class="text-btn" (click)="cancelled.emit()">{{ guided() ? 'Ahora no' : 'Cancelar' }}</button>
    } @else {
      <form (ngSubmit)="save()">
        @if (guided()) {
          <p class="step">Pregunta 2 de 3</p>
        }
        <h2 #title tabindex="-1" id="amount-question">¿Cuánto te pagan {{ unit() }}?</h2>
        <p class="card-note">Lo que llega a tu cuenta, ya sin impuestos. Lo guardas una sola vez.</p>
        @if (missing()) {
          <p class="card-note" role="status">{{ missing() }}</p>
        }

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

        @if (!guided()) {
          <label class="field"><span>Nombre de este ingreso</span><input type="text" name="name" maxlength="100" [(ngModel)]="name" /></label>
        }

        @if (message()) {
          <p class="form-error" role="alert">{{ message() }}</p>
        }
        <button type="submit" class="primary-btn" [disabled]="saving()">{{ guided() ? 'Seguir' : 'Guardar' }}</button>
        <button type="button" class="text-btn" (click)="back()">Atrás</button>
      </form>
    }
  `,
  styles: [`
    :host {
      display: block;
    }

    .other-note {
      margin: 16px 0 0;
      padding-top: 16px;
      border-top: 1px solid #e5e7eb;
      font-size: 0.875rem;
      line-height: 1.4;
      color: #374151;
    }

    .other-btn {
      margin-top: 10px;
    }

    .current {
      margin: 8px 0 0;
      font-size: 0.9375rem;
      line-height: 1.4;
      color: #1f2937;
      overflow-wrap: anywhere;
    }

    .by-hand {
      margin: 20px 0 0;
      padding-top: 16px;
      border-top: 1px solid #e5e7eb;
      font-size: 1rem;
      font-weight: 600;
      color: #1f2937;
    }
  `],
  styleUrl: './paycheck-form.scss'
})
export class PayScheduleComponent implements OnInit {
  private incomeSources = inject(IncomeSourceService);

  /** The income to change. Without one, it adds the first. */
  source = input<IncomeSource | null>(null);
  saved = output<void>();
  cancelled = output<void>();
  /** Part of the three questions of who starts */
  guided = input(false);
  /** Already written in the start page */
  suggestedName = input('');

  private title = viewChild<ElementRef<HTMLElement>>('title');

  frequencyChosen = signal(false);
  frequency = signal<IncomeFrequency>('biweekly');
  kind = signal<Kind>('same');
  weekday = signal(5);
  amount = 0;
  monthEndAmount = 0;
  name = '';
  saving = signal(false);
  message = signal('');

  reading = signal(false);
  /** Everything was in the payslip, and the user only has to say yes */
  confirming = signal(false);
  /** The payslip said how much but not how often */
  payslipAmount = signal(false);
  /** What the payslip did not say, to ask only for that */
  missing = signal('');
  notes = signal<string[]>([]);
  /** What was read so far, only while this form is open */
  private payslips = signal<Payslip[]>([]);
  accept = '.xml,.pdf,text/xml,application/xml,application/pdf';

  /** With one payslip of a quincena, the other payment of the month may differ */
  canAddOther = computed(() => this.frequency() === 'biweekly' && this.payslips().length === 1);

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

  weekdayName = computed(() => this.weekdays.find(d => d.value === this.weekday())?.label.toLowerCase());

  kinds = computed<{ value: Kind; label: string }[]>(() => [
    { value: 'same', label: 'Siempre lo mismo' },
    ...(this.frequency() === 'biweekly' ? [{ value: 'two' as Kind, label: 'Dos montos distintos' }] : []),
    { value: 'varies', label: 'Cambia cada vez' }
  ]);

  ngOnInit(): void {
    const source = this.source();
    this.name = this.suggestedName() || source?.name || 'Sueldo';
    if (!source) return;
    this.frequency.set(source.frequency);
    this.amount = source.amount;
    this.monthEndAmount = source.month_end_amount ?? 0;
    this.weekday.set(source.pay_weekday ?? 5);
    this.kind.set(source.is_variable ? 'varies' : source.month_end_amount != null ? 'two' : 'same');
  }

  choose(frequency: IncomeFrequency): void {
    // A monthly amount is not a weekly one: it has to be written again.
    if (frequency !== this.frequency() && !this.payslipAmount()) this.amount = this.monthEndAmount = 0;
    this.payslipAmount.set(false);
    this.message.set('');
    this.frequency.set(frequency);
    if (this.kind() === 'two' && frequency !== 'biweekly') this.kind.set('same');
    this.frequencyChosen.set(true);
    this.focusTitle();
  }

  back(): void {
    this.frequencyChosen.set(false);
    this.missing.set('');
    this.message.set('');
    this.focusTitle();
  }

  async readFiles(input: HTMLInputElement, addToRead = false): Promise<void> {
    const files = Array.from(input.files ?? []);
    input.value = ''; // so the same file can be chosen again
    if (!files.length || this.reading()) return;
    this.reading.set(true);
    this.message.set('');
    try {
      const read = await readPayslips(files);
      if (addToRead) this.checkOther(read);
      const all = addToRead ? [...this.payslips(), ...read] : read;
      const schedule = toPaySchedule(all);
      this.payslips.set(all);
      this.fill(schedule);
    } catch (error) {
      this.message.set(error instanceof PayslipError ? error.message : 'No pudimos leer este archivo. Prueba con otro o escribe los datos a mano.');
    }
    this.reading.set(false);
  }

  /** What was already understood stays as it is if the other payslip does not help. */
  private checkOther(read: Payslip[]): void {
    const [first] = this.payslips();
    if (read.some(p => p.extraordinary)) throw new PayslipError('Ese recibo es de un pago extraordinario, como aguinaldo. Elige el de la otra quincena.');
    if (read.some(p => p.amount === null)) throw new PayslipError('No encontramos el monto en ese recibo. Prueba con su XML o toca "Corregir" para escribirlo.');
    if (read.some(p => p.payDate && p.payDate === first.payDate)) throw new PayslipError('Ese recibo es del mismo pago. Elige el de la otra quincena.');
  }

  /** Nothing is saved until the user confirms. */
  private fill(read: PayslipResult): void {
    this.amount = read.amount ?? 0;
    this.monthEndAmount = read.monthEndAmount ?? 0;
    this.kind.set(read.varies ? 'varies' : read.monthEndAmount !== null ? 'two' : 'same');
    this.notes.set(read.notes);
    this.weekday.set(read.weekday ?? this.source()?.pay_weekday ?? 5);
    if (read.frequency) this.frequency.set(read.frequency);

    if (isComplete(read)) {
      this.confirming.set(true);
    } else if (read.frequency) {
      this.missing.set(read.amount === null
        ? `De tu recibo leímos que cobras ${this.unit()}, pero no encontramos el monto. Escribe lo que llegó a tu cuenta.`
        : 'Leímos el monto de tu recibo. Solo falta el día.');
      this.frequencyChosen.set(true);
    } else {
      this.payslipAmount.set(true);
    }
    this.focusTitle();
  }

  correct(): void {
    this.confirming.set(false);
    this.message.set('');
    this.frequencyChosen.set(true);
    this.focusTitle();
  }

  /** Moves the focus to the new question, so a screen reader announces it. */
  private focusTitle(): void {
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
      ? await this.incomeSources.updateIncomeSource(source.id, { ...schedule, name: this.name.trim() || source.name })
      : await this.incomeSources.addIncomeSource({ name: this.name.trim() || 'Sueldo', ...schedule });
    this.saving.set(false);

    if (error) this.message.set('No se pudo guardar. Revisa tu conexión e intenta de nuevo.');
    else this.saved.emit();
  }
}
