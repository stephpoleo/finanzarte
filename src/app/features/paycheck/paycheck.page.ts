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
  cardOutline,
  cashOutline,
  checkmarkCircleOutline,
  peopleOutline,
  walletOutline
} from 'ionicons/icons';
import { ExpenseService } from '../../core/services/expense.service';
import { HouseholdService } from '../../core/services/household.service';
import { IncomeSourceService } from '../../core/services/income-source.service';
import { PaycheckService } from '../../core/services/paycheck.service';
import { PaycheckItem, PayPeriod, toCents } from '../../models';
import { AmountInputDirective } from '../../shared/directives/amount-input.directive';
import { CurrencyMxnPipe } from '../../shared/pipes/currency-mxn.pipe';
import { QuincenaPipe } from '../../shared/pipes/quincena.pipe';
import { FirstStepsComponent } from './first-steps.component';
import { PayPeriodPickerComponent } from './pay-period-picker.component';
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
    QuincenaPipe,
    FirstStepsComponent,
    PayPeriodPickerComponent,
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
  addingExpense = signal(false);
  showOthers = signal(false);
  editingId = signal('');

  /** What the user typed, by quincena, until they close it */
  private typedIncome = signal<Record<string, number>>({});

  income = computed(() =>
    this.typedIncome()[this.paycheck.quincena().start]
    ?? this.paycheck.closing()?.income
    ?? this.paycheck.estimatedIncome()
  );
  free = computed(() => toCents(this.income() - this.paycheck.committed()));
  dueNow = computed(() => this.paycheck.items().filter(i => i.amount > 0));
  dueLater = computed(() => this.paycheck.items().filter(i => i.amount === 0));
  paidMonthly = computed(() => this.incomeSources.incomeSources().some(s => s.frequency === 'monthly'));

  /** Something changed since it was closed, so the saved figures are old. */
  outdated = computed(() => {
    const closing = this.paycheck.closing();
    return !!closing && (closing.income !== this.income() || closing.committed !== this.paycheck.committed());
  });

  partnerName = computed(() => {
    const name = this.household.partner()?.full_name?.trim();
    return name && name !== 'Sin nombre' ? name.split(/\s+/)[0] : 'tu pareja';
  });
  partnerHasNoIncome = computed(() =>
    this.household.splitMode() === 'proportional' && this.household.getPartnerIncome() === 0
  );

  nextClosingDate = computed(() =>
    this.paycheck.quincena().nextPayday.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })
  );

  constructor() {
    addIcons({ arrowBackOutline, cardOutline, cashOutline, checkmarkCircleOutline, peopleOutline, walletOutline });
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

  select(start: string): void {
    this.paycheck.selectedStart.set(start);
    this.editingId.set('');
  }

  setIncome(income: number): void {
    const start = this.paycheck.quincena().start;
    this.typedIncome.update(typed => ({ ...typed, [start]: income }));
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

  close(): Promise<void> {
    return this.save(() => this.paycheck.close(this.income()));
  }

  /** One change at a time: a double tap must not save twice. */
  private async save(action: () => Promise<{ error: Error | null }>): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    const { error } = await action().catch(() => ({ error: new Error('') }));
    this.saving.set(false);
    if (!error) return;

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
