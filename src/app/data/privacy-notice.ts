import { User } from '@supabase/supabase-js';

/**
 * Who answers for the data. Only the owner of the app can fill these in.
 * While one says PENDIENTE, scripts/generate-env.js refuses to build for production.
 */
export const PRIVACY_CONTACT = {
  responsible: '[PENDIENTE: nombre completo de quien responde por la app]',
  address: '[PENDIENTE: domicilio completo, con país]',
  email: '[PENDIENTE: correo de privacidad]',
  dataRegion: '[PENDIENTE: país o región de Supabase]',
};

/** Change it when the notice changes in substance: everyone is asked to accept again. */
export const PRIVACY_VERSION = '2027-01-01';
export const PRIVACY_DATE = '1 de enero de 2027';

/** Kept in the account (Supabase user_metadata), so it follows the person to any device. */
export interface ConsentMetadata {
  aviso_version: string;
  aviso_aceptado_en: string;
  medicion: boolean;
  medicion_cambiada_en: string;
}

export function hasAcceptedNotice(user: User | null): boolean {
  return user?.user_metadata?.['aviso_version'] === PRIVACY_VERSION;
}

export function allowsMeasuring(user: User | null): boolean {
  return hasAcceptedNotice(user) && user?.user_metadata?.['medicion'] === true;
}

export function measuringConsent(allowed: boolean): Pick<ConsentMetadata, 'medicion' | 'medicion_cambiada_en'> {
  return { medicion: allowed, medicion_cambiada_en: new Date().toISOString() };
}

export function acceptedNotice(measuring: boolean): ConsentMetadata {
  return {
    aviso_version: PRIVACY_VERSION,
    aviso_aceptado_en: new Date().toISOString(),
    ...measuringConsent(measuring),
  };
}
