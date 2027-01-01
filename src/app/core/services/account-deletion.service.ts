import { Injectable, inject } from '@angular/core';
import { AlertController } from '@ionic/angular/standalone';
import { AuthService } from './auth.service';

const CONFIRM_WORD = 'ELIMINAR';

/** Asks twice and deletes the account with everything in it. */
@Injectable({
  providedIn: 'root'
})
export class AccountDeletionService {
  private auth = inject(AuthService);
  private alerts = inject(AlertController);

  async confirm(): Promise<void> {
    const alert = await this.alerts.create({
      header: '¿Eliminar tu cuenta?',
      message: `Se borrarán tus ingresos, gastos, deudas, ahorros e inversiones. Si compartes un hogar, también se borrarán las metas que creaste y tus aportaciones a las de tu pareja. No se puede deshacer. Para confirmar, escribe ${CONFIRM_WORD}.`,
      inputs: [{ name: 'word', type: 'text', placeholder: CONFIRM_WORD, attributes: { autocapitalize: 'characters', autocomplete: 'off', 'aria-label': `Escribe ${CONFIRM_WORD}` } }],
      buttons: [
        { text: 'Conservar mi cuenta', role: 'cancel' },
        {
          text: 'Eliminar',
          role: 'destructive',
          handler: ({ word }) => {
            // Returning false keeps the question open.
            if (String(word).trim().toUpperCase() !== CONFIRM_WORD) return false;
            void this.delete();
            return true;
          }
        }
      ]
    });
    await alert.present();
  }

  private async delete(): Promise<void> {
    const { error } = await this.auth.deleteAccount();
    const alert = await this.alerts.create({
      header: error ? 'No pudimos eliminar tu cuenta' : 'Tu cuenta se eliminó',
      message: error
        ? 'No se borró nada. Revisa tu conexión e intenta de nuevo. Si sigue fallando, escribe al correo del aviso de privacidad.'
        : 'Borramos tu cuenta y tus datos.',
      backdropDismiss: false,
      buttons: ['Entendido']
    });
    await alert.present();
    if (error) return;

    await alert.onDidDismiss();
    // A full reload leaves nothing of the deleted account in memory.
    window.location.assign('/auth/login');
  }
}
