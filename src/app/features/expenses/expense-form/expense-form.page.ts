import { Component, OnInit, signal } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  IonContent,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonButtons,
  IonBackButton,
  IonButton,
  IonItem,
  IonLabel,
  IonInput,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonIcon,
  IonRadioGroup,
  IonRadio,
  IonToggle,
  ToastController
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { saveOutline, peopleOutline } from 'ionicons/icons';
import { ExpenseService } from '../../../core/services/expense.service';
import { HouseholdService } from '../../../core/services/household.service';
import { Expense, ExpenseType, ExpenseCategory, EXPENSE_CATEGORIES } from '../../../models';

@Component({
  selector: 'app-expense-form',
  standalone: true,
  imports: [
    FormsModule,
    IonContent,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonBackButton,
    IonButton,
    IonItem,
    IonLabel,
    IonInput,
    IonSelect,
    IonSelectOption,
    IonSpinner,
    IonIcon,
    IonRadioGroup,
    IonRadio,
    IonToggle
],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/expenses"></ion-back-button>
        </ion-buttons>
        <ion-title>{{ isEditing() ? 'Editar' : 'Agregar' }} Gasto</ion-title>
        <ion-buttons slot="end">
          <ion-button aria-label="Guardar" (click)="save()" [disabled]="isLoading() || isSaving() || !isValid()">
            @if (isSaving()) {
              <ion-spinner name="crescent"></ion-spinner>
            } @else {
              <ion-icon aria-hidden="true" name="save-outline"></ion-icon>
            }
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>

    <ion-content class="ion-padding">
      @if (isLoading()) {
        <div class="loading">
          <ion-spinner name="crescent"></ion-spinner>
        </div>
      } @else {
      <div class="fields">
        <!-- Name -->
        <ion-item>
          <ion-label position="stacked">Nombre del gasto</ion-label>
          <ion-input
            type="text"
            [(ngModel)]="name"
            placeholder="Ej: Renta departamento"
          ></ion-input>
        </ion-item>

        <!-- Amount -->
        <ion-item>
          <ion-label position="stacked">Monto mensual</ion-label>
          <ion-input
            type="number"
            [(ngModel)]="amount"
            placeholder="Ej: 8000"
            inputmode="numeric"
          ></ion-input>
        </ion-item>

        <!-- Type -->
        <ion-item>
          <ion-label position="stacked">Tipo de gasto</ion-label>
        </ion-item>
        <ion-radio-group [(ngModel)]="type" class="type-radio-group">
          <ion-item lines="none">
            <ion-label>
              <strong>Fijo</strong>
              <p>Gastos que se repiten cada mes</p>
            </ion-label>
            <ion-radio slot="start" value="fixed" aria-label="Fijo"></ion-radio>
          </ion-item>
          <ion-item lines="none">
            <ion-label>
              <strong>Variable</strong>
              <p>Gastos que varían cada mes</p>
            </ion-label>
            <ion-radio slot="start" value="variable" aria-label="Variable"></ion-radio>
          </ion-item>
        </ion-radio-group>

        <!-- Category -->
        <ion-item>
          <ion-label position="stacked">Categoría</ion-label>
          <ion-select aria-label="Categoría" [(ngModel)]="category" placeholder="Selecciona una categoría">
            @for (cat of categories; track cat.value) {
              <ion-select-option [value]="cat.value">
                {{ cat.label }}
              </ion-select-option>
            }
          </ion-select>
        </ion-item>
        <!-- Shared expense toggle (only visible when in a household) -->
        @if (household.isInHousehold()) {
          <ion-item>
            <ion-icon aria-hidden="true" name="people-outline" slot="start" color="primary"></ion-icon>
            <ion-label>
              <strong>Gasto compartido</strong>
              <p>Se divide con tu pareja</p>
            </ion-label>
            <ion-toggle aria-label="Gasto compartido" [(ngModel)]="isShared" slot="end"></ion-toggle>
          </ion-item>
        }
      </div>

      <ion-button
        expand="block"
        (click)="save()"
        [disabled]="isLoading() || isSaving() || !isValid()"
        class="save-button"
      >
        @if (isSaving()) {
          <ion-spinner name="crescent"></ion-spinner>
        } @else {
          {{ isEditing() ? 'Guardar Cambios' : 'Agregar Gasto' }}
        }
      </ion-button>
      }
    </ion-content>
  `,
  styles: [`
    .loading {
      display: flex;
      justify-content: center;
      padding: 48px 0;
    }

    .fields {
      margin-bottom: 24px;
    }

    ion-item {
      --padding-start: 0;
    }

    .type-radio-group {
      margin: 8px 0 16px 0;
    }

    .type-radio-group ion-item {
      --background: var(--ion-color-light);
      --border-radius: 8px;
      margin-bottom: 8px;
    }

    .type-radio-group ion-label p {
      font-size: 0.75rem;
      color: var(--text-muted);
      margin-top: 4px;
    }

    .save-button {
      --border-radius: 12px;
      height: 48px;
      font-weight: 600;
    }

    ion-item ion-icon[slot='start'] {
      margin-right: 12px;
      font-size: 20px;
    }

    ion-item ion-label p {
      font-size: 0.75rem;
      color: var(--text-muted);
      margin-top: 4px;
    }
  `]
})
export class ExpenseFormPage implements OnInit {
  name = '';
  amount: number | null = null;
  type: ExpenseType = 'fixed';
  category: ExpenseCategory = 'other';
  isShared = false;

  isEditing = signal(false);
  isSaving = signal(false);
  isLoading = signal(false);
  expenseId: string | null = null;

  categories = EXPENSE_CATEGORIES;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private expenseService: ExpenseService,
    public household: HouseholdService,
    private toastController: ToastController
  ) {
    addIcons({ saveOutline, peopleOutline });
  }

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');

    if (id) {
      this.expenseId = id;
      this.isEditing.set(true);
      await this.loadExpense(id);
    } else {
      // Check for type query param
      const typeParam = this.route.snapshot.queryParamMap.get('type');
      if (typeParam === 'fixed' || typeParam === 'variable') {
        this.type = typeParam;
      }
      // Opened directly: without the household, the shared toggle never shows.
      if (this.household.loadStatus() !== 'ready') {
        await this.household.loadHousehold();
      }
    }
  }

  private async loadExpense(id: string): Promise<void> {
    const find = () => this.expenseService.expenses().find(e => e.id === id);

    // After a reload nothing is in memory yet. Wait for the household too:
    // saving before knowing the shared status could unshare the expense.
    if (!find() || this.household.loadStatus() !== 'ready') {
      this.isLoading.set(true);
      await Promise.all([
        this.expenseService.loadExpenses(),
        this.household.loadHousehold()
      ]);
      this.isLoading.set(false);
    }

    const expense = find();
    if (!expense) {
      const toast = await this.toastController.create({
        message: 'No se pudo cargar el gasto',
        duration: 2000,
        position: 'bottom',
        color: 'danger'
      });
      await toast.present();
      this.router.navigate(['/expenses']);
    } else {
      this.name = expense.name;
      this.amount = expense.amount;
      this.type = expense.type;
      this.category = expense.category;
      this.isShared = this.household.isSharedExpense(id);
    }
  }

  isValid(): boolean {
    return !!(this.name.trim() && this.amount && this.amount > 0 && this.type && this.category);
  }

  async save(): Promise<void> {
    if (!this.isValid()) return;

    this.isSaving.set(true);

    let error: Error | null = null;
    let savedExpenseId = this.expenseId;

    if (this.isEditing() && this.expenseId) {
      const result = await this.expenseService.updateExpense(this.expenseId, {
        name: this.name.trim(),
        amount: this.amount!,
        type: this.type,
        category: this.category
      });
      error = result.error;
    } else {
      const result = await this.expenseService.addExpense({
        name: this.name.trim(),
        amount: this.amount!,
        type: this.type,
        category: this.category
      });
      error = result.error;
      savedExpenseId = result.data?.id ?? null;
    }

    this.isSaving.set(false);

    const toast = await this.toastController.create({
      message: error
        ? 'Error al guardar el gasto'
        : this.isEditing()
          ? 'Gasto actualizado'
          : 'Gasto agregado',
      duration: 2000,
      position: 'bottom',
      color: error ? 'danger' : 'success'
    });
    await toast.present();

    if (!error) {
      // Toggle shared status if in a household
      if (this.household.isInHousehold()) {
        if (savedExpenseId) {
          const currentlyShared = this.household.isSharedExpense(savedExpenseId);
          if (this.isShared !== currentlyShared) {
            await this.household.toggleSharedExpense(savedExpenseId);
          }
        }
      }
      this.router.navigate(['/expenses']);
    }
  }
}
