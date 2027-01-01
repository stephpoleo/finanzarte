import { Component, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  IonContent,
  IonHeader,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonToolbar,
  NavController,
  RefresherEventDetail,
  ToastController,
  ViewWillEnter
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  arrowBackOutline,
  chevronDownOutline,
  leafOutline,
  peopleOutline,
  shieldCheckmarkOutline,
  walletOutline
} from 'ionicons/icons';
import { ExpenseService } from '../../core/services/expense.service';
import { HouseholdService } from '../../core/services/household.service';
import { IncomeSourceService } from '../../core/services/income-source.service';
import { PaycheckService } from '../../core/services/paycheck.service';
import { PaycheckItem, PaycheckSaving, PayPeriod } from '../../models';
import { AmountInputDirective } from '../../shared/directives/amount-input.directive';
import { CurrencyMxnPipe } from '../../shared/pipes/currency-mxn.pipe';
import { EmergencyShareComponent } from './emergency-share.component';
import { FirstStepsComponent } from './first-steps.component';
import { PayPeriodPickerComponent } from './pay-period-picker.component';
import { PayScheduleComponent } from './pay-schedule.component';
import { QuickExpenseComponent } from './quick-expense.component';

@Component({
  selector: 'app-paycheck',
  standalone: true,
  imports: [
    NgTemplateOutlet,
    FormsModule,
    IonContent,
    IonHeader,
    IonIcon,
    IonRefresher,
    IonRefresherContent,
    IonToolbar,
    AmountInputDirective,
    CurrencyMxnPipe,
    EmergencyShareComponent,
    FirstStepsComponent,
    PayPeriodPickerComponent,
    PayScheduleComponent,
    QuickExpenseComponent
  ],
  templateUrl: './paycheck.page.html',
  styleUrls: ['./paycheck-form.scss', './paycheck.page.scss']
})
export class PaycheckPage implements ViewWillEnter {
  paycheck = inject(PaycheckService);
  household = inject(HouseholdService);
  private expenses = inject(ExpenseService);
  private incomeSources = inject(IncomeSourceService);
  private nav = inject(NavController);
  private toasts = inject(ToastController);

  loading = signal(true);
  firstSteps = signal(false);
  saving = signal(false);
  showWhy = signal(false);
  editing = signal<'' | 'payment' | 'schedule'>('');
  addingExpense = signal(false);
  showOthers = signal(false);
  editingId = signal('');
  editingSavingId = signal('');
  choosingEmergency = signal(false);
  typedIncome = 0;
  typedSaving = 0;

  dueNow = computed(() => this.paycheck.items().filter(i => i.mine > 0));
  /** Paid with the other payment of the month */
  dueLater = computed(() => this.paycheck.items().filter(i => i.mine === 0 && i.monthly > 0));
  isVariable = computed(() => !!this.paycheck.main()?.is_variable);
  partLabel = computed(() => ({ weekly: 'Una parte cada semana', biweekly: 'La mitad en cada quincena', monthly: '' })[this.paycheck.cycle().frequency]);

  partnerName = computed(() => {
    const name = this.household.partner()?.full_name?.trim();
    return name && name !== 'Sin nombre' ? name.split(/\s+/)[0] : 'tu pareja';
  });
  partnerHasNoIncome = computed(() =>
    this.household.splitMode() === 'proportional' && this.household.getPartnerIncome() === 0
  );

  constructor() {
    addIcons({ arrowBackOutline, chevronDownOutline, leafOutline, peopleOutline, shieldCheckmarkOutline, walletOutline });
  }

  ionViewWillEnter(): void {
    void this.load();
  }

  async load(): Promise<void> {
    if (!this.paycheck.ready()) this.loading.set(true);
    await this.paycheck.load();
    if (this.paycheck.ready() && !this.incomeSources.incomeSources().length) this.firstSteps.set(true);
    this.loading.set(false);
  }

  async handleRefresh(event: CustomEvent<RefresherEventDetail>): Promise<void> {
    await this.load();
    event.detail.complete();
  }

  goBack(): void {
    this.nav.navigateBack('/dashboard');
  }

  goToSettings(): void {
    this.nav.navigateForward('/settings');
  }

  goToPayments(): void {
    this.nav.navigateForward('/como-te-pagan/' + this.paycheck.main()?.id);
  }

  /** A goal without a monthly amount only needs that; without goals, it starts with one. */
  startSaving(): void {
    const goal = this.paycheck.goalSavings()[0];
    if (!goal) {
      this.nav.navigateForward('/savings/add?desde=quincena');
      return;
    }
    this.showWhy.set(true);
    if (this.editingSavingId() !== goal.id) this.toggleSaving(goal);
  }

  toggleSaving(saving: PaycheckSaving): void {
    this.typedSaving = saving.goalMonthly;
    this.editingSavingId.update(id => id === saving.id ? '' : saving.id);
  }

  saveSaving(saving: PaycheckSaving): Promise<void> {
    return this.save(() => this.paycheck.setMonthlySaving(saving, Number(this.typedSaving) || 0), () => this.editingSavingId.set(''));
  }

  editPayment(): void {
    this.typedIncome = this.paycheck.income();
    this.editing.update(e => e ? '' : 'payment');
  }

  async savePayment(): Promise<void> {
    await this.save(() => this.paycheck.correctIncome(this.typedIncome), () => this.editing.set(''));
  }

  async useUsualPayment(): Promise<void> {
    await this.save(() => this.paycheck.removeCorrection(), () => this.editing.set(''));
  }

  /** What the user changed for good wins over this payment's correction. */
  async scheduleSaved(): Promise<void> {
    this.editing.set('');
    await this.useUsualPayment();
  }

  toggleEditing(item: PaycheckItem): void {
    this.editingId.update(id => id === item.expense.id ? '' : item.expense.id);
  }

  setPeriod(item: PaycheckItem, period: PayPeriod): Promise<void> {
    return this.save(() => this.expenses.updateExpense(item.expense.id, { pay_period: period }));
  }

  setPaidByMe(item: PaycheckItem, paidByMe: boolean): Promise<void> {
    return this.save(() => this.household.setPaidByPartner(item.expense.id, !paidByMe));
  }

  markAsPassed(): Promise<void> {
    return this.save(() => this.paycheck.markAsPassed());
  }

  undoPassed(): Promise<void> {
    return this.save(() => this.paycheck.undoPassed());
  }

  /** One change at a time: a double tap must not save twice. */
  private async save(action: () => Promise<{ error: Error | null }>, done?: () => void): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    const { error } = await action().catch(() => ({ error: new Error('') }));
    this.saving.set(false);
    if (!error) {
      done?.();
      return;
    }

    const toast = await this.toasts.create({
      message: error.message.startsWith('El monto cambió')
        ? error.message
        : 'No se pudo guardar. Revisa tu conexión e intenta de nuevo.',
      duration: 3000,
      position: 'bottom',
      color: 'danger'
    });
    await toast.present();
  }
}
