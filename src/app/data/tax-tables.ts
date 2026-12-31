// Año fiscal de estas tablas. Es el único lugar donde se escribe el año:
// las pantallas lo leen de aquí.
export const TAX_YEAR = 2027;

// Tarifa mensual de ISR: Anexo 8 de la RMF 2027, apartado B, fracción V (DOF 29/12/2026).
// Sin cambios frente a 2026.
// https://dof.gob.mx/nota_detalle.php?codigo=5809324&fecha=29/12/2026
export interface TaxBracket {
  lowerLimit: number;
  upperLimit: number;
  fixedFee: number;
  rate: number; // Percentage as decimal
}

export const ISR_MONTHLY_BRACKETS: TaxBracket[] = [
  { lowerLimit: 0.01, upperLimit: 844.59, fixedFee: 0, rate: 0.0192 },
  { lowerLimit: 844.60, upperLimit: 7168.51, fixedFee: 16.22, rate: 0.064 },
  { lowerLimit: 7168.52, upperLimit: 12598.02, fixedFee: 420.95, rate: 0.1088 },
  { lowerLimit: 12598.03, upperLimit: 14644.64, fixedFee: 1011.68, rate: 0.16 },
  { lowerLimit: 14644.65, upperLimit: 17533.64, fixedFee: 1339.14, rate: 0.1792 },
  { lowerLimit: 17533.65, upperLimit: 35362.83, fixedFee: 1856.84, rate: 0.2136 },
  { lowerLimit: 35362.84, upperLimit: 55736.68, fixedFee: 5665.16, rate: 0.2352 },
  { lowerLimit: 55736.69, upperLimit: 106410.50, fixedFee: 10457.09, rate: 0.30 },
  { lowerLimit: 106410.51, upperLimit: 141880.66, fixedFee: 25659.23, rate: 0.32 },
  { lowerLimit: 141880.67, upperLimit: 425641.99, fixedFee: 37009.69, rate: 0.34 },
  { lowerLimit: 425642.00, upperLimit: Infinity, fixedFee: 133488.54, rate: 0.35 }
];

// UMA (Unidad de Medida y Actualización) 2026, vigente hasta el 31 de enero de 2027.
// INEGI publica la de 2027 el 7 de enero; rige desde el 1 de febrero.
// Al actualizarla, cambiar también EMPLOYMENT_SUBSIDY_UMA_RATE.
// https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2026/uma/uma2026.pdf
export const UMA_DAILY = 117.31;
export const UMA_MONTHLY = 3566.22;

// Subsidio para el empleo: cuota fija para ingresos de hasta MAX_INCOME_FOR_SUBSIDY.
// 17.82% de la UMA mensual solo en enero de 2027; desde febrero es 17.13% (0.1713).
// https://sidof.segob.gob.mx/notas/docFuente/5809124
export const MAX_INCOME_FOR_SUBSIDY = 12699.39;
export const EMPLOYMENT_SUBSIDY_UMA_RATE = 0.1782;
export const EMPLOYMENT_SUBSIDY_MONTHLY =
  Math.round(UMA_MONTHLY * EMPLOYMENT_SUBSIDY_UMA_RATE * 100) / 100;

// Cuotas del IMSS a cargo del trabajador (Ley del Seguro Social; IMSS, Cuadro A.3)
// https://www.imss.gob.mx/sites/all/statics/pdf/informes/20252026/15-anexos.pdf
export const IMSS_RATES = {
  // Enfermedad y Maternidad: excedente de 3 UMA
  sicknessMaternitySurplus: 0.004,
  // Enfermedad y Maternidad: prestaciones en dinero
  cashBenefits: 0.0025,
  // Enfermedad y Maternidad: gastos médicos de pensionados
  pensionerMedical: 0.00375,
  // Invalidez y Vida
  disabilityLife: 0.00625,
  // Cesantía en Edad Avanzada y Vejez
  retirementUnemployment: 0.01125
};

// Tope del salario base de cotización, en UMA
export const IMSS_MAX_BASE_UMAS = 25;
