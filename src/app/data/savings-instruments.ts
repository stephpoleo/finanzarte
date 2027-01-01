/**
 * Límite exento de ISR para los intereses de ahorro.
 */

import { UMA_DAILY } from './tax-tables';

export const UMA_ANNUAL = UMA_DAILY * 365;

// SAT tax-exempt limit for interest income from SOFIPOs
// Interest earnings up to 5 annual UMAs are exempt from ISR
export const TAX_EXEMPT_UMAS = 5;
export const TAX_EXEMPT_LIMIT = UMA_ANNUAL * TAX_EXEMPT_UMAS;
