import { Injectable } from '@angular/core';
import { AlertController, ToastController } from '@ionic/angular/standalone';

export interface ConfirmDeleteOptions {
  /** What is being deleted, as the user named it */
  name: string;
  /** Consequence, in one sentence */
  detail?: string;
  action: () => Promise<{ error: Error | null } | void>;
}

/** Asks before deleting, and says so if the deletion fails. */
@Injectable({ providedIn: 'root' })
export class ConfirmDeleteService {
  constructor(
    private alerts: AlertController,
    private toasts: ToastController
  ) {}

  /** Resolves to true only if the user confirmed and the deletion succeeded. */
  async ask({ name, detail, action }: ConfirmDeleteOptions): Promise<boolean> {
    const alert = await this.alerts.create({
      header: `¿Borrar "${name}"?`,
      message: detail ?? 'No se puede deshacer.',
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Borrar', role: 'destructive' }
      ]
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'destructive') return false;

    const result = await action();
    if (!result?.error) return true;

    const toast = await this.toasts.create({
      message: 'No se pudo borrar. Revisa tu conexión e intenta de nuevo.',
      duration: 3000,
      position: 'bottom',
      color: 'danger'
    });
    await toast.present();
    return false;
  }
}
