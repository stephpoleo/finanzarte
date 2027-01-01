import { Component, effect, inject } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular/standalone';
import { AnalyticsService } from './core/services/analytics.service';
import { AuthService } from './core/services/auth.service';
import { HouseholdService } from './core/services/household.service';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  imports: [IonApp, IonRouterOutlet],
})
export class AppComponent {
  private analytics = inject(AnalyticsService);
  private auth = inject(AuthService);
  private household = inject(HouseholdService);

  constructor() {
    effect(() => this.trackReturn());
    // On a phone the app can stay open for days: coming back to it also counts.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.trackReturn();
    });
  }

  private trackReturn(): void {
    const user = this.auth.user();
    // Waits for the household, so the return counts for the couple too.
    if (user && this.household.loadStatus() === 'ready') {
      this.analytics.trackReturn(user, this.household.household()?.id);
    }
  }
}
