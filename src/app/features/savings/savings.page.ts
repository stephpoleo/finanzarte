import { Component, computed } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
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
  arrowBackOutline,
  chevronForwardOutline,
  createOutline,
  flagOutline,
  leafOutline,
  peopleOutline
} from 'ionicons/icons';
import { HouseholdService } from '../../core/services/household.service';
import { SavingsGoalService } from '../../core/services/savings-goal.service';
import { SavingsGoal } from '../../models';
import { CurrencyMxnPipe } from '../../shared/pipes/currency-mxn.pipe';

@Component({
  selector: 'app-savings',
  standalone: true,
  imports: [
    DecimalPipe,
    RouterLink,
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
            <h1>Metas de ahorro</h1>
            <p>{{ household.isInHousehold() ? 'Las tuyas y las de los dos' : 'Lo que estás juntando' }}</p>
          </div>
        </div>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="handleRefresh($event)">
        <ion-refresher-content></ion-refresher-content>
      </ion-refresher>

      <main class="page-cards">
        <section class="page-card">
          <div class="card-head">
            <span class="card-icon"><ion-icon aria-hidden="true" name="leaf-outline"></ion-icon></span>
            <h2>Total ahorrado</h2>
            <button type="button" class="card-add" aria-label="Crear meta" (click)="add(false)">
              <ion-icon aria-hidden="true" name="add-outline"></ion-icon>
            </button>
          </div>
          <p class="card-amount">{{ saved() | currencyMxn }}</p>
          @if (goals().length > 0) {
            <p class="card-note">De {{ targeted() | currencyMxn }} en {{ goals().length }} {{ goals().length === 1 ? 'meta' : 'metas' }}</p>
          } @else {
            <p class="card-empty">Aún no tienes metas. Crea la primera con el botón +.</p>
          }
          @if (household.isInHousehold()) {
            <button type="button" class="row-action shared pair-goal" (click)="add(true)">
              <ion-icon aria-hidden="true" name="people-outline"></ion-icon>
              Crear meta en pareja
            </button>
          }
        </section>

        @for (goal of goals(); track goal.id) {
            <section class="page-card" [style.--accent]="goal.color">
              <div class="card-head">
                <span class="item-icon" [style.background]="goal.color"><ion-icon aria-hidden="true" [name]="goal.icon || 'flag-outline'"></ion-icon></span>
                <div class="goal-info">
                  <h2>{{ goal.name }}</h2>
                  <span>{{ goal.household_id ? 'En pareja' : 'Personal' }}{{ goal.deadline ? ' · ' + formatDeadline(goal.deadline) : '' }}</span>
                </div>
                <button type="button" class="row-action" [attr.aria-label]="'Editar ' + goal.name" (click)="edit(goal)">
                  <ion-icon aria-hidden="true" name="create-outline"></ion-icon>
                </button>
              </div>
              <p class="goal-amounts"><strong>{{ goal.current_amount | currencyMxn }}</strong> de {{ goal.target_amount | currencyMxn }}</p>
              <div class="goal-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"
                [attr.aria-valuenow]="progress(goal) | number:'1.0-0'" [attr.aria-label]="'Avance de ' + goal.name">
                <div [style.width.%]="progress(goal)" [style.background]="goal.color"></div>
              </div>
              <a class="page-link" [routerLink]="['/savings', goal.id]" [attr.aria-label]="'Ver depósitos de ' + goal.name">
                {{ progress(goal) | number:'1.0-0' }}% completado · Ver depósitos
                <ion-icon aria-hidden="true" name="chevron-forward-outline"></ion-icon>
              </a>
            </section>
        }
      </main>
    </ion-content>
  `,
  styles: [`
    .pair-goal {
      width: 100%;
      margin-top: 14px;
    }

    .goal-info {
      flex: 1;
      min-width: 0;
    }

    .goal-info h2 {
      overflow-wrap: anywhere;
    }

    .goal-info span {
      font-size: 0.75rem;
      color: #4b5563;
    }

    .goal-amounts {
      margin: 12px 0 8px;
      font-size: 0.875rem;
      color: #4b5563;
    }

    .goal-amounts strong {
      font-size: 1.25rem;
      color: #047857;
    }

    .goal-bar {
      height: 8px;
      overflow: hidden;
      border-radius: 4px;
      background: #e5e7eb;
    }

    .goal-bar div {
      height: 100%;
      border-radius: 4px;
    }
  `]
})
export class SavingsPage implements ViewWillEnter {
  goals = computed(() => [
    ...(this.household.isInHousehold() ? this.savingsGoals.householdGoals() : []),
    ...this.savingsGoals.goals()
  ]);
  saved = computed(() => this.goals().reduce((sum, g) => sum + g.current_amount, 0));
  targeted = computed(() => this.goals().reduce((sum, g) => sum + g.target_amount, 0));

  constructor(
    public household: HouseholdService,
    private savingsGoals: SavingsGoalService,
    private nav: NavController,
    private router: Router
  ) {
    addIcons({ addOutline, arrowBackOutline, chevronForwardOutline, createOutline, flagOutline, leafOutline, peopleOutline });
  }

  ionViewWillEnter(): void {
    this.load();
  }

  private async load(): Promise<void> {
    await Promise.all([this.savingsGoals.loadGoals(), this.household.loadHousehold()]);
    const id = this.household.household()?.id;
    if (id) await this.savingsGoals.loadHouseholdGoals(id);
  }

  async handleRefresh(event: CustomEvent<RefresherEventDetail>): Promise<void> {
    await this.load();
    event.detail.complete();
  }

  goBack(): void {
    this.nav.navigateBack('/dashboard');
  }

  add(household: boolean): void {
    this.router.navigate(['/savings/add'], { queryParams: household ? { household: true } : {} });
  }

  edit(goal: SavingsGoal): void {
    this.router.navigate(['/savings/edit', goal.id]);
  }

  progress(goal: SavingsGoal): number {
    return goal.target_amount > 0 ? Math.min(100, (goal.current_amount / goal.target_amount) * 100) : 0;
  }

  formatDeadline(deadline: string): string {
    // Date-only values are read as UTC: fix the zone so the day does not shift.
    return new Date(deadline).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
}
