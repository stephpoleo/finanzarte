import { Injectable } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class SupabaseService {
  private supabase: SupabaseClient | null = null;
  private _isConfigured = false;

  /** True when the app was opened from a password recovery email. Read before
   *  createClient, which consumes and clears the URL hash. */
  readonly openedFromRecovery = new URLSearchParams(window.location.hash.slice(1)).get('type') === 'recovery';

  constructor() {
    this.initClient();
  }

  private initClient(): void {
    let url = environment.supabase.url;
    const key = environment.supabase.anonKey;

    // Resolve relative URLs (e.g., /sb-api) to absolute URLs for Supabase client
    if (url && url.startsWith('/')) {
      url = window.location.origin + url;
    }

    // Check if Supabase is configured with real credentials
    if (url && key && !url.includes('YOUR_SUPABASE') && !key.includes('YOUR_SUPABASE')) {
      try {
        this.supabase = createClient(url, key, {
          auth: {
            flowType: 'implicit',
            autoRefreshToken: true,
            persistSession: true,
            detectSessionInUrl: true,
          }
        });
        this._isConfigured = true;
      } catch (error) {
        console.warn('Failed to initialize Supabase client:', error);
        this._isConfigured = false;
      }
    } else {
      console.warn('Supabase not configured. Please update environment.ts with your Supabase credentials.');
      this._isConfigured = false;
    }
  }

  get client(): SupabaseClient {
    if (!this.supabase) {
      // Return a mock client that throws meaningful errors
      throw new Error('Supabase is not configured. Please update src/environments/environment.ts with your Supabase URL and anon key.');
    }
    return this.supabase;
  }

  get isConfigured(): boolean {
    return this._isConfigured;
  }
}
