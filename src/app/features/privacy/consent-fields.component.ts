import { Component, model } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonCheckbox } from '@ionic/angular/standalone';
import { PRIVACY_CONTACT } from '../../data/privacy-notice';

/** Short notice and the two permissions. Both start unchecked: the law asks for express consent. */
@Component({
  selector: 'app-consent-fields',
  standalone: true,
  imports: [RouterLink, IonCheckbox],
  template: `
    <div class="short-notice">
      <p>
        <strong>{{ contact.responsible }}</strong>, con domicilio en {{ contact.address }}, usa tu nombre, correo,
        fecha de nacimiento y la información financiera que escribas para darte el servicio y, si creas un hogar,
        compartir con tu pareja lo que indica el aviso. No pedimos datos sensibles. Para limitar el uso de tus datos,
        escribe a {{ contact.email }}.
      </p>
      <a routerLink="/privacidad">Leer el aviso de privacidad completo</a>
    </div>

    <ion-checkbox class="consent-required" labelPlacement="end" justify="start" alignment="start"
      [checked]="accepted()" (ionChange)="accepted.set($event.detail.checked)">
      Leí el aviso de privacidad y acepto que Finanzarte use mis datos financieros para darme el servicio.
    </ion-checkbox>

    <ion-checkbox class="consent-measuring" labelPlacement="end" justify="start" alignment="start"
      [checked]="measuring()" (ionChange)="measuring.set($event.detail.checked)">
      Opcional: acepto que midan mi uso de la app para mejorarla, sin montos ni nombres.
    </ion-checkbox>
  `,
  // Dark text by default, for the white sign-up card. A page that follows dark mode sets the variables.
  styles: [`
    :host {
      display: block;
      margin: 8px 0;
      color: var(--consent-text, #1f2937);
    }

    .short-notice {
      font-size: 0.8125rem;
      line-height: 1.45;
      opacity: 0.85;
      overflow-wrap: anywhere;
    }

    .short-notice p {
      margin: 0;
    }

    .short-notice a {
      display: flex;
      align-items: center;
      min-height: 44px;
      color: var(--consent-link, #4361ee);
      font-size: 0.875rem;
      font-weight: 600;
    }

    ion-checkbox {
      width: 100%;
      min-height: 44px;
      padding: 8px 0;
      font-size: 0.875rem;
      line-height: 1.4;
      --size: 22px;
      --checkbox-background: var(--consent-box, #ffffff);
    }

    ion-checkbox::part(label) {
      white-space: normal;
      margin-inline-end: 0;
    }
  `],
})
export class ConsentFieldsComponent {
  readonly contact = PRIVACY_CONTACT;
  accepted = model(false);
  measuring = model(false);
}
