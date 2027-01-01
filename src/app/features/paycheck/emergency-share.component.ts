import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PaycheckService } from '../../core/services/paycheck.service';
import { UserSettingsService } from '../../core/services/user-settings.service';
import { CurrencyMxnPipe } from '../../shared/pipes/currency-mxn.pipe';

/** What part of what is left goes to the emergency fund. The user decides, and nothing is also an answer. */
@Component({
  selector: 'app-emergency-share',
  standalone: true,
  imports: [FormsModule, CurrencyMxnPipe],
  template: `
    @if (!paycheck.emergencyMissing()) {
      <p class="card-note">✓ Tu fondo llegó a su última meta. Ya no restamos nada.</p>
    } @else {
      <p class="card-note" id="emergency-question">
        @if (paycheck.monthlyUnassigned() > 0) {
          De lo que te queda al mes{{ paycheck.monthlySaving() > 0 ? ' después de tus metas' : '' }}, {{ paycheck.monthlyUnassigned() | currencyMxn }}, ¿qué parte va a tu fondo?
        } @else {
          Hoy no te queda dinero después de tus gastos y tus metas. Puedes elegir una parte de lo que te queda para cuando sí.
        }
      </p>
      <div class="chips" role="group" aria-labelledby="emergency-question">
        @for (option of options; track option) {
          <button type="button" class="chip" [class.active]="!typing() && pct() === option" [attr.aria-pressed]="!typing() && pct() === option"
            [disabled]="saving()" (click)="choose(option)">{{ option ? option + '%' : 'Nada' }}</button>
        }
        <button type="button" class="chip" [class.active]="typing() || isOther()" [attr.aria-pressed]="typing() || isOther()"
          [disabled]="saving()" (click)="typeOther()">{{ isOther() && !typing() ? pct() + '%' : 'Otro' }}</button>
      </div>
      @if (typing()) {
        <form (ngSubmit)="choose(typed)">
          <label class="field">
            <span>¿Qué porcentaje? Del 0 al 100</span>
            <input type="number" inputmode="numeric" min="0" max="100" step="1" name="pct" [(ngModel)]="typed" />
          </label>
          <button type="submit" class="secondary-btn" [disabled]="saving()">Guardar</button>
        </form>
      }
      @if (message()) {
        <p class="form-error" role="alert">{{ message() }}</p>
      }
      <p class="card-note share-result" role="status">
        @if (pct() === null) {
          Aún no eliges, así que no restamos nada.
        } @else if (!pct()) {
          No apartas nada para tu fondo. Puedes cambiarlo cuando quieras.
        } @else if (paycheck.emergencyMonthly() > 0) {
          Apartas <strong>{{ paycheck.emergencyMonthly() | currencyMxn }} al mes</strong>{{ paycheck.emergencyMonthly() === paycheck.emergencyMissing() ? ', lo que falta para tu última meta' : '' }}. Ya está restado en "{{ paycheck.labels().title }}".
        } @else {
          Elegiste {{ pct() }}%. Empezamos a restarlo cuando te quede dinero.
        }
      </p>
      @if (sameGoal(); as goal) {
        <p class="card-note">También apartas {{ goal.monthly | currencyMxn }} al mes en tu meta "{{ goal.name }}". Se restan las dos.</p>
      }
    }
  `,
  styles: [`
    :host {
      display: block;
    }

    .chips {
      margin-top: 12px;
    }

    .share-result {
      margin-top: 12px;
      font-size: 0.875rem;
      color: #1f2937;
    }
  `],
  styleUrl: './paycheck-form.scss'
})
export class EmergencyShareComponent {
  paycheck = inject(PaycheckService);
  private settings = inject(UserSettingsService);

  options = [0, 10, 20, 30, 50];
  pct = this.paycheck.emergencyPct;
  isOther = computed(() => this.pct() !== null && !this.options.includes(this.pct()!));
  /** A goal of their own for the same thing */
  sameGoal = computed(() => this.paycheck.goalSavings().find(g => g.monthly > 0 && /emergencia/i.test(g.name)));

  typing = signal(false);
  typed: number | null = null;
  saving = signal(false);
  message = signal('');

  typeOther(): void {
    this.typed = this.pct();
    this.message.set('');
    this.typing.update(t => !t);
  }

  async choose(pct: number | null): Promise<void> {
    if (this.saving()) return;
    if (pct === null || !Number.isInteger(pct) || pct < 0 || pct > 100) {
      this.message.set('Escribe un número entero del 0 al 100.');
      return;
    }
    this.saving.set(true);
    this.message.set('');
    const { error } = await this.settings.updateEmergencySettings({ emergency_monthly_pct: pct })
      .catch(() => ({ error: new Error('') }));
    this.saving.set(false);
    if (error) this.message.set('No se pudo guardar. Revisa tu conexión e intenta de nuevo.');
    else this.typing.set(false);
  }
}
