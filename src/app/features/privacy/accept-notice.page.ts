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
    <ion-content class="ion-padding">
      <main>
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

        <p class="decline">¿No estás de acuerdo? Puedes salir sin aceptar o eliminar tu cuenta.</p>
        <ion-button expand="block" fill="outline" (click)="auth.signOut()">Cerrar sesión</ion-button>
        <ion-button expand="block" fill="clear" color="danger" (click)="deletion.confirm()">Eliminar mi cuenta</ion-button>
      </main>
    </ion-content>
  `,
  styles: [`
    main {
      max-width: 480px;
      margin: 0 auto;
      padding: 24px 0;
    }

    h1 {
      margin: 0 0 8px;
      font-size: 1.5rem;
      font-weight: 600;
    }

    .intro {
      margin: 0 0 16px;
      line-height: 1.5;
    }

    .decline {
      margin: 28px 0 8px;
      font-size: 0.875rem;
      color: #4b5563;
    }

    .error {
      color: #b91c1c;
      font-size: 0.875rem;
    }

    ion-button {
      min-height: 48px;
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
