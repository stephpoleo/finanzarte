import { Injectable } from '@angular/core';
import { User } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';
import { allowsMeasuring } from '../../data/privacy-notice';

/** Everything the app measures. Adding one requires updating the privacy notice. */
export type AnalyticsEvent =
  | 'registro'
  | 'hogar_creado'
  | 'invitacion_enviada'
  | 'invitacion_aceptada'
  | 'primer_gasto'
  | 'gasto_compartido'
  | 'regreso_semanal';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Sends a fixed list of usage events to PostHog.
 *
 * It calls the API directly instead of loading the PostHog SDK, which would add
 * the page address, device and referrer to every event. The signature is narrow
 * on purpose: an event carries the account id, the household id if there is one
 * and, for the weekly return, a week number. Never add amounts, names, emails or
 * expense names.
 *
 * It sends nothing without a key (local copies, previews) or without the
 * person's permission, which they can withdraw in Settings.
 */
@Injectable({
  providedIn: 'root'
})
export class AnalyticsService {
  private readonly key: string = (environment as any).posthogKey || '';
  private readonly enabled = !!this.key && (environment as any).devMode !== true;
  /** Return already counted, or on its way, while the app stays open. */
  private lastReturn = '';

  track(event: AnalyticsEvent, user: User | null, householdId?: string): void {
    // Not awaited: measuring must never delay or break what the user is doing.
    void this.send(event, user, householdId);
  }

  /** Counts, once per week, that the user came back a week or more after signing up. */
  trackReturn(user: User, householdId?: string): void {
    if (!this.enabled || !allowsMeasuring(user)) return;

    const week = Math.floor((Date.now() - Date.parse(user.created_at)) / WEEK_MS);
    if (!(week >= 1)) return;

    const storageKey = `finanzarte-semana-${user.id}`;
    const mark = `${user.id}:${week}`;
    try {
      if (this.lastReturn === mark || localStorage.getItem(storageKey) === String(week)) return;
    } catch {
      // Without storage we cannot tell repeats apart, so nothing is counted.
      return;
    }

    this.lastReturn = mark;
    // Remembered only once it arrives: opening the app offline must not lose the week.
    void this.send('regreso_semanal', user, householdId, week).then(sent => {
      if (sent) localStorage.setItem(storageKey, String(week));
      else this.lastReturn = '';
    });
  }

  private send(event: AnalyticsEvent, user: User | null, householdId?: string, week?: number): Promise<boolean> {
    if (!this.enabled || !user || !allowsMeasuring(user)) return Promise.resolve(false);

    return fetch('https://us.i.posthog.com/i/v0/e/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true,
      body: JSON.stringify({
        api_key: this.key,
        event,
        distinct_id: user.id,
        properties: {
          // No person profile and no location derived from the IP address.
          $process_person_profile: false,
          $geoip_disable: true,
          ...(householdId ? { hogar: householdId } : {}),
          ...(week === undefined ? {} : { semana: week })
        }
      })
    }).then(response => response.ok, () => false);
  }
}
