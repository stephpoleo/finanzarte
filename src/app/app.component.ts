import { Component, effect, inject } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular/standalone';
import { AnalyticsService } from './core/services/analytics.service';
import { AppUpdateService } from './core/services/app-update.service';
import { AuthService } from './core/services/auth.service';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrl: 'app.component.scss',
  imports: [IonApp, IonRouterOutlet],
})
export class AppComponent {
  private analytics = inject(AnalyticsService);
  private auth = inject(AuthService);
  update = inject(AppUpdateService);

  constructor() {
    this.update.start();
    effect(() => this.trackReturn());
    // On a phone the app can stay open for days: coming back to it also counts.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.trackReturn();
    });
  }

  private trackReturn(): void {
    const user = this.auth.user();
    if (user) this.analytics.trackReturn(user);
  }
}
