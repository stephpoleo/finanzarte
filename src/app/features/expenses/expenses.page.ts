import { Component, computed, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonContent,
  IonHeader,
  IonToolbar,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  NavController,
  RefresherEventDetail,
  ViewWillEnter
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  addOutline,
  airplaneOutline,
  arrowBackOutline,
  trashOutline,
  createOutline,
  homeOutline,
  flashOutline,
  cardOutline,
  cashOutline,
  peopleOutline,
  restaurantOutline,
  carOutline,
  gameControllerOutline,
  medicalOutline,
  schoolOutline,
  ellipsisHorizontalOutline
} from 'ionicons/icons';
import { ExpenseService } from '../../core/services/expense.service';
import { HouseholdService } from '../../core/services/household.service';
import { IncomeSourceService } from '../../core/services/income-source.service';
import { Expense, EXPENSE_CATEGORIES, EXPENSE_CATEGORY_COLORS, ExpenseType } from '../../models';
import { ConfirmDeleteService } from '../../shared/confirm-delete.service';
import { CurrencyMxnPipe } from '../../shared/pipes/currency-mxn.pipe';

@Component({
  selector: 'app-expenses',
  standalone: true,
  imports: [
    IonContent,
    IonHeader,
    IonToolbar,
    IonIcon,
    IonRefresher,
    IonRefresherContent,
    CurrencyMxnPipe
  ],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar class="page-toolbar">
        <div class="page-top">
          <button type="button" class="row-action" aria-label="Volver al inicio" (click)="goBack()">
            <ion-icon aria-hidden="true" name="arrow-back-outline"></ion-icon>
          </button>
          <div>
            <h1>Gastos</h1>
            <p>Lo que pagas cada mes</p>
          </div>
        </div>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="handleRefresh($event)">
        <ion-refresher-content></ion-refresher-content>
      </ion-refresher>

      <main class="page-cards">
        <div class="segmented" role="group" aria-label="Tipo de gasto">
          <button type="button" [class.active]="isFixed()" [attr.aria-pressed]="isFixed()" (click)="selectedType.set('fixed')">Fijos</button>
          <button type="button" [class.active]="!isFixed()" [attr.aria-pressed]="!isFixed()" (click)="selectedType.set('variable')">Variables</button>
        </div>

        <section class="page-card blue">
          <div class="card-head">
            <span class="card-icon"><ion-icon aria-hidden="true" name="card-outline"></ion-icon></span>
            <h2>{{ isFixed() ? 'Gastos fijos' : 'Gastos variables' }}</h2>
            <button type="button" class="card-add" aria-label="Agregar gasto" (click)="addExpense()">
              <ion-icon aria-hidden="true" name="add-outline"></ion-icon>
            </button>
          </div>
          <p class="card-amount">{{ total() | currencyMxn }}</p>
          @if (hasShared()) {
            <p class="card-note">Precio completo. De estos gastos te tocan {{ myTotal() | currencyMxn }}.</p>
          }

          @if (list().length === 0) {
            <p class="card-empty">Aún no tienes gastos {{ isFixed() ? 'fijos' : 'variables' }}. Agrega el primero con el botón +.</p>
          } @else {
            <ul>
              @for (expense of list(); track expense.id) {
                <li>
                  <div class="expense-main">
                    <span class="item-icon" [style.background]="categoryColor(expense)">
                      <ion-icon aria-hidden="true" [name]="category(expense).icon"></ion-icon>
                    </span>
                    <div class="expense-info">
                      <span class="expense-name">{{ expense.name }}</span>
                      <span class="expense-cat">{{ category(expense).label }}</span>
                    </div>
                    <div class="expense-values">
                      <span class="expense-amt">{{ expense.amount | currencyMxn }}</span>
                      @if (household.isSharedExpense(expense.id)) {
                        <span class="my-share">Te toca {{ myShare(expense) | currencyMxn }}</span>
                      }
                    </div>
                  </div>
                  <div class="row-actions">
                    @if (household.isInHousehold()) {
                      <button type="button" class="row-action share" [class.shared]="household.isSharedExpense(expense.id)"
                        [attr.aria-pressed]="household.isSharedExpense(expense.id)" [attr.aria-label]="'Compartir ' + expense.name + ' con tu pareja'"
                        (click)="household.toggleSharedExpense(expense.id)">
                        <ion-icon aria-hidden="true" name="people-outline"></ion-icon>
                        {{ household.isSharedExpense(expense.id) ? 'Compartido' : 'Compartir' }}
                      </button>
                    }
                    <button type="button" class="row-action" [attr.aria-label]="'Editar ' + expense.name" (click)="editExpense(expense)">
                      <ion-icon aria-hidden="true" name="create-outline"></ion-icon>
                    </button>
                    <button type="button" class="row-action danger" [attr.aria-label]="'Borrar ' + expense.name" (click)="deleteExpense(expense)">
                      <ion-icon aria-hidden="true" name="trash-outline"></ion-icon>
                    </button>
                  </div>
                </li>
              }
            </ul>
          }
        </section>
      </main>
    </ion-content>
  `,
  styles: [`
    ul {
      margin: 8px 0 0;
      padding: 0;
      list-style: none;
    }

    li {
      padding: 12px 0;
      border-top: 1px solid #f3f4f6;
    }

    li:first-child {
      border-top: none;
    }

    li:last-child {
      padding-bottom: 0;
    }

    .expense-main {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      margin-bottom: 8px;
    }

    .expense-info {
      /* When the longest word does not fit next to the amount, the amount goes below */
      flex: 1 1 0;
      max-width: 100%;
    }

    .expense-name,
    .expense-amt {
      display: block;
      font-size: 0.875rem;
      font-weight: 600;
    }

    .expense-name {
      overflow-wrap: break-word;
    }

    .expense-cat {
      font-size: 0.75rem;
      color: #4b5563;
    }

    .expense-values {
      margin-left: auto;
      flex-shrink: 0;
      text-align: right;
    }

    .my-share {
      font-size: 0.75rem;
      font-weight: 600;
      color: #1d4ed8;
    }

    .share {
      margin-right: auto;
    }
  `]
})
export class ExpensesPage implements ViewWillEnter {
  selectedType = signal<ExpenseType>('fixed');
  isFixed = computed(() => this.selectedType() === 'fixed');
  list = computed(() => (this.isFixed() ? this.expenses.fixedExpenses() : this.expenses.variableExpenses()));
  total = computed(() => this.list().reduce((sum, e) => sum + e.amount, 0));
  hasShared = computed(() => this.list().some(e => this.household.isSharedExpense(e.id)));
  myTotal = computed(() => this.list().reduce((sum, e) => sum + this.myShare(e), 0));

  constructor(
    public expenses: ExpenseService,
    public household: HouseholdService,
    private incomeSources: IncomeSourceService,
    private confirmDelete: ConfirmDeleteService,
    private nav: NavController,
    private router: Router
  ) {
    addIcons({
      addOutline,
      airplaneOutline,
      arrowBackOutline,
      trashOutline,
      createOutline,
      homeOutline,
      flashOutline,
      cardOutline,
      cashOutline,
      peopleOutline,
      restaurantOutline,
      carOutline,
      gameControllerOutline,
      medicalOutline,
      schoolOutline,
      ellipsisHorizontalOutline
    });
  }

  ionViewWillEnter(): void {
    this.load();
  }

  /** Income and household are needed for "te toca" when the page is opened directly. */
  private async load(): Promise<void> {
    await Promise.all([
      this.expenses.loadExpenses(),
      this.incomeSources.loadIncomeSources(),
      this.household.loadHousehold()
    ]);
  }

  async handleRefresh(event: CustomEvent<RefresherEventDetail>): Promise<void> {
    await this.load();
    event.detail.complete();
  }

  goBack(): void {
    this.nav.navigateBack('/dashboard');
  }

  addExpense(): void {
    this.router.navigate(['/expenses/add'], { queryParams: { type: this.selectedType() } });
  }

  editExpense(expense: Expense): void {
    this.router.navigate(['/expenses/edit', expense.id]);
  }

  myShare(expense: Expense): number {
    return this.household.isSharedExpense(expense.id)
      ? this.household.calculateMyShare(expense.amount, this.incomeSources.totalIncome(), this.household.getPartnerIncome())
      : expense.amount;
  }

  category(expense: Expense): { label: string; icon: string } {
    return EXPENSE_CATEGORIES.find(c => c.value === expense.category) ?? { label: 'Otros', icon: 'ellipsis-horizontal-outline' };
  }

  categoryColor(expense: Expense): string {
    return EXPENSE_CATEGORY_COLORS[expense.category] ?? EXPENSE_CATEGORY_COLORS.other;
  }

  async deleteExpense(expense: Expense): Promise<void> {
    await this.confirmDelete.ask({
      name: expense.name,
      detail: this.household.isSharedExpense(expense.id)
        ? 'Es un gasto compartido: tu pareja también dejará de verlo. No se puede deshacer.'
        : undefined,
      action: () => this.expenses.deleteExpense(expense.id)
    });
  }
}
