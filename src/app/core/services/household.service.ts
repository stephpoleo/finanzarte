import { Injectable, signal, computed } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { AuthService } from './auth.service';
import { EnvironmentService } from './environment.service';
import { AnalyticsService } from './analytics.service';
import {
  Household,
  HouseholdMember,
  HouseholdInvitation,
  SharedExpense,
  HouseholdViewMode,
  HouseholdIncomeSummary,
  ExpenseSplitMode
} from '../../models/household.model';
import { Expense, IncomeSource } from '../../models';
import {
  MOCK_HOUSEHOLD,
  MOCK_HOUSEHOLD_MEMBERS,
  MOCK_HOUSEHOLD_SHARED_EXPENSES,
  MOCK_PARTNER_EXPENSES,
  MOCK_PARTNER_ALL_EXPENSES,
  MOCK_PARTNER_INCOME_SOURCES,
  MOCK_PARTNER_INCOME_TOTAL,
  MOCK_PARTNER_USER_ID,
  MOCK_USER_ID
} from '../../data/mock-data';

@Injectable({
  providedIn: 'root'
})
export class HouseholdService {
  // Core state
  private householdData = signal<Household | null>(null);
  private membersData = signal<HouseholdMember[]>([]);
  private invitationsData = signal<HouseholdInvitation[]>([]);
  private sharedExpenseIds = signal<Set<string>>(new Set());
  /** Shared expenses that the other person pays, not whoever added them */
  private paidByPartnerIds = signal<Set<string>>(new Set());
  private partnerSharedExpenses = signal<Expense[]>([]);
  private partnerAllExpenses = signal<Expense[]>([]);
  private partnerIncomeSources = signal<IncomeSource[]>([]);
  private partnerIncomeTotal = signal<number>(0);

  /** Whether the absence of a household is confirmed, still unknown, or failed to load */
  loadStatus = signal<'loading' | 'ready' | 'error'>('loading');

  /** Income, members and shared expenses arrived too. Without them no split is right. */
  detailLoaded = signal(false);

  // View mode toggle
  viewMode = signal<HouseholdViewMode>('personal');

  // Computed
  household = computed(() => this.householdData());
  members = computed(() => this.membersData());
  pendingInvitations = computed(() =>
    this.invitationsData().filter(i => i.status === 'pending')
  );
  allInvitations = computed(() => this.invitationsData());

  isInHousehold = computed(() => this.householdData() !== null);
  isHouseholdMode = computed(() => this.viewMode() === 'household' && this.isInHousehold());

  partner = computed(() => {
    const userId = this.env.getUserId();
    return this.membersData().find(m => m.user_id !== userId) || null;
  });

  /** Invitations the user can still act on: alone in a household they can switch, paired they cannot. */
  actionableInvitations = computed(() => {
    const household = this.householdData();
    if (!household) return this.loadStatus() === 'ready' ? this.pendingInvitations() : [];
    if (this.membersData().length !== 1) return [];
    return this.pendingInvitations().filter(i => i.household_id !== household.id);
  });

  splitMode = computed(() => this.householdData()?.expense_split_mode || 'proportional');

  /** Check if an expense is shared */
  isSharedExpense(expenseId: string): boolean {
    return this.sharedExpenseIds().has(expenseId);
  }

  /** Whether the person who did not add this shared expense is the one who pays it */
  isPaidByPartner(expenseId: string): boolean {
    return this.paidByPartnerIds().has(expenseId);
  }

  /** Get partner's shared expenses (visible in household mode) */
  getPartnerSharedExpenses = computed(() => this.partnerSharedExpenses());

  /** Get partner's total income (aggregate only, no details) */
  getPartnerIncome = computed(() => this.partnerIncomeTotal());

  /** Get partner's income sources (detailed breakdown) */
  getPartnerIncomeSources = computed(() => this.partnerIncomeSources());

  /** Get partner's all expenses (full list, not just shared) */
  getPartnerAllExpenses = computed(() => this.partnerAllExpenses());

  constructor(
    private supabase: SupabaseService,
    private auth: AuthService,
    private env: EnvironmentService,
    private analytics: AnalyticsService
  ) {
    if (this.env.isDevMode) {
      this.loadStatus.set('ready');
      this.detailLoaded.set(true);
      this.householdData.set(MOCK_HOUSEHOLD);
      this.membersData.set([...MOCK_HOUSEHOLD_MEMBERS]);
      this.sharedExpenseIds.set(new Set(MOCK_HOUSEHOLD_SHARED_EXPENSES.map(se => se.expense_id)));
      this.partnerSharedExpenses.set([...MOCK_PARTNER_EXPENSES]);
      this.partnerAllExpenses.set([...MOCK_PARTNER_ALL_EXPENSES]);
      this.partnerIncomeSources.set([...MOCK_PARTNER_INCOME_SOURCES]);
      this.partnerIncomeTotal.set(MOCK_PARTNER_INCOME_TOTAL);
    }
  }

  // ==================== Load Data ====================

  async loadHousehold(): Promise<void> {
    const access = this.env.checkAccess();
    if (access.mode === 'dev') return;
    if (access.mode === 'error') return;

    if (!this.householdData()) this.loadStatus.set('loading');

    // Load household membership
    const { data: memberData, error: memberError } = await this.supabase.client
      .from('household_members')
      .select('*, households(*)')
      .eq('user_id', access.userId)
      .maybeSingle();

    if (!memberData) {
      this.householdData.set(null);
      this.membersData.set([]);
      this.loadStatus.set(memberError ? 'error' : 'ready');
      this.detailLoaded.set(!memberError);
      return;
    }

    const household = (memberData as any).households as Household;
    this.householdData.set(household);
    this.loadStatus.set('ready');

    // Names come from the summary: RLS only lets users read their own profile.
    const [{ data: members }, { data: summaryData, error: summaryError }] = await Promise.all([
      this.supabase.client
        .from('household_members')
        .select('*')
        .eq('household_id', household.id),
      this.supabase.client
        .rpc('get_household_income_summary', { p_household_id: household.id })
    ]);
    const summary = summaryData as HouseholdIncomeSummary[] | null;

    if (members) {
      const names = new Map((summary || []).map(s => [s.user_id, s.full_name]));
      this.membersData.set(members.map((m: any) => ({
        ...m,
        full_name: names.get(m.user_id)
      })));
    }

    if (summary) {
      const partnerSummary = summary.find(s => s.user_id !== access.userId);
      this.partnerIncomeTotal.set(partnerSummary?.total_income || 0);
    }

    // Load shared expenses
    const sharedLoaded = await this.loadSharedExpenses(household.id);
    this.detailLoaded.set(!!members && !summaryError && sharedLoaded);

    // Load partner income and expenses detail
    await this.loadPartnerDetail(access.userId);
  }

  /** Resolves to whether everything arrived. */
  private async loadSharedExpenses(householdId: string): Promise<boolean> {
    const access = this.env.checkAccess();
    if (access.mode !== 'prod') return false;

    const { data } = await this.supabase.client
      .from('shared_expenses')
      .select('*')
      .eq('household_id', householdId);

    if (!data) return false;
    this.sharedExpenseIds.set(new Set(data.map((d: any) => d.expense_id)));
    this.paidByPartnerIds.set(new Set(data.filter((d: any) => d.paid_by_partner).map((d: any) => d.expense_id)));

    // Load partner's shared expenses
    const partnerId = this.partner()?.user_id;
    if (!partnerId) {
      this.partnerSharedExpenses.set([]);
      return true;
    }

    const { data: partnerExpenses } = await this.supabase.client
      .from('shared_expenses')
      .select('expenses(*)')
      .eq('household_id', householdId)
      .eq('user_id', partnerId);

    if (!partnerExpenses) return false;
    this.partnerSharedExpenses.set(
      partnerExpenses.map((pe: any) => pe.expenses).filter(Boolean)
    );
    return true;
  }

  private async loadPartnerDetail(myUserId: string): Promise<void> {
    const access = this.env.checkAccess();
    if (access.mode !== 'prod') return;

    const partnerId = this.partner()?.user_id;
    if (!partnerId) return;

    // Load partner's income sources
    const { data: incomes } = await this.supabase.client
      .from('income_sources')
      .select('*')
      .eq('user_id', partnerId);

    if (incomes) {
      this.partnerIncomeSources.set(incomes);
    }

    // Load partner's all expenses
    const { data: expenses } = await this.supabase.client
      .from('expenses')
      .select('*')
      .eq('user_id', partnerId);

    if (expenses) {
      this.partnerAllExpenses.set(expenses);
    }
  }

  async loadInvitations(): Promise<void> {
    const access = this.env.checkAccess();
    if (access.mode === 'dev') return;
    if (access.mode === 'error') return;

    const email = this.getEmail();
    if (!email) return;

    const { data, error } = await this.supabase.client
      .from('household_invitations')
      .select('*')
      .eq('invited_email', email)
      .eq('status', 'pending');

    if (error) console.error('Error loading invitations:', error.message);

    // An empty result also counts: it clears invitations that were cancelled.
    if (data) {
      this.invitationsData.set(data.map((inv: any) => ({
        ...inv,
        household_name: 'Hogar',
        invited_by_name: 'Tu pareja'
      })));
    }
  }

  private getEmail(): string | undefined {
    if (this.env.isDevMode) return 'dev@finanzarte.com';
    return this.auth.user()?.email;
  }

  // ==================== Create Household ====================

  async createHousehold(name: string = 'Mi Hogar'): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();

    if (access.mode === 'dev') {
      const household: Household = {
        id: 'dev-household-1',
        name,
        expense_split_mode: 'proportional',
        created_by: access.userId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      this.householdData.set(household);
      this.membersData.set([{
        id: 'dev-member-1',
        household_id: household.id,
        user_id: access.userId,
        role: 'owner',
        joined_at: new Date().toISOString(),
        full_name: 'Usuario de Prueba'
      }]);
      return { error: null };
    }

    if (access.mode === 'error') return { error: access.error };

    // Create household
    const { data: household, error: hError } = await this.supabase.client
      .from('households')
      .insert({ name, created_by: access.userId })
      .select()
      .single();

    if (hError || !household) {
      return { error: new Error(hError?.message || 'Error creating household') };
    }

    // Add creator as owner
    const { error: mError } = await this.supabase.client
      .from('household_members')
      .insert({
        household_id: household.id,
        user_id: access.userId,
        role: 'owner'
      });

    if (mError) {
      // Rollback household
      await this.supabase.client.from('households').delete().eq('id', household.id);
      return { error: new Error(mError.message) };
    }

    this.analytics.track('hogar_creado', access.userId);

    await this.loadHousehold();
    return { error: null };
  }

  // ==================== Invitations ====================

  async invitePartner(email: string): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();
    const household = this.householdData();

    if (!household) return { error: new Error('No estás en un hogar') };

    if (access.mode === 'dev') {
      // Simulate invitation in dev mode
      return { error: null };
    }

    if (access.mode === 'error') return { error: access.error };

    // The invitation is matched by email, so whether the account exists is not checked.
    const { error } = await this.supabase.client
      .from('household_invitations')
      .insert({
        household_id: household.id,
        invited_by: access.userId,
        invited_email: email.toLowerCase().trim()
      });

    if (error) {
      // Already invited (even if declined before): reopen that invitation.
      if (error.message.includes('duplicate')) {
        const { data: reopened, error: reopenError } = await this.supabase.client
          .from('household_invitations')
          .update({ status: 'pending', responded_at: null })
          .eq('household_id', household.id)
          .eq('invited_email', email.toLowerCase().trim())
          .select('id');
        if (reopenError || !reopened?.length) {
          return { error: new Error('Ya existe una invitación para este correo') };
        }
        this.analytics.track('invitacion_enviada', access.userId);
        return { error: null };
      }
      return { error: new Error(error.message) };
    }

    this.analytics.track('invitacion_enviada', access.userId);

    return { error: null };
  }

  /**
   * Share invitation via native Share API or WhatsApp fallback
   */
  async shareInvitation(email: string): Promise<void> {
    const household = this.householdData();
    const inviterName = this.auth.user()?.user_metadata?.['full_name'] || 'Tu pareja';
    const householdName = household?.name || 'Mi Hogar';

    const shareText = `${inviterName} te invitó a "${householdName}" en Finanzarte para llevar juntos sus finanzas en pareja.\n\nDescarga la app y regístrate con tu correo (${email}) para aceptar la invitación.\n\nhttps://finanzarte.vercel.app`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Invitación a Finanzarte',
          text: shareText
        });
      } catch (err: any) {
        // User cancelled share - that's ok
        if (err?.name !== 'AbortError') {
          console.warn('Share failed:', err);
        }
      }
    } else {
      // Fallback: open WhatsApp with pre-filled message
      const encoded = encodeURIComponent(shareText);
      window.open(`https://wa.me/?text=${encoded}`, '_blank');
    }
  }

  async acceptInvitation(invitationId: string): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();

    if (access.mode === 'dev') {
      // In dev mode, simulate accepting
      this.invitationsData.set([]);
      return { error: null };
    }

    if (access.mode === 'error') return { error: access.error };

    const { error } = await this.supabase.client
      .rpc('accept_household_invitation', {
        p_invitation_id: invitationId,
        p_user_id: access.userId
      });

    if (error) {
      return { error: new Error(error.message) };
    }

    this.analytics.track('invitacion_aceptada', access.userId);

    await this.loadHousehold();
    this.invitationsData.update(invs => invs.filter(i => i.id !== invitationId));
    return { error: null };
  }

  /**
   * Leave the user's own household, where they are alone, and join the inviter's.
   * Everything is checked again first: the partner may have just done the same.
   */
  async switchToInvitation(invitationId: string): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();
    if (access.mode === 'error') return { error: access.error };

    if (access.mode === 'prod') {
      const household = this.householdData();
      if (!household) return this.acceptInvitation(invitationId);

      const [members, invitation] = await Promise.all([
        this.supabase.client
          .from('household_members')
          .select('user_id')
          .eq('household_id', household.id),
        this.supabase.client
          .from('household_invitations')
          .select('id')
          .eq('id', invitationId)
          .eq('status', 'pending')
      ]);

      if (members.error || invitation.error) {
        return { error: new Error('No pudimos comprobar los hogares. Intenta de nuevo.') };
      }
      if (members.data.length !== 1) {
        await this.loadHousehold();
        return { error: new Error('Tu pareja ya se unió a tu hogar') };
      }
      if (!invitation.data.length) {
        await this.loadInvitations();
        return { error: new Error('Esa invitación ya no está disponible') };
      }
    }

    const left = await this.leaveHousehold();
    if (left.error) return left;

    const { error } = await this.acceptInvitation(invitationId);
    if (error) {
      await this.loadInvitations();
      return { error: new Error(`Saliste de tu hogar, pero no pudimos unirte al otro: ${error.message}`) };
    }
    return { error: null };
  }

  async declineInvitation(invitationId: string): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();

    if (access.mode === 'dev') {
      this.invitationsData.update(invs => invs.filter(i => i.id !== invitationId));
      return { error: null };
    }

    if (access.mode === 'error') return { error: access.error };

    const { error } = await this.supabase.client
      .from('household_invitations')
      .update({ status: 'declined', responded_at: new Date().toISOString() })
      .eq('id', invitationId);

    if (error) return { error: new Error(error.message) };

    this.invitationsData.update(invs => invs.filter(i => i.id !== invitationId));
    return { error: null };
  }

  // ==================== Household Management ====================

  async updateSplitMode(mode: ExpenseSplitMode): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();
    const household = this.householdData();
    if (!household) return { error: new Error('No household') };

    if (access.mode === 'dev') {
      this.householdData.set({ ...household, expense_split_mode: mode });
      return { error: null };
    }

    if (access.mode === 'error') return { error: access.error };

    const { data, error } = await this.supabase.client
      .from('households')
      .update({ expense_split_mode: mode, updated_at: new Date().toISOString() })
      .eq('id', household.id)
      .select('id');

    // RLS rejects an update by changing zero rows, without an error.
    if (error || !data?.length) {
      return { error: new Error(error?.message || 'No se pudo guardar el reparto') };
    }

    this.householdData.set({ ...household, expense_split_mode: mode });
    return { error: null };
  }

  async leaveHousehold(): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();
    const household = this.householdData();
    if (!household) return { error: new Error('No household') };

    if (access.mode === 'dev') {
      this.householdData.set(null);
      this.membersData.set([]);
      this.sharedExpenseIds.set(new Set());
      this.partnerSharedExpenses.set([]);
      this.partnerAllExpenses.set([]);
      this.partnerIncomeSources.set([]);
      this.partnerIncomeTotal.set(0);
      this.viewMode.set('personal');
      return { error: null };
    }

    if (access.mode === 'error') return { error: access.error };

    // Remove membership. A database trigger stops sharing this user's expenses
    // and deletes the household once it is empty.
    const { error } = await this.supabase.client
      .from('household_members')
      .delete()
      .eq('household_id', household.id)
      .eq('user_id', access.userId);

    if (error) return { error: new Error(error.message) };

    this.householdData.set(null);
    this.membersData.set([]);
    this.sharedExpenseIds.set(new Set());
    this.partnerSharedExpenses.set([]);
    this.partnerAllExpenses.set([]);
    this.partnerIncomeSources.set([]);
    this.partnerIncomeTotal.set(0);
    this.viewMode.set('personal');
    return { error: null };
  }

  // ==================== Shared Expenses ====================

  async toggleSharedExpense(expenseId: string): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();
    const household = this.householdData();
    if (!household) return { error: new Error('No household') };

    const isCurrentlyShared = this.sharedExpenseIds().has(expenseId);

    if (access.mode === 'dev') {
      this.sharedExpenseIds.update(set => {
        const newSet = new Set(set);
        if (isCurrentlyShared) {
          newSet.delete(expenseId);
        } else {
          newSet.add(expenseId);
        }
        return newSet;
      });
      return { error: null };
    }

    if (access.mode === 'error') return { error: access.error };

    if (isCurrentlyShared) {
      const { error } = await this.supabase.client
        .from('shared_expenses')
        .delete()
        .eq('expense_id', expenseId);

      if (!error) {
        this.sharedExpenseIds.update(set => {
          const newSet = new Set(set);
          newSet.delete(expenseId);
          return newSet;
        });
        // Who pays is stored with the shared mark, so it goes away too.
        this.paidByPartnerIds.update(ids => new Set([...ids].filter(id => id !== expenseId)));
      }
      return { error: error ? new Error(error.message) : null };
    } else {
      const { error } = await this.supabase.client
        .from('shared_expenses')
        .insert({
          household_id: household.id,
          expense_id: expenseId,
          user_id: access.userId
        });

      if (!error) {
        this.sharedExpenseIds.update(set => {
          const newSet = new Set(set);
          newSet.add(expenseId);
          return newSet;
        });
        this.analytics.track('gasto_compartido', access.userId);
      }
      return { error: error ? new Error(error.message) : null };
    }
  }

  /** Says who pays one of the user's own shared expenses. */
  async setPaidByPartner(expenseId: string, paidByPartner: boolean): Promise<{ error: Error | null }> {
    const access = this.env.checkAccess();
    if (access.mode === 'error') return { error: access.error };

    if (access.mode === 'prod') {
      const { data, error } = await this.supabase.client
        .from('shared_expenses')
        .update({ paid_by_partner: paidByPartner })
        .eq('expense_id', expenseId)
        .select('id');

      // RLS rejects an update by changing zero rows, without an error.
      if (error || !data?.length) {
        return { error: new Error(error?.message || 'No se pudo guardar quién paga') };
      }
    }

    this.paidByPartnerIds.update(ids => {
      const updated = new Set(ids);
      if (paidByPartner) updated.add(expenseId);
      else updated.delete(expenseId);
      return updated;
    });
    return { error: null };
  }

  // ==================== Household Budget Calculations ====================

  /**
   * Calculate the user's share of a shared expense based on split mode
   */
  calculateMyShare(expenseAmount: number, myIncome: number, partnerIncome: number): number {
    // Until someone joins, or after they leave, there is nobody to split it with.
    if (!this.partner()) return expenseAmount;
    const mode = this.splitMode();
    if (mode === '50-50') {
      return expenseAmount / 2;
    }
    // Proportional
    const totalIncome = myIncome + partnerIncome;
    if (totalIncome === 0) return expenseAmount / 2;
    return expenseAmount * (myIncome / totalIncome);
  }

  /**
   * Get combined household income
   */
  getCombinedIncome(myIncome: number): number {
    return myIncome + this.partnerIncomeTotal();
  }

  /**
   * Calculate available savings in household mode
   */
  calculateHouseholdAvailable(
    myIncome: number,
    myExpenses: Expense[],
  ): number {
    const partnerIncome = this.partnerIncomeTotal();
    let myPersonalExpenses = 0;
    let mySharedTotal = 0;

    for (const expense of myExpenses) {
      if (this.isSharedExpense(expense.id)) {
        mySharedTotal += this.calculateMyShare(expense.amount, myIncome, partnerIncome);
      } else {
        myPersonalExpenses += expense.amount;
      }
    }

    // Also add partner's shared expenses that I contribute to
    for (const expense of this.partnerSharedExpenses()) {
      mySharedTotal += this.calculateMyShare(expense.amount, myIncome, partnerIncome);
    }

    return Math.max(0, myIncome - myPersonalExpenses - mySharedTotal);
  }

  // ==================== Toggle & Clear ====================

  toggleViewMode(): void {
    this.viewMode.update(mode => mode === 'personal' ? 'household' : 'personal');
  }

  clearData(): void {
    if (this.env.isDevMode) {
      this.householdData.set(MOCK_HOUSEHOLD);
      this.membersData.set([...MOCK_HOUSEHOLD_MEMBERS]);
      this.sharedExpenseIds.set(new Set(MOCK_HOUSEHOLD_SHARED_EXPENSES.map(se => se.expense_id)));
      this.partnerSharedExpenses.set([...MOCK_PARTNER_EXPENSES]);
      this.partnerAllExpenses.set([...MOCK_PARTNER_ALL_EXPENSES]);
      this.partnerIncomeSources.set([...MOCK_PARTNER_INCOME_SOURCES]);
      this.partnerIncomeTotal.set(MOCK_PARTNER_INCOME_TOTAL);
    } else {
      this.loadStatus.set('loading');
      this.detailLoaded.set(false);
      this.householdData.set(null);
      this.membersData.set([]);
      this.invitationsData.set([]);
      this.sharedExpenseIds.set(new Set());
      this.partnerSharedExpenses.set([]);
      this.partnerAllExpenses.set([]);
      this.partnerIncomeSources.set([]);
      this.partnerIncomeTotal.set(0);
    }
    this.viewMode.set('personal');
  }
}
