import { inject, Injectable, signal } from '@angular/core';
import { NavigationError } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';

const LAST_RELOAD = 'finanzarte-actualizada';
/** If a reload did not bring the new version, asking is better than reloading in circles. */
const MIN_BETWEEN_RELOADS = 60_000;
/** The text of each browser when a file of the app cannot be loaded */
const MISSING_FILE = /dynamically imported module|importing a module script failed|module script|ChunkLoadError/i;

/** Forms, questions and steps that are answered with buttons, or a file being chosen */
const IN_PROGRESS = 'form, app-first-steps, app-pay-schedule, input[type=file], ion-alert, ion-action-sheet, ion-loading';

/**
 * Keeps the app on its latest version. The phone saves the whole app, so without
 * this a fix only shows up one opening later. It reloads by itself when nobody is
 * using the app yet; otherwise it asks.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private sw = inject(SwUpdate, { optional: true });

  /** There is a new version and it was not safe to reload */
  asking = signal(false);

  private ready = false;
  /** Used at any time since it was opened, and since the user last came back to it */
  private everTouched = false;
  private touched = false;
  /** Only the fields that are still on a page matter */
  private typed = new Set<Element>();

  start(): void {
    // Capture: a component may stop the event
    for (const type of ['pointerdown', 'keydown', 'input', 'change'])
      document.addEventListener(type, event => this.onTouch(event), { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      this.touched = false;
      if (this.ready) this.apply();
      else this.check();
    });

    if (!this.sw?.isEnabled) return;
    this.sw.versionUpdates.subscribe(event => {
      if (event.type === 'VERSION_READY') this.apply();
    });
    // The phone deleted part of the saved app
    this.sw.unrecoverable.subscribe(() => this.apply());
    this.check();
  }

  /** The button of the notice */
  reload(): void {
    this.goTo(location.href);
  }

  later(): void {
    this.asking.set(false);
  }

  /** An old version asked for a page whose file is no longer published. */
  onNavigationError({ error, url }: NavigationError): void {
    if (!MISSING_FILE.test(String(error?.message ?? error)) || !navigator.onLine) return;
    if (this.isWriting() || this.justReloaded()) this.ask();
    else this.goTo(url);
  }

  private check(): void {
    // Without connection there is nothing to check
    if (this.sw?.isEnabled) this.sw.checkForUpdate().catch(() => undefined);
  }

  private apply(): void {
    this.ready = true;
    const notUsedYet = !this.everTouched || (!this.touched && !this.isWriting());
    // The recovery link works only once
    const canReload = notUsedYet && !location.pathname.startsWith('/auth/reset-password');
    if (canReload && !this.justReloaded()) this.goTo(location.href);
    else this.ask();
  }

  private ask(): void {
    this.ready = true;
    this.asking.set(true);
  }

  private onTouch(event: Event): void {
    this.everTouched = this.touched = true;
    if ((event.type === 'input' || event.type === 'change') && event.target instanceof Element) this.typed.add(event.target);
  }

  private isWriting(): boolean {
    for (const field of this.typed) if (!field.isConnected) this.typed.delete(field);
    return this.typed.size > 0 || !!document.querySelector(IN_PROGRESS);
  }

  private justReloaded(): boolean {
    return Date.now() - Number(sessionStorage.getItem(LAST_RELOAD) ?? 0) < MIN_BETWEEN_RELOADS;
  }

  private goTo(url: string): void {
    sessionStorage.setItem(LAST_RELOAD, String(Date.now()));
    const target = new URL(url, location.origin);
    // Going to the same address with a "#" would not load the page again
    if (target.href === location.href) location.reload();
    else location.assign(target.href);
  }
}
