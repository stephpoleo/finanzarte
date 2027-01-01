import { Component, OnInit, signal } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  IonContent,
  IonHeader,
  IonToolbar,
  IonList,
  IonItem,
  IonLabel,
  IonIcon,
  IonInput,
  IonButton,
  IonToggle,
  AlertController,
  NavController,
  ToastController
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  personOutline,
  mailOutline,
  logOutOutline,
  shieldOutline,
  arrowBackOutline,
  homeOutline,
  peopleOutline,
  addOutline,
  checkmarkOutline,
  closeOutline,
  exitOutline,
  documentTextOutline
} from 'ionicons/icons';
import { AuthService } from '../../core/services/auth.service';
import { ProfileService } from '../../core/services/profile.service';
import { ExpenseService } from '../../core/services/expense.service';
import { SavingsGoalService } from '../../core/services/savings-goal.service';
import { HouseholdService } from '../../core/services/household.service';
import { AccountDeletionService } from '../../core/services/account-deletion.service';
import { allowsMeasuring, measuringConsent } from '../../data/privacy-notice';
import { ExpenseSplitMode } from '../../models/household.model';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [
    FormsModule,
    IonContent,
    IonHeader,
    IonToolbar,
    IonList,
    IonItem,
    IonLabel,
    IonIcon,
    IonInput,
    IonButton,
    IonToggle,
    RouterLink
  ],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar class="page-toolbar">
        <div class="page-top">
          <button type="button" class="row-action" aria-label="Volver al inicio" (click)="goBack()">
            <ion-icon aria-hidden="true" name="arrow-back-outline"></ion-icon>
          </button>
          <div>
            <h1>Ajustes</h1>
            <p>Tu perfil, tu hogar y tu cuenta</p>
          </div>
        </div>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <main class="page-cards">
      <!-- Profile Section -->
      <section class="page-card">
          <div class="card-head">
            <span class="card-icon"><ion-icon aria-hidden="true" name="person-outline"></ion-icon></span>
            <h2>Perfil</h2>
          </div>

          <ion-list lines="none">
            <ion-item>
              <ion-label position="stacked">Nombre</ion-label>
              <ion-input
                type="text"
                aria-label="Nombre"
                [(ngModel)]="fullName"
                placeholder="Tu nombre"
              ></ion-input>
            </ion-item>

            <ion-item>
              <ion-label position="stacked">Correo electrónico</ion-label>
              <ion-input
                type="email"
                aria-label="Correo electrónico"
                [value]="auth.user()?.email"
                readonly
              ></ion-input>
            </ion-item>
          </ion-list>

          <ion-button
            expand="block"
            (click)="updateProfile()"
            [disabled]="isSaving()"
          >
            Guardar Cambios
          </ion-button>
      </section>

      <!-- Household Section -->
      <section class="page-card indigo">
          <div class="card-head">
            <span class="card-icon"><ion-icon aria-hidden="true" name="home-outline"></ion-icon></span>
            <h2>Hogar</h2>
          </div>

          @if (!household.isInHousehold() && household.loadStatus() === 'loading') {
            <p class="household-desc">Cargando tu hogar…</p>
          } @else if (!household.isInHousehold() && household.loadStatus() === 'error') {
            <p class="household-desc">No pudimos cargar tu hogar. Revisa tu conexión.</p>
            <ion-button expand="block" fill="outline" (click)="household.loadHousehold()">
              Reintentar
            </ion-button>
          } @else if (!household.isInHousehold()) {
            <!-- No household yet -->
            <div class="household-empty">
              <p class="household-desc">Vincula tu cuenta con tu pareja para ver ingresos combinados y distribuir gastos compartidos.</p>
              <ion-button expand="block" fill="outline" (click)="createHousehold()">
                <ion-icon aria-hidden="true" name="add-outline" slot="start"></ion-icon>
                Crear hogar
              </ion-button>

              @if (household.pendingInvitations().length > 0) {
                <div class="invitations-section">
                  <h4>Invitaciones pendientes</h4>
                  @for (inv of household.pendingInvitations(); track inv.id) {
                    <div class="invitation-card">
                      <div class="invitation-info">
                        <span class="invitation-from">{{ inv.invited_by_name || 'Alguien' }}</span>
                        <span class="invitation-household">te invitó a "{{ inv.household_name || 'Hogar' }}"</span>
                      </div>
                      <div class="invitation-actions">
                        <ion-button size="small" color="success" aria-label="Aceptar invitación" (click)="acceptInvitation(inv.id)">
                          <ion-icon aria-hidden="true" name="checkmark-outline" slot="icon-only"></ion-icon>
                        </ion-button>
                        <ion-button size="small" color="danger" fill="outline" aria-label="Rechazar invitación" (click)="declineInvitation(inv.id)">
                          <ion-icon aria-hidden="true" name="close-outline" slot="icon-only"></ion-icon>
                        </ion-button>
                      </div>
                    </div>
                  }
                </div>
              }
            </div>
          } @else {
            <!-- Has household -->
            <div class="household-info">
              <div class="household-name-row">
                <span class="household-name">{{ household.household()?.name }}</span>
              </div>

              <!-- Both partners created a household -->
              @for (inv of household.actionableInvitations(); track inv.id) {
                <div class="crossed-card">
                  <strong>Tu pareja te invitó a su hogar</strong>
                  <p>Para compartir sus finanzas, los dos deben estar en el mismo. Hay que borrar uno: pónganse de acuerdo en cuál.</p>
                  <ion-button expand="block" size="small" (click)="switchHousehold(inv.id)" [disabled]="isSwitching()">
                    Borrar el mío y unirme al suyo
                  </ion-button>
                  <ion-button expand="block" size="small" fill="outline" (click)="keepHousehold(inv.id)" [disabled]="isSwitching()">
                    Quedarme en el mío
                  </ion-button>
                </div>
              }

              <!-- Partner Info -->
              @if (household.partner()) {
                <div class="partner-row">
                  <ion-icon aria-hidden="true" name="people-outline" color="primary"></ion-icon>
                  <span>{{ household.partner()?.full_name || 'Pareja' }}</span>
                </div>
              } @else {
                <div class="invite-section">
                  <p class="invite-hint">Invita a tu pareja para compartir finanzas</p>
                  <div class="invite-form">
                    <ion-input
                      type="email"
                      aria-label="Correo de tu pareja"
                      [(ngModel)]="inviteEmail"
                      placeholder="correo@ejemplo.com"
                      class="invite-input"
                    ></ion-input>
                    <ion-button size="small" (click)="invitePartner()" [disabled]="!inviteEmail">
                      Invitar
                    </ion-button>
                  </div>
                </div>
              }

              <!-- Split Mode -->
              <div class="split-mode-section">
                <ion-label>Distribución de gastos compartidos</ion-label>
                <div class="segmented">
                  <button class="split-btn" [class.active]="household.splitMode() === 'proportional'" [attr.aria-pressed]="household.splitMode() === 'proportional'"
                    (click)="updateSplitMode('proportional')">
                    Proporcional
                  </button>
                  <button class="split-btn" [class.active]="household.splitMode() === '50-50'" [attr.aria-pressed]="household.splitMode() === '50-50'"
                    (click)="updateSplitMode('50-50')">
                    50/50
                  </button>
                </div>
                <p class="split-hint">
                  @if (household.splitMode() === 'proportional') {
                    Cada quien paga según su proporción de ingreso
                  } @else {
                    Los gastos compartidos se dividen a la mitad
                  }
                </p>
              </div>

              <!-- Leave -->
              <ion-button expand="block" fill="outline" color="danger" (click)="leaveHousehold()" class="leave-btn">
                <ion-icon aria-hidden="true" name="exit-outline" slot="start"></ion-icon>
                Salir del hogar
              </ion-button>
            </div>
          }
      </section>

      <!-- Account Section -->
      <section class="page-card blue">
          <div class="card-head">
            <span class="card-icon"><ion-icon aria-hidden="true" name="shield-outline"></ion-icon></span>
            <h2>Cuenta</h2>
          </div>

          <button type="button" class="row-action wide" (click)="changePassword()">Cambiar contraseña</button>
          <button type="button" class="row-action wide" (click)="logout()">
            <ion-icon aria-hidden="true" name="log-out-outline"></ion-icon>
            Cerrar sesión
          </button>
      </section>

      <!-- Privacy Section -->
      <section class="page-card">
          <div class="card-head">
            <span class="card-icon"><ion-icon aria-hidden="true" name="document-text-outline"></ion-icon></span>
            <h2>Privacidad</h2>
          </div>

          <ion-toggle class="measuring-toggle" justify="space-between"
            [checked]="measuring()" [disabled]="isSavingMeasuring()"
            (ionChange)="updateMeasuring($event.detail.checked)">
            Ayudar a mejorar la app
          </ion-toggle>
          <p class="privacy-hint">
            Mide acciones como crear un hogar o compartir un gasto. Nunca envía montos, nombres ni correos.
          </p>

          <a class="row-action wide" routerLink="/privacidad">Aviso de privacidad</a>
          <button type="button" class="row-action wide danger delete-account" (click)="deletion.confirm()">Eliminar mi cuenta</button>
      </section>

      <!-- App Info -->
      <div class="app-info">
        <p>Finanzarte v1.0.0</p>
        <p class="copyright">Hecho con ❤️ en México</p>
      </div>
      </main>
    </ion-content>
  `,
  styles: [`
    ion-list {
      padding: 0;
      margin-bottom: 16px;
    }

    ion-button {
      --border-radius: 10px;
      --box-shadow: none;
      font-weight: 600;
      letter-spacing: 0;
      text-transform: none;
    }

    .measuring-toggle {
      width: 100%;
      min-height: 44px;
      margin-top: 8px;
      font-size: 1rem;
    }

    .measuring-toggle::part(label) {
      white-space: normal;
    }

    .privacy-hint {
      margin: 0;
      color: var(--text-muted);
      font-size: 0.875rem;
    }

    .wide {
      width: 100%;
      margin-top: 12px;
      font-size: 0.9375rem;
      text-decoration: none;
    }

    ion-item {
      --padding-start: 0;
      --background: transparent;
    }

    .app-info {
      text-align: center;
      margin-top: 32px;
      padding: 16px;
    }

    .app-info p {
      margin: 0;
      color: var(--text-muted);
      font-size: 0.875rem;
    }

    .app-info .copyright {
      margin-top: 4px;
      font-size: 0.75rem;
    }

    /* Household Section */
    .household-empty {
      text-align: center;
    }

    .household-desc {
      color: var(--text-muted);
      font-size: 0.875rem;
      margin-bottom: 16px;
    }

    .invitations-section {
      margin-top: 16px;
      text-align: left;
    }

    .invitations-section h4 {
      font-size: 0.9rem;
      font-weight: 600;
      margin: 0 0 8px 0;
    }

    .invitation-card {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px;
      background: #f0f9ff;
      border-radius: 10px;
      margin-bottom: 8px;
    }

    .invitation-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .invitation-from {
      font-weight: 600;
      font-size: 0.875rem;
    }

    .invitation-household {
      font-size: 0.75rem;
      color: var(--text-muted);
    }

    .invitation-actions {
      display: flex;
      gap: 12px;
    }

    .household-info {
      margin-top: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .household-name-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .household-name {
      font-size: 1.1rem;
      font-weight: 600;
    }

    .partner-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px;
      background: #f0f9ff;
      color: #1f2937;
      border-radius: 10px;
      font-size: 0.9rem;
    }

    .crossed-card {
      padding: 12px;
      background: #fffbeb;
      color: #1f2937;
      border-radius: 10px;
      font-size: 0.875rem;
    }

    .crossed-card p {
      margin: 4px 0 8px;
      font-size: 0.8rem;
    }

    .invite-section {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .invite-hint {
      font-size: 0.8rem;
      color: var(--text-muted);
      margin: 0;
    }

    .invite-form {
      display: flex;
      gap: 8px;
      align-items: center;
    }

    .invite-input {
      flex: 1;
      --background: #f3f4f6;
      --padding-start: 12px;
      --border-radius: 8px;
      font-size: 0.875rem;
    }

    .split-mode-section {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .split-mode-section ion-label {
      font-size: 0.85rem;
      font-weight: 500;
    }

    .split-hint {
      font-size: 0.75rem;
      color: var(--text-muted);
      margin: 0;
      font-style: italic;
    }

    .leave-btn {
      margin-top: 8px;
    }
  `]
})
export class SettingsPage implements OnInit {
  fullName = '';
  inviteEmail = '';
  isSaving = signal(false);
  isSwitching = signal(false);
  measuring = signal(false);
  isSavingMeasuring = signal(false);

  constructor(
    public auth: AuthService,
    private profile: ProfileService,
    private expenses: ExpenseService,
    private savingsGoals: SavingsGoalService,
    public household: HouseholdService,
    private nav: NavController,
    private alertController: AlertController,
    private toastController: ToastController,
    public deletion: AccountDeletionService
  ) {
    addIcons({ personOutline, mailOutline, logOutOutline, shieldOutline, arrowBackOutline, homeOutline, peopleOutline, addOutline, checkmarkOutline, closeOutline, exitOutline, documentTextOutline });
    this.measuring.set(allowsMeasuring(this.auth.user()));
  }

  async ngOnInit(): Promise<void> {
    await Promise.all([
      this.loadProfile(),
      this.household.loadHousehold(),
      this.household.loadInvitations()
    ]);
  }

  goBack(): void {
    this.nav.navigateBack('/dashboard');
  }

  private async loadProfile(): Promise<void> {
    const profileData = await this.profile.loadProfile();
    if (profileData?.full_name) {
      this.fullName = profileData.full_name;
    }
  }

  async updateMeasuring(allowed: boolean): Promise<void> {
    if (allowed === this.measuring()) return;

    this.measuring.set(allowed);
    this.isSavingMeasuring.set(true);
    const { error } = await this.auth.saveConsent(measuringConsent(allowed));
    this.isSavingMeasuring.set(false);
    if (error) this.measuring.set(!allowed);

    const toast = await this.toastController.create({
      message: error
        ? 'No se pudo guardar. Intenta de nuevo.'
        : allowed ? 'Gracias por ayudar a mejorar la app' : 'Ya no medimos tu uso',
      duration: 2500,
      color: error ? 'danger' : 'success'
    });
    await toast.present();
  }

  async updateProfile(): Promise<void> {
    this.isSaving.set(true);

    const { error } = await this.profile.updateProfile({
      full_name: this.fullName.trim()
    });

    this.isSaving.set(false);

    const toast = await this.toastController.create({
      message: error ? 'Error al guardar' : 'Perfil actualizado',
      duration: 2000,
      color: error ? 'danger' : 'success'
    });
    await toast.present();
  }

  async changePassword(): Promise<void> {
    const alert = await this.alertController.create({
      header: 'Cambiar Contraseña',
      message: 'Te enviaremos un correo para restablecer tu contraseña.',
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Enviar',
          handler: async () => {
            const email = this.auth.user()?.email;
            if (email) {
              const { error } = await this.auth.resetPassword(email);

              const toast = await this.toastController.create({
                message: error
                  ? 'Error al enviar correo'
                  : 'Correo enviado. Revisa tu bandeja.',
                duration: 3000,
                color: error ? 'danger' : 'success'
              });
              await toast.present();
            }
          }
        }
      ]
    });

    await alert.present();
  }

  // Household methods
  async createHousehold(): Promise<void> {
    const alert = await this.alertController.create({
      header: 'Crear Hogar',
      inputs: [
        { name: 'name', type: 'text', placeholder: 'Nombre del hogar', value: 'Mi Hogar' }
      ],
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Crear',
          handler: async (data) => {
            const { error } = await this.household.createHousehold(data.name || 'Mi Hogar');
            const toast = await this.toastController.create({
              message: error ? error.message : 'Hogar creado',
              duration: 2000,
              color: error ? 'danger' : 'success'
            });
            await toast.present();
          }
        }
      ]
    });
    await alert.present();
  }

  async invitePartner(): Promise<void> {
    if (!this.inviteEmail) return;
    const email = this.inviteEmail.trim();
    const result = await this.household.invitePartner(email);
    const toast = await this.toastController.create({
      message: result.error ? result.error.message : 'Invitación creada',
      duration: 2000,
      color: result.error ? 'danger' : 'success'
    });
    await toast.present();

    if (!result.error) {
      const alert = await this.alertController.create({
        header: 'Avísale a tu pareja',
        message: `Verá la invitación al entrar a Finanzarte con ${email}. ¿Quieres mandarle un mensaje?`,
        buttons: [
          { text: 'No, gracias', role: 'cancel' },
          {
            text: 'Compartir',
            handler: () => {
              this.household.shareInvitation(email);
            }
          }
        ]
      });
      await alert.present();
      this.inviteEmail = '';
    }
  }

  async acceptInvitation(id: string): Promise<void> {
    const { error } = await this.household.acceptInvitation(id);
    const toast = await this.toastController.create({
      message: error ? error.message : 'Te uniste al hogar',
      duration: 2000,
      color: error ? 'danger' : 'success'
    });
    await toast.present();
  }

  async declineInvitation(id: string): Promise<void> {
    const { error } = await this.household.declineInvitation(id);
    const toast = await this.toastController.create({
      message: error ? error.message : 'Invitación rechazada',
      duration: 2000,
      color: error ? 'danger' : 'success'
    });
    await toast.present();
  }

  async switchHousehold(id: string): Promise<void> {
    const name = this.household.household()?.name || 'Mi Hogar';
    const alert = await this.alertController.create({
      header: `¿Borrar "${name}"?`,
      message: 'Te unirás al hogar de tu pareja. Tus ingresos, gastos y metas se conservan, pero tendrás que volver a marcar tus gastos compartidos.',
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Borrar y unirme',
          role: 'destructive',
          handler: async () => {
            this.isSwitching.set(true);
            const { error } = await this.household.switchToInvitation(id);
            this.isSwitching.set(false);
            const toast = await this.toastController.create({
              message: error ? error.message : 'Te uniste al hogar de tu pareja',
              duration: error ? 4000 : 2000,
              color: error ? 'danger' : 'success'
            });
            await toast.present();
          }
        }
      ]
    });
    await alert.present();
  }

  async keepHousehold(id: string): Promise<void> {
    const { error } = await this.household.declineInvitation(id);
    const toast = await this.toastController.create({
      message: error ? error.message : 'Te quedas en tu hogar. Si aún no invitas a tu pareja, hazlo aquí.',
      duration: 4000,
      color: error ? 'danger' : 'success'
    });
    await toast.present();
  }

  async updateSplitMode(mode: ExpenseSplitMode): Promise<void> {
    const { error } = await this.household.updateSplitMode(mode);
    if (error) {
      const toast = await this.toastController.create({
        message: 'No se pudo guardar el reparto. Intenta de nuevo.',
        duration: 2500,
        color: 'danger'
      });
      await toast.present();
    }
  }

  async leaveHousehold(): Promise<void> {
    const alert = await this.alertController.create({
      header: 'Salir del Hogar',
      message: 'Tus gastos personales se conservarán. Los gastos compartidos se desvinculan.',
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Salir',
          handler: async () => {
            const { error } = await this.household.leaveHousehold();
            const toast = await this.toastController.create({
              message: error ? error.message : 'Has salido del hogar',
              duration: 2000,
              color: error ? 'danger' : 'success'
            });
            await toast.present();
          }
        }
      ]
    });
    await alert.present();
  }

  async logout(): Promise<void> {
    const alert = await this.alertController.create({
      header: 'Cerrar Sesión',
      message: '¿Estás seguro de que deseas cerrar sesión?',
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Cerrar Sesión',
          handler: async () => {
            // Clear local data
            this.profile.clearProfile();
            this.expenses.clearExpenses();
            this.savingsGoals.clearData();
            this.household.clearData();

            // Sign out
            await this.auth.signOut();
          }
        }
      ]
    });

    await alert.present();
  }
}
