import { Component } from '@angular/core';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';
import { PRIVACY_CONTACT, PRIVACY_DATE } from '../../data/privacy-notice';

@Component({
  selector: 'app-privacy-notice',
  standalone: true,
  imports: [IonBackButton, IonButtons, IonContent, IonHeader, IonTitle, IonToolbar],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/dashboard" text="Volver"></ion-back-button>
        </ion-buttons>
        <ion-title>Privacidad</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content class="ion-padding">
      <!-- Focusable so the keyboard can scroll it -->
      <article tabindex="0">
        <h1>Aviso de privacidad integral</h1>
        <p>Última actualización: {{ date }}</p>

        <h2>1. Quién cuida tus datos</h2>
        <p>
          <strong>{{ contact.responsible }}</strong>, con domicilio en {{ contact.address }}, es responsable de los
          datos personales que nos das al usar Finanzarte. Para cualquier tema de privacidad, escribe a
          <strong>{{ contact.email }}</strong>.
        </p>

        <h2>2. Qué datos usamos</h2>
        <ul>
          <li><strong>De tu cuenta:</strong> nombre, correo, fecha de nacimiento y contraseña. La contraseña se guarda cifrada y no podemos verla. También guardamos qué versión de este aviso aceptaste y cuándo.</li>
          <li><strong>Financieros y patrimoniales, los que tú escribes:</strong> ingresos y sueldo, cada cuándo y cuánto te pagan, los pagos que corriges, gastos, deudas y tarjetas (saldo, límite, tasa y fechas), ahorros y metas, inversiones, fondo de emergencia y datos para tu retiro.</li>
          <li><strong>De tu hogar:</strong> con quién lo compartes, qué gastos y metas compartes, cómo los dividen, quién paga cada gasto y lo que marcas como ya pasado a tu pareja, con su monto y mes.</li>
          <li><strong>De tu recibo de nómina, si decides usarlo:</strong> cada cuándo y cuánto te pagan, solo cuando lo confirmas. El archivo se lee en tu teléfono: no lo recibimos ni lo guardamos.</li>
          <li><strong>De la persona que invitas:</strong> su correo. Invítala solo si está de acuerdo.</li>
          <li><strong>De uso, si lo aceptas:</strong> las acciones que se describen en la sección 5.</li>
        </ul>
        <p>No pedimos números de tarjeta, claves bancarias ni acceso a tu banco. Tampoco pedimos datos sensibles, como salud, religión o preferencia sexual. Te pedimos no escribirlos en nombres de gastos ni en notas.</p>
        <p>Finanzarte es para mayores de 18 años.</p>

        <h2>3. Para qué los usamos</h2>
        <p><strong>Necesario para que la app funcione:</strong></p>
        <ul>
          <li>Crear tu cuenta, iniciar sesión y recuperar tu contraseña.</li>
          <li>Guardar y calcular tu presupuesto, cuánto puedes gastar hasta tu próximo pago, deudas, ahorros, inversiones y retiro.</li>
          <li>Compartir gastos y metas con tu pareja, si creas un hogar o te unes a uno.</li>
          <li>Proteger la app y atender tus solicitudes.</li>
        </ul>
        <p><strong>Opcional, requiere tu consentimiento y puedes negarte:</strong></p>
        <ul>
          <li>Medir el uso de la app para mejorarla, como se explica en la sección 5.</li>
        </ul>
        <p>Negarte a lo opcional no afecta tu cuenta. No vendemos tus datos ni los usamos para publicidad.</p>

        <h2>4. Qué ve tu pareja</h2>
        <p>Si compartes un hogar, tu pareja puede ver tu nombre, tu ingreso mensual total, los gastos que marques como compartidos, quién los paga y en qué quincena, el dinero que marques como ya pasado y las metas de ahorro compartidas, con sus aportaciones. También puede modificar esas metas.</p>
        <p>Tus demás gastos, tus deudas, tus inversiones, cada cuándo te pagan y los pagos que corriges no se le muestran. Al salir del hogar, dejas de compartir tus gastos y tus metas.</p>

        <h2>5. Cómo medimos el uso</h2>
        <p>Solo si lo aceptas, usamos PostHog para saber si la app sirve. Registramos únicamente estas acciones: registro, hogar creado, invitación enviada, invitación aceptada, primer gasto, gasto compartido y regreso a la semana.</p>
        <p>Cada registro lleva la fecha y hora, un código interno de tu cuenta y, si tienes un hogar, el código interno del hogar. Con el código del hogar contamos parejas y no solo personas. Los códigos no muestran tu nombre, pero nosotros sí podríamos relacionarlos contigo. En el regreso también enviamos el número de semana desde tu registro.</p>
        <p>No enviamos a PostHog montos, nombres, correos ni nombres de gastos. No grabamos tu pantalla, no registramos todo lo que tocas y no usamos cookies de PostHog. PostHog recibe tu dirección IP al conectarse, como cualquier servicio en internet, pero está configurado para descartarla y no calcular tu ubicación.</p>
        <p>En tu teléfono guardamos un número de semana para no contar dos veces el mismo regreso, y una marca para no repetirte las preguntas de inicio.</p>

        <h2>6. Con quién trabajamos</h2>
        <p>Estos proveedores tratan datos por nuestra cuenta, solo para dar el servicio:</p>
        <ul>
          <li><strong>Supabase:</strong> cuentas, base de datos y correos de acceso. Datos guardados en {{ contact.dataRegion }}.</li>
          <li><strong>Vercel:</strong> publica la app y transmite la información entre tu teléfono y la base de datos.</li>
          <li><strong>PostHog:</strong> medición de uso, con servidores en Estados Unidos.</li>
        </ul>
        <p>No transferimos tus datos a otros terceros, salvo que una autoridad competente lo exija conforme a la ley. Si eso cambia, te avisaremos y te pediremos permiso cuando la ley lo requiera.</p>
        <p>Al crear un hogar o unirte a uno, aceptas que tu pareja vea lo que indica la sección 4. Si no lo aceptas, puedes usar Finanzarte sin hogar.</p>

        <h2>7. Cuánto tiempo los guardamos</h2>
        <p>Mientras tengas cuenta. Si la eliminas desde la app, borramos tu cuenta y tus datos en ese momento, y las copias de seguridad se eliminan cuando vencen. Si nos pides la cancelación por correo, bloqueamos tus datos y después los borramos, salvo lo que la ley nos obligue a conservar.</p>
        <p>Los registros de uso ya enviados a PostHog no se borran solos al eliminar tu cuenta. Si quieres que también los borremos, pídelo por correo antes de eliminarla, para que podamos encontrarlos.</p>

        <h2>8. Cómo limitar el uso o retirar tu consentimiento</h2>
        <ul>
          <li><strong>Medición de uso:</strong> apágala en Ajustes, en Privacidad.</li>
          <li><strong>Lo que ve tu pareja:</strong> deja de compartir en Ajustes, en Salir del hogar.</li>
          <li><strong>Tus datos financieros:</strong> la app funciona con ellos. Para retirar tu consentimiento, elimina tu cuenta en Ajustes, en Privacidad.</li>
        </ul>
        <p>También puedes escribir a <strong>{{ contact.email }}</strong> desde el correo de tu cuenta. Retirar el consentimiento no cambia lo que se hizo antes con tu permiso.</p>

        <h2>9. Tus derechos</h2>
        <p>Puedes pedir acceso a tus datos, rectificarlos, cancelarlos u oponerte a su uso (derechos ARCO). {{ contact.responsible }} atiende las solicitudes en <strong>{{ contact.email }}</strong>. Incluye:</p>
        <ol>
          <li>Tu nombre y un medio para responderte.</li>
          <li>Un documento que acredite tu identidad o la de quien te representa.</li>
          <li>El derecho que quieres ejercer y los datos a los que se refiere.</li>
          <li>Si quieres corregir algo, el cambio y un documento que lo respalde.</li>
        </ol>
        <p>Respondemos en un máximo de 20 días hábiles. Si tu solicitud procede, la cumplimos en los 15 días hábiles siguientes. La ley permite ampliar cada plazo una sola vez, por el mismo tiempo y con justificación. Es gratis, salvo posibles costos de copias o envío. Enviamos el acceso a tus datos por correo electrónico.</p>
        <p>Si no respondemos o no estás de acuerdo, puedes acudir a la Secretaría Anticorrupción y Buen Gobierno dentro de los 15 días hábiles siguientes a nuestra respuesta, o cuando venza nuestro plazo para responder.</p>

        <h2>10. Seguridad</h2>
        <p>Protegemos tus datos con conexión cifrada y con reglas que limitan quién puede ver cada registro. Si una falla de seguridad afecta de forma significativa tus derechos, te avisaremos de inmediato por correo.</p>

        <h2>11. Cambios a este aviso</h2>
        <p>Publicaremos aquí cualquier cambio, con su fecha. Si el cambio es importante, te pediremos aceptarlo de nuevo dentro de la app.</p>
      </article>
    </ion-content>
  `,
  styles: [`
    ion-content {
      --background: #ffffff;
      color: #1f2937;
    }

    article {
      max-width: 640px;
      margin: 0 auto;
      padding-bottom: 48px;
      line-height: 1.55;
      overflow-wrap: anywhere;
    }

    article:focus:not(:focus-visible) {
      outline: none;
    }

    h1 {
      font-size: 1.5rem;
      font-weight: 600;
      margin: 8px 0;
    }

    h2 {
      font-size: 1.125rem;
      font-weight: 600;
      margin: 28px 0 8px;
    }

    p {
      margin: 0 0 12px;
    }

    ul, ol {
      margin: 0 0 12px;
      padding-left: 20px;
    }

    li {
      margin-bottom: 8px;
    }

    ion-back-button {
      --min-height: 44px;
      --min-width: 44px;
    }
  `],
})
export class PrivacyNoticePage {
  readonly contact = PRIVACY_CONTACT;
  readonly date = PRIVACY_DATE;
}
