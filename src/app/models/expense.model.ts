export type ExpenseType = 'fixed' | 'variable';

export type ExpenseCategory =
  | 'rent'
  | 'utilities'
  | 'subscriptions'
  | 'loans'
  | 'food'
  | 'transport'
  | 'entertainment'
  | 'health'
  | 'education'
  | 'other';

/** Half of the month in which an expense is paid; 'both' splits it in two equal parts. */
export type PayPeriod = 'first' | 'second' | 'both';

export interface Expense {
  id: string;
  user_id: string;
  name: string;
  amount: number;
  type: ExpenseType;
  category: ExpenseCategory;
  /** Missing means 'both' */
  pay_period?: PayPeriod;
  created_at: string;
  updated_at: string;
}

export const EXPENSE_CATEGORIES: { value: ExpenseCategory; label: string; icon: string }[] = [
  { value: 'rent', label: 'Renta', icon: 'home-outline' },
  { value: 'utilities', label: 'Servicios', icon: 'flash-outline' },
  { value: 'subscriptions', label: 'Suscripciones', icon: 'card-outline' },
  { value: 'loans', label: 'Préstamos', icon: 'cash-outline' },
  { value: 'food', label: 'Alimentación', icon: 'restaurant-outline' },
  { value: 'transport', label: 'Transporte', icon: 'car-outline' },
  { value: 'entertainment', label: 'Entretenimiento', icon: 'game-controller-outline' },
  { value: 'health', label: 'Salud', icon: 'medical-outline' },
  { value: 'education', label: 'Educación', icon: 'school-outline' },
  { value: 'other', label: 'Otros', icon: 'ellipsis-horizontal-outline' }
];

// Distinct hues per category. Cyan and amber are reserved for Fondo de
// Emergencia and Ahorro a Largo Plazo (heroes), so utilities and health
// use neighbouring but distinct hues to avoid collisions in the donut.
export const EXPENSE_CATEGORY_COLORS: Record<ExpenseCategory, string> = {
  rent: '#ef4444',
  utilities: '#eab308',
  subscriptions: '#a855f7',
  loans: '#db2777',
  food: '#22c55e',
  transport: '#3b82f6',
  entertainment: '#f97316',
  health: '#0ea5e9',
  education: '#6366f1',
  other: '#64748b'
};
