import { Injectable, signal, computed } from '@angular/core';
import { Router } from '@angular/router';
import { User, AuthError, Session } from '@supabase/supabase-js';
import { SupabaseService } from './supabase.service';
import { AnalyticsService } from './analytics.service';
import { environment } from '../../../environments/environment';
import { MOCK_USER } from '../../data/mock-data';
import { ConsentMetadata } from '../../data/privacy-notice';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private currentUser = signal<User | null>(null);
  private currentSession = signal<Session | null>(null);
  private initialized = signal(false);

  user = computed(() => this.currentUser());
  session = computed(() => this.currentSession());
  isAuthenticated = computed(() => !!this.currentUser());
  isInitialized = computed(() => this.initialized());
  /** The user arrived from a recovery email and has not set a new password yet. */
  mustResetPassword = signal(false);
  isDevMode = computed(() => (environment as any).devMode === true);

  private initPromise: Promise<void>;

  constructor(
    private supabase: SupabaseService,
    private analytics: AnalyticsService,
    private router: Router
  ) {
    this.mustResetPassword.set(this.supabase.openedFromRecovery);
    this.initPromise = this.initializeAuth();
  }

  async waitForInit(): Promise<void> {
    return this.initPromise;
  }

  private async initializeAuth(): Promise<void> {
    try {
      // Dev mode: auto-login with mock user
      if ((environment as any).devMode) {
        console.log('Dev mode enabled - using mock user');
        this.currentUser.set(MOCK_USER);
        return;
      }

      // Check if Supabase is configured
      if (!this.supabase.isConfigured) {
        console.warn('Auth: Supabase not configured, skipping initialization');
        return;
      }

      // Get initial session - wrapped in timeout to avoid blocking on mobile
      const sessionPromise = this.supabase.client.auth.getSession();
      const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000));

      const result = await Promise.race([sessionPromise, timeoutPromise]);

      if (result && 'data' in result) {
        const session = result.data.session;
        this.currentSession.set(session);
        this.currentUser.set(session?.user ?? null);
      }

      // Listen for auth changes
      this.supabase.client.auth.onAuthStateChange((event, session) => {
        // Also covers signing out from another tab.
        if (event === 'SIGNED_OUT' && this.currentUser()) {
          this.leaveApp();
          return;
        }
        this.currentSession.set(session);
        this.currentUser.set(session?.user ?? null);
      });
    } catch (error) {
      console.error('Auth initialization error:', error);
    } finally {
      this.initialized.set(true);
    }
  }

  async signUp(email: string, password: string, fullName: string, birthDate: string | null, consent: ConsentMetadata): Promise<{ error: AuthError | null }> {
    if ((environment as any).devMode) {
      this.currentUser.set({ ...MOCK_USER, email, user_metadata: { full_name: fullName, birth_date: birthDate, ...consent } });
      this.router.navigate(['/dashboard']);
      return { error: null };
    }

    if (!this.supabase.isConfigured) {
      return { error: { message: 'Supabase no configurado', status: 500 } as AuthError };
    }

    try {
      const { data, error } = await this.supabase.client.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName,
            birth_date: birthDate,
            ...consent
          }
        }
      });
      if (!error) this.trackSignUp(data.user);
      return { error };
    } catch (err: any) {
      // Fallback: try direct REST API
      return this.signUpDirect(email, password, fullName, birthDate, consent);
    }
  }

  async signIn(email: string, password: string): Promise<{ error: AuthError | null }> {
    if ((environment as any).devMode) {
      this.currentUser.set({ ...MOCK_USER, email });
      this.router.navigate(['/dashboard']);
      return { error: null };
    }

    if (!this.supabase.isConfigured) {
      return { error: { message: 'Supabase no configurado', status: 500 } as AuthError };
    }

    try {
      const { data, error } = await this.supabase.client.auth.signInWithPassword({
        email,
        password
      });

      if (!error && data?.session) {
        this.currentUser.set(data.user);
        this.currentSession.set(data.session);
        this.router.navigate(['/dashboard']);
      }

      return { error };
    } catch (err: any) {
      // Fallback: try direct REST API call
      return this.signInDirect(email, password);
    }
  }

  async signOut(): Promise<void> {
    if ((environment as any).devMode) {
      this.router.navigate(['/auth/login']);
      return;
    }

    try {
      if (this.supabase.isConfigured) {
        await this.supabase.client.auth.signOut();
      }
    } catch (error) {
      console.error('Sign out error:', error);
    }
    this.leaveApp();
  }

  private forgetSession(): void {
    Object.keys(localStorage)
      .filter(key => /^sb-.+-auth-token/.test(key))
      .forEach(key => localStorage.removeItem(key));
  }

  /** Reloads the app so the next person on this device finds nothing in memory. */
  leaveApp(): void {
    this.currentUser.set(null);
    this.currentSession.set(null);
    // Without connection Supabase keeps the session stored on the device.
    this.forgetSession();
    // The back button could bring back the previous page as it was.
    window.addEventListener('pageshow', event => {
      if (event.persisted) window.location.reload();
    });
    window.location.replace('/auth/login');
  }

  async resetPassword(email: string): Promise<{ error: AuthError | null }> {
    if ((environment as any).devMode) {
      return { error: null };
    }

    if (!this.supabase.isConfigured) {
      return { error: { message: 'Supabase no configurado', status: 500 } as AuthError };
    }

    try {
      const { error } = await this.supabase.client.auth.resetPasswordForEmail(email, {
        redirectTo: this.resetRedirectUrl
      });
      return { error };
    } catch (err: any) {
      // Fallback: direct REST API
      return this.resetPasswordDirect(email);
    }
  }

  async updatePassword(password: string): Promise<{ error: AuthError | null }> {
    if (!(environment as any).devMode) {
      try {
        const { error } = await this.supabase.client.auth.updateUser({ password });
        if (error) return { error };
      } catch (err: any) {
        return { error: { message: 'No se pudo conectar al servidor. Verifica tu conexión a internet.', status: 0 } as AuthError };
      }
    }
    this.mustResetPassword.set(false);
    return { error: null };
  }

  /** Keeps the person's answer to the privacy notice in their account. */
  async saveConsent(consent: Partial<ConsentMetadata>): Promise<{ error: Error | null }> {
    if ((environment as any).devMode) {
      this.currentUser.update(user => user && { ...user, user_metadata: { ...user.user_metadata, ...consent } });
      return { error: null };
    }

    try {
      const { data, error } = await this.supabase.client.auth.updateUser({ data: consent });
      if (error) return { error };
      this.currentUser.set(data.user);
      return { error: null };
    } catch (err: any) {
      return { error: err };
    }
  }

  /**
   * Deletes the account and everything in it. Then call leaveApp: signing out
   * here would reload the page before the person sees that it worked.
   */
  async deleteAccount(): Promise<{ error: Error | null }> {
    if ((environment as any).devMode) return { error: null };

    const userId = this.currentUser()?.id;
    try {
      const { error } = await this.supabase.client.rpc('delete_my_account');
      if (error) return { error: new Error(error.message) };
    } catch (err: any) {
      return { error: err };
    }

    localStorage.removeItem(`finanzarte-semana-${userId}`);
    localStorage.removeItem(`finanzarte-inicio-${userId}`);
    this.forgetSession();
    return { error: null };
  }

  /** For an email that already exists, Supabase answers with a made-up user without identities. */
  private trackSignUp(user: User | null): void {
    if (user?.identities?.length) this.analytics.track('registro', user);
  }

  private get resetRedirectUrl(): string {
    return window.location.origin + '/auth/reset-password';
  }

  // --- Direct REST API fallbacks for mobile compatibility ---

  private async signInDirect(email: string, password: string): Promise<{ error: AuthError | null }> {
    try {
      const response = await fetch(`${environment.supabase.url}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': environment.supabase.anonKey,
        },
        body: JSON.stringify({ email, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        return { error: { message: data.msg || data.error_description || 'Credenciales inválidas', status: response.status } as AuthError };
      }

      // Set session from direct API response
      if (data.access_token && data.user) {
        const session: Session = {
          access_token: data.access_token,
          refresh_token: data.refresh_token,
          expires_in: data.expires_in,
          expires_at: data.expires_at,
          token_type: data.token_type,
          user: data.user,
        };

        // Also set in Supabase client so subsequent calls work
        await this.supabase.client.auth.setSession({
          access_token: data.access_token,
          refresh_token: data.refresh_token,
        });

        this.currentUser.set(data.user);
        this.currentSession.set(session);
        this.router.navigate(['/dashboard']);
      }

      return { error: null };
    } catch (err: any) {
      return { error: { message: 'No se pudo conectar al servidor. Verifica tu conexión a internet.', status: 0 } as AuthError };
    }
  }

  private async signUpDirect(email: string, password: string, fullName: string, birthDate: string | null, consent: ConsentMetadata): Promise<{ error: AuthError | null }> {
    try {
      const response = await fetch(`${environment.supabase.url}/auth/v1/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': environment.supabase.anonKey,
        },
        body: JSON.stringify({
          email,
          password,
          data: { full_name: fullName, birth_date: birthDate, ...consent },
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        return { error: { message: data.msg || data.error_description || 'Error al registrarse', status: response.status } as AuthError };
      }

      // The API returns the user alone when the email still has to be confirmed.
      this.trackSignUp(data.user ?? data);

      return { error: null };
    } catch (err: any) {
      return { error: { message: 'No se pudo conectar al servidor. Verifica tu conexión a internet.', status: 0 } as AuthError };
    }
  }

  private async resetPasswordDirect(email: string): Promise<{ error: AuthError | null }> {
    try {
      const response = await fetch(`${environment.supabase.url}/auth/v1/recover?redirect_to=${encodeURIComponent(this.resetRedirectUrl)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': environment.supabase.anonKey,
        },
        body: JSON.stringify({ email }),
      });

      if (!response.ok) {
        const data = await response.json();
        return { error: { message: data.msg || 'Error al enviar correo', status: response.status } as AuthError };
      }

      return { error: null };
    } catch (err: any) {
      return { error: { message: 'No se pudo conectar al servidor. Verifica tu conexión a internet.', status: 0 } as AuthError };
    }
  }
}
