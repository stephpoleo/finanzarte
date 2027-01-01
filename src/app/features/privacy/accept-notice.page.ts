import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { IonButton, IonContent, IonSpinner } from '@ionic/angular/standalone';
import { AuthService } from '../../core/services/auth.service';
import { AccountDeletionService } from '../../core/services/account-deletion.service';
import { acceptedNotice } from '../../data/privacy-notice';
import { ConsentFieldsComponent } from './consent-fields.component';

/** Shown once to accounts that have not accepted the current notice. */
@Component({
  selector: 'app-accept-notice',
  standalone: true,
  imports: [IonButton, IonContent, IonSpinner, ConsentFieldsComponent],
  template: `
    <ion-content>
      <main class="page-cards">
        <section class="page-card">
          <h1>Tu privacidad en Finanzarte</h1>
          <p class="intro">Antes de continuar, revisa cómo cuidamos tus datos. Tu información sigue guardada.</p>

          <app-consent-fields [(accepted)]="accepted" [(measuring)]="measuring"></app-consent-fields>

          @if (errorMessage()) {
            <p class="error" role="alert">{{ errorMessage() }}</p>
          }

          <ion-button class="continue-button" expand="block" [disabled]="!accepted() || isSaving()" (click)="accept()">
            @if (isSaving()) {
              <ion-spinner name="crescent"></ion-spinner>
            } @else {
              Continuar
            }
          </ion-button>
        </section>

        <section class="page-card blue">
          <h2>¿No estás de acuerdo?</h2>
          <p class="intro">Puedes salir sin aceptar o eliminar tu cuenta.</p>
          <button type="button" class="row-action" (click)="auth.signOut()">Cerrar sesión</button>
          <button type="button" class="row-action danger" (click)="deletion.confirm()">Eliminar mi cuenta</button>
        </section>
      </main>
    </ion-content>
  `,
  styles: [`
    h1, h2 {
      margin: 0 0 8px;
      font-size: 1.375rem;
      font-weight: 600;
    }

    h2 {
      font-size: 1rem;
    }

    .intro {
      margin: 0 0 12px;
      line-height: 1.5;
    }

    .error {
      color: #b91c1c;
      font-size: 0.875rem;
    }

    .row-action {
      width: 100%;
      margin-top: 12px;
      font-size: 0.9375rem;
    }

    ion-button {
      --border-radius: 10px;
      --box-shadow: none;
      min-height: 48px;
      font-weight: 600;
      letter-spacing: 0;
      text-transform: none;
    }
  `],
})
export class AcceptNoticePage {
  readonly auth = inject(AuthService);
  readonly deletion = inject(AccountDeletionService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  accepted = signal(false);
  measuring = signal(false);
  isSaving = signal(false);
  errorMessage = signal('');

  async accept(): Promise<void> {
    this.isSaving.set(true);
    this.errorMessage.set('');
    const { error } = await this.auth.saveConsent(acceptedNotice(this.measuring()));
    this.isSaving.set(false);

    if (error) {
      this.errorMessage.set('No pudimos guardar tu respuesta. Revisa tu conexión e intenta de nuevo.');
      return;
    }
    await this.router.navigateByUrl(this.route.snapshot.queryParamMap.get('volver') || '/dashboard', { replaceUrl: true });
  }
}
