import { Component, OnInit, signal } from '@angular/core';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  IonContent,
  IonButton,
  IonItem,
  IonInput,
  IonInputPasswordToggle,
  IonText,
  IonSpinner,
  IonIcon,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { lockClosedOutline } from 'ionicons/icons';
import { AuthService } from '../../../core/services/auth.service';

@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    IonContent,
    IonButton,
    IonItem,
    IonInput,
    IonInputPasswordToggle,
    IonText,
    IonSpinner,
    IonIcon,
  ],
  template: `
    <ion-content [fullscreen]="true">
      <div class="login-page">
        <div class="login-container">
          <div class="logo-section">
            <div class="logo-box">
              <img src="assets/images/finanzarte_logo.jpeg" alt="Finanzarte" class="logo-img" />
            </div>
            <h1 class="app-title">Finanzarte</h1>
            <p class="app-subtitle">Nueva contraseña</p>
          </div>

          <div class="login-card">
            @if (!ready()) {
              <ion-spinner name="crescent"></ion-spinner>
            } @else if (!auth.isAuthenticated()) {
              <ion-text color="danger">
                <p>El enlace venció o ya se usó. Pide uno nuevo desde "¿Olvidaste tu contraseña?".</p>
              </ion-text>
              <ion-button expand="block" routerLink="/auth/login" class="submit-button">
                Ir a iniciar sesión
              </ion-button>
            } @else {
              <form [formGroup]="form" (ngSubmit)="onSubmit()">
                <ion-item lines="none" class="input-item">
                  <ion-icon aria-hidden="true" name="lock-closed-outline" slot="start"></ion-icon>
                  <ion-input type="password" formControlName="password"
                    placeholder="Nueva contraseña (mínimo 6)" autocomplete="new-password">
                    <ion-input-password-toggle slot="end"></ion-input-password-toggle>
                  </ion-input>
                </ion-item>

                <ion-item lines="none" class="input-item">
                  <ion-icon aria-hidden="true" name="lock-closed-outline" slot="start"></ion-icon>
                  <ion-input type="password" formControlName="confirmPassword"
                    placeholder="Confirmar contraseña" autocomplete="new-password">
                    <ion-input-password-toggle slot="end"></ion-input-password-toggle>
                  </ion-input>
                </ion-item>

                @if (errorMessage()) {
                  <ion-text color="danger" class="error-text">
                    <p>{{ errorMessage() }}</p>
                  </ion-text>
                }

                <ion-button type="submit" expand="block" class="submit-button"
                  [disabled]="!form.valid || isLoading()">
                  @if (isLoading()) {
                    <ion-spinner name="crescent"></ion-spinner>
                  } @else {
                    Guardar contraseña
                  }
                </ion-button>
              </form>
            }
          </div>
        </div>
      </div>
    </ion-content>
  `,
  styles: [
    `
      .login-page {
        min-height: 100%;
        background: linear-gradient(
          135deg,
          #4f6df5 0%,
          #8b5cf6 50%,
          #a855f7 100%
        );
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
      }

      .login-container {
        display: flex;
        flex-direction: column;
        align-items: center;
        width: 100%;
        max-width: 400px;
      }

      /* Logo Section */
      .logo-section {
        text-align: center;
        margin-bottom: 32px;
      }

      .logo-box {
        width: 80px;
        height: 80px;
        background: white;
        border-radius: 20px;
        display: flex;
        align-items: center;
        justify-content: center;
        margin: 0 auto 16px;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.1);
      }

      .logo-box .logo-img {
        width: 60px;
        height: 60px;
        object-fit: contain;
        border-radius: 8px;
      }

      .app-title {
        font-size: 2rem;
        font-weight: 600;
        color: white;
        margin: 0;
        letter-spacing: -0.5px;
      }

      .app-subtitle {
        color: rgba(255, 255, 255, 0.9);
        margin-top: 4px;
        font-size: 1rem;
      }

      /* Login Card */
      .login-card {
        background: white;
        border-radius: 24px;
        padding: 32px 24px;
        width: 100%;
        box-shadow: 0 20px 60px rgba(0, 0, 0, 0.15);
      }

      .input-item {
        --background: #f5f5f7;
        --border-radius: 12px;
        --padding-start: 16px;
        --padding-end: 16px;
        --min-height: 56px;
        margin-bottom: 16px;
      }

      .input-item ion-icon[slot='start'] {
        color: #9ca3af;
        margin-right: 12px;
        font-size: 20px;
      }

      .input-item ion-input {
        --color: #1f2937;
        --placeholder-color: #9ca3af;
        --placeholder-opacity: 1;
        font-size: 1rem;
      }

      ion-input-password-toggle {
        --show-password-icon-color: #4f6df5;
        --hide-password-icon-color: #4f6df5;
      }

      ion-input-password-toggle::part(icon) {
        color: #4361ee;
      }

      .error-text {
        display: block;
        text-align: center;
        margin-bottom: 16px;
      }

      .error-text p {
        margin: 0;
        font-size: 0.875rem;
      }

      .submit-button {
        --background: linear-gradient(135deg, #4f6df5 0%, #a855f7 100%);
        --background-hover: linear-gradient(135deg, #4361ee 0%, #9333ea 100%);
        --border-radius: 12px;
        --box-shadow: 0 4px 16px rgba(79, 109, 245, 0.4);
        height: 56px;
        font-weight: 600;
        font-size: 1rem;
        margin-top: 8px;
        text-transform: none;
        letter-spacing: 0;
      }
    `,
  ],
})
export class ResetPasswordPage implements OnInit {
  form: FormGroup;
  ready = signal(false);
  isLoading = signal(false);
  errorMessage = signal('');

  constructor(
    private fb: FormBuilder,
    public auth: AuthService,
    private router: Router,
  ) {
    addIcons({ lockClosedOutline });
    this.form = this.fb.group({
      password: ['', [Validators.required, Validators.minLength(6)]],
      confirmPassword: ['', [Validators.required]],
    });
  }

  async ngOnInit(): Promise<void> {
    await this.auth.waitForInit();
    this.ready.set(true);
  }

  async onSubmit(): Promise<void> {
    if (!this.form.valid) return;
    const { password, confirmPassword } = this.form.value;

    if (password !== confirmPassword) {
      this.errorMessage.set('Las contraseñas no coinciden');
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set('');
    const { error } = await this.auth.updatePassword(password);
    this.isLoading.set(false);

    if (error) {
      this.errorMessage.set(
        error.message.includes('different from the old')
          ? 'La nueva contraseña debe ser distinta a la anterior'
          : 'No se pudo guardar la contraseña. Intenta de nuevo o pide otro enlace.'
      );
      return;
    }
    this.router.navigate(['/dashboard']);
  }
}
