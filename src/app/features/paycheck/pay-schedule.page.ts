import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { IonContent, IonHeader, IonIcon, IonToolbar, NavController, ViewWillEnter } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline } from 'ionicons/icons';
import { IncomeSourceService } from '../../core/services/income-source.service';
import { PaycheckService } from '../../core/services/paycheck.service';
import { Payment } from '../../models';
import { PayHistoryComponent } from './pay-history.component';
import { PayScheduleComponent } from './pay-schedule.component';

/** The only place to change a salary from the start page: with a payslip or by hand. */
@Component({
  selector: 'app-pay-schedule-page',
  standalone: true,
  imports: [IonContent, IonHeader, IonIcon, IonToolbar, PayHistoryComponent, PayScheduleComponent],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar class="page-toolbar">
        <div class="page-top">
          <button type="button" class="row-action" aria-label="Volver al inicio" (click)="goBack()">
            <ion-icon aria-hidden="true" name="arrow-back-outline"></ion-icon>
          </button>
          <div>
            <h1>Tu sueldo</h1>
            <p>Con tu recibo o a mano</p>
          </div>
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="page-cards">
        @if (loading()) {
          <p class="card-note" role="status">Cargando tu sueldo…</p>
        } @else if (!paycheck.ready()) {
          <section class="page-card" role="alert">
            <h2>No pudimos cargar tu sueldo</h2>
            <p class="card-note">Revisa tu conexión e intenta de nuevo.</p>
            <button type="button" class="primary-btn" (click)="load()">Reintentar</button>
          </section>
        } @else {
          <section class="page-card">
            <app-pay-schedule [source]="source()" [suggestedName]="name" (saved)="saved()" (cancelled)="goBack()" />
          </section>
          @if (source(); as income) {
            <section class="page-card" aria-labelledby="history-title">
              <app-pay-history [source]="income" (added)="addPayment($event)" />
            </section>
          }
        }
      </main>
    </ion-content>
  `,
  styleUrl: './paycheck-form.scss'
})
export class PaySchedulePage implements ViewWillEnter {
  paycheck = inject(PaycheckService);
  private incomeSources = inject(IncomeSourceService);
  private nav = inject(NavController);

  /** The income in the address, or "nuevo" to add a salary */
  private id = inject(ActivatedRoute).snapshot.paramMap.get('id');
  /** Not in the address: names stay out of it */
  name: string = inject(Router).getCurrentNavigation()?.extras.state?.['name'] ?? '';
  loading = signal(true);
  source = computed(() => this.incomeSources.incomeSources().find(s => s.id === this.id) ?? null);

  constructor() {
    addIcons({ arrowBackOutline });
  }

  ionViewWillEnter(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    await this.paycheck.load();
    // An income that is gone must not turn into a new one.
    if (this.paycheck.ready() && this.id !== 'nuevo' && !this.source()) {
      this.goBack();
      return;
    }
    this.loading.set(false);
  }

  private schedule = viewChild(PayScheduleComponent);

  /** The answer to confirm is above the list */
  addPayment({ pay_date, amount }: Payment): void {
    this.schedule()?.addPayment(pay_date, amount);
  }

  /** What changed for good wins over this payment's correction. */
  async saved(): Promise<void> {
    await this.paycheck.removeCorrection();
    this.goBack();
  }

  goBack(): void {
    this.nav.navigateBack('/dashboard');
  }
}
