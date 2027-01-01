/**
 * Qué seguro cubre el dinero en cada institución. La lista de la pantalla sale de
 * la base y no dice el tipo, así que se reconoce por nombre exacto. Lo que no esté
 * aquí se muestra como "Sin confirmar": no adivinar.
 * Revisado el 1 de enero de 2027 en el sitio de cada institución.
 */
export type DepositProtection = 'bank' | 'sofipo' | 'unknown';

const BY_NAME: Record<string, DepositProtection> = {
  // Bancos: IPAB, hasta 400,000 UDIS
  nu: 'bank', // blog.nu.com.mx (banco desde agosto de 2026)
  numexico: 'bank',
  uala: 'bank', // uala.mx
  // Sofipos: Fondo de Protección, hasta 25,000 UDIS
  fondeadora: 'sofipo', // fondeadora.com
  klar: 'sofipo', // klar.mx/soporte-faq
  stori: 'sofipo', // storicard.com
  finsus: 'sofipo', // finsus.mx
  kubo: 'sofipo', // ficha de su app (Ku-Bo Financiero, S.F.P.)
  kubofinanciero: 'sofipo',
  supertasas: 'sofipo', // crediclub.com (producto de Crediclub, S.F.P.)
};

export const PROTECTION_LABEL: Record<DepositProtection, string> = {
  bank: 'Banco: IPAB',
  sofipo: 'Sofipo: Fondo de Protección',
  unknown: 'Seguro sin confirmar',
};

export function depositProtection(name: string): DepositProtection {
  const key = name.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
  return Object.hasOwn(BY_NAME, key) ? BY_NAME[key] : 'unknown';
}
