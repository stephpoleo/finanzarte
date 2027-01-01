import { Component, OnInit, ViewChild } from '@angular/core';

import {
  IonContent,
  IonHeader,
  IonFooter,
  IonToolbar,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  RefresherEventDetail
} from '@ionic/angular/standalone';
import { Router } from '@angular/router';
import { addIcons } from 'ionicons';
import {
  menuOutline,
  logOutOutline,
  settingsOutline,
  walletOutline,
  shieldCheckmarkOutline,
  leafOutline,
  trendingUpOutline,
  flagOutline,
  homeOutline,
  personOutline,
  peopleOutline,
  flameOutline,
  mailOutline,
  cashOutline,
  chevronForwardOutline
} from 'ionicons/icons';

import { ProfileService } from '../../core/services/profile.service';
import { AuthService } from '../../core/services/auth.service';
import { ExpenseService } from '../../core/services/expense.service';
import { SavingsGoalService } from '../../core/services/savings-goal.service';
import { IncomeSourceService } from '../../core/services/income-source.service';
import { InvestmentService } from '../../core/services/investment.service';
import { UserSettingsService } from '../../core/services/user-settings.service';
import { EMERGENCY_MILESTONES } from '../../models';
import { CancellableExpenseService } from '../../core/services/cancellable-expense.service';
import { ShortTermGoalService } from '../../core/services/short-term-goal.service';
import { HouseholdService } from '../../core/services/household.service';
import { DebtService } from '../../core/services/debt.service';
import { PaycheckService } from '../../core/services/paycheck.service';
import { CurrencyMxnPipe } from '../../shared/pipes/currency-mxn.pipe';

import { PresupuestoTabComponent } from './components/presupuesto-tab/presupuesto-tab.component';
import { DeudasTabComponent } from './components/deudas-tab/deudas-tab.component';
import { EmergenciaTabComponent } from './components/emergencia-tab/emergencia-tab.component';
import { AhorrosTabComponent } from './components/ahorros-tab/ahorros-tab.component';
import { InversionesTabComponent } from './components/inversiones-tab/inversiones-tab.component';
import { RetiroTabComponent } from './components/retiro-tab/retiro-tab.component';

type TabType = 'presupuesto' | 'deudas' | 'emergencia' | 'ahorros' | 'inversiones' | 'retiro';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    IonContent,
    IonHeader,
    IonFooter,
    IonToolbar,
    IonRefresher,
    IonRefresherContent,
    IonIcon,
    CurrencyMxnPipe,
    PresupuestoTabComponent,
    DeudasTabComponent,
    EmergenciaTabComponent,
    AhorrosTabComponent,
    InversionesTabComponent,
    RetiroTabComponent
],
  templateUrl: './dashboard.page.html',
  styleUrls: ['./dashboard.page.scss']
})
export class DashboardPage implements OnInit {
  @ViewChild(PresupuestoTabComponent) private presupuesto?: PresupuestoTabComponent;
  activeTab: TabType = 'presupuesto';
  private totalsOnLeave: string | null = null;

  constructor(
    private auth: AuthService,
    private profile: ProfileService,
    public incomeSources: IncomeSourceService,
    private expenses: ExpenseService,
    private savingsGoals: SavingsGoalService,
    private investments: InvestmentService,
    private userSettings: UserSettingsService,
    private cancellableExpenses: CancellableExpenseService,
    private shortTermGoals: ShortTermGoalService,
    private debts: DebtService,
    private router: Router,
    public household: HouseholdService,
    public paycheck: PaycheckService
  ) {
    addIcons({
      menuOutline,
      logOutOutline,
      settingsOutline,
      walletOutline,
      shieldCheckmarkOutline,
      leafOutline,
      trendingUpOutline,
      flagOutline,
      homeOutline,
      personOutline,
      peopleOutline,
      flameOutline,
      mailOutline,
      cashOutline,
          chevronForwardOutline
    });
  }

  async ngOnInit(): Promise<void> {
    await this.loadData();
    this.welcomeNewUser();
  }

  /** Someone with nothing saved starts with three questions, only once per device. */
  private welcomeNewUser(): void {
    const isNew = this.paycheck.ready()
      && !this.incomeSources.incomeSources().length
      && !this.expenses.expenses().length
      && !this.household.isInHousehold()
      && !this.household.pendingInvitations().length;
    const userId = this.auth.user()?.id;
    if (!isNew || !userId || this.router.url !== '/dashboard') return;

    const key = `finanzarte-inicio-${userId}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
    } catch {
      return; // Without storage it would come back every time.
    }
    this.goToPaycheck();
  }

  private savedTotals(): string | null {
    const tab = this.presupuesto;
    return tab ? `${tab.effectivePersonalExpenses} ${this.incomeSources.totalIncome()}` : null;
  }

  // Expenses and the salary can change on their own pages; the saved totals must follow.
  ionViewWillLeave(): void {
    this.totalsOnLeave = this.savedTotals();
  }

  ionViewDidEnter(): void {
    // The household can be new, and the couple's goals change from either phone.
    void this.paycheck.loadHouseholdGoals();
    const tab = this.presupuesto;
    if (tab && this.totalsOnLeave !== null && this.savedTotals() !== this.totalsOnLeave && !tab.isHouseholdMode) {
      tab.syncEmergencySettings();
    }
  }

  async loadData(): Promise<void> {
    await Promise.all([
      this.profile.loadProfile(),
      this.incomeSources.loadIncomeSources(),
      this.expenses.loadExpenses(),
      this.savingsGoals.loadGoals(),
      this.investments.loadInvestments(),
      this.userSettings.loadSettings(),
      this.cancellableExpenses.loadExpenses(),
      this.shortTermGoals.loadGoals(),
      this.paycheck.loadHousehold(),
      this.household.loadInvitations(),
      this.debts.loadDebts(),
      this.paycheck.loadRecords()
    ]);
  }

  async handleRefresh(event: CustomEvent<RefresherEventDetail>): Promise<void> {
    await this.loadData();
    event.detail.complete();
  }

  navigateToTab(tab: TabType): void {
    if (tab !== 'presupuesto') {
      this.household.viewMode.set('personal');
    }
    this.activeTab = tab;
  }

  get emergencyAvailableSavings(): number {
    return this.paycheck.monthlyUnassigned();
  }

  // Emergency fund allocation driven by EMERGENCY_MILESTONES so all tabs agree
  // on what counts as "complete" (the final 24-month milestone).
  get emergencyRecommendedPct(): number {
    const currentSavings = this.userSettings.emergencyCurrentSavings();
    const monthlyExpenses = this.paycheck.monthlyExpenses() || 1;

    if (currentSavings < 10000) return 100;

    const monthsCovered = currentSavings / monthlyExpenses;
    for (const m of EMERGENCY_MILESTONES) {
      if (monthsCovered < m.months) return m.recommendedPercentage;
    }
    return 0; // Final milestone reached
  }

  goToPaycheck(): void {
    this.router.navigate(['/quincena']);
  }

  goToSettings(): void {
    this.router.navigate(['/settings']);
  }

  async logout(): Promise<void> {
    await this.auth.signOut();
  }
}
