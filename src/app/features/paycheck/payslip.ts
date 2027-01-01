import { countedRecords, IncomeSource, isMidMonth, isUniform, mergePayments, PayFrequency, Payment, PayRecord, PaySchedule, scheduleFromPayments } from '../../models';

/** What the app takes from a payslip. Names, RFC and CURP are never read out of it. */
export interface Payslip {
  source: 'xml' | 'pdf';
  /** What reaches the account, or null if it is not clear */
  amount: number | null;
  frequency: PayFrequency | null;
  /** A rhythm the app cannot follow yet, such as "cada 14 días" */
  otherFrequency?: string;
  /** YYYY-MM-DD */
  payDate: string | null;
  /** Christmas bonus and the like: not the usual payment */
  extraordinary: boolean;
  /** The usual payment with something else inside, such as the Christmas bonus */
  special?: boolean;
  /** Only to tell two jobs apart; it is never shown or saved */
  employer?: string;
  notes: string[];
}

/** What to fill in. What is null still has to be asked. */
export interface PayslipResult {
  amount: number | null;
  monthEndAmount: number | null;
  varies: boolean;
  frequency: PayFrequency | null;
  weekday: number | null;
  notes: string[];
  /** What goes to the history if the user says yes */
  payments: Payment[];
  /** Payments before this date do not count */
  historyFrom: string | null;
  /** How many saved payments were also taken into account */
  previous: number;
  /** In a quincena, the other payment of the month may differ and nothing says it */
  otherHalfMissing: boolean;
}

/** Its message is shown to the user as it is. */
export class PayslipError extends Error {}

export const NOT_A_PAYSLIP = 'Esto no parece un recibo de nómina. Prueba con otro archivo o elige tú cada cuándo te pagan.';

const cents = (n: number) => Math.round(n * 100) / 100;

/** Catalogue c_PeriodicidadPago of the SAT */
const SAT_FREQUENCIES: Record<string, Pick<Payslip, 'frequency' | 'otherFrequency'>> = {
  '01': { frequency: null, otherFrequency: 'cada día' },
  '02': { frequency: 'weekly' },
  '03': { frequency: null, otherFrequency: 'cada 14 días' },
  '04': { frequency: 'biweekly' },
  '05': { frequency: 'monthly' },
  '06': { frequency: null, otherFrequency: 'cada dos meses' },
  '10': { frequency: null, otherFrequency: 'cada 10 días' }
};

// ==================== XML (CFDI with the "nómina" complement 1.2) ====================

const VOUCHERS = '029';
/** Perceptions that do not come in every payment */
const SPECIAL_PERCEPTIONS: Record<string, string> = {
  '002': 'aguinaldo',
  '003': 'reparto de utilidades',
  '021': 'prima vacacional',
  '022': 'un pago por separación',
  '023': 'un pago por separación',
  '025': 'un pago por separación'
};

export function readPayslipXml(text: string): Payslip {
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  const all = (name: string, parent: Document | Element = xml) => Array.from(parent.getElementsByTagNameNS('*', name));
  if (all('parsererror').length) throw new PayslipError(NOT_A_PAYSLIP);

  // One file may carry the usual payment and an extraordinary one
  const payrolls = all('Nomina');
  const payroll = payrolls.find(n => n.getAttribute('TipoNomina') === 'O') ?? payrolls[0];
  const payDate = payroll?.getAttribute('FechaPago')?.slice(0, 10) ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payDate)) throw new PayslipError(NOT_A_PAYSLIP);

  const number = (element: Element, name: string) => Number(element.getAttribute(name)) || 0;
  let amount = number(payroll, 'TotalPercepciones') + number(payroll, 'TotalOtrosPagos') - number(payroll, 'TotalDeducciones');

  const notes: string[] = [];
  const perceptions = all('Percepcion', payroll);
  const vouchers = cents(perceptions.filter(p => p.getAttribute('TipoPercepcion') === VOUCHERS)
    .reduce((sum, p) => sum + number(p, 'ImporteGravado') + number(p, 'ImporteExento'), 0));
  // Some companies already take the vouchers out with a deduction of the same amount
  const alreadyOut = all('Deduccion', payroll).some(d => cents(number(d, 'Importe')) === vouchers);
  if (vouchers > 0 && !alreadyOut) {
    amount -= vouchers;
    notes.push('No contamos los vales de despensa, porque no llegan a tu cuenta.');
  }
  const special = new Set(perceptions.map(p => SPECIAL_PERCEPTIONS[p.getAttribute('TipoPercepcion') ?? '']).filter(Boolean));
  if (special.size) notes.push(`Este pago incluye ${[...special].join(' y ')}, así que puede ser mayor a lo que cobras siempre.`);

  return {
    source: 'xml',
    amount: amount > 0 ? cents(amount) : null,
    ...(SAT_FREQUENCIES[all('Receptor', payroll)[0]?.getAttribute('PeriodicidadPago') ?? ''] ?? { frequency: null }),
    payDate,
    extraordinary: payroll.getAttribute('TipoNomina') === 'E',
    special: special.size > 0,
    employer: all('Emisor').map(e => e.getAttribute('Rfc')).find(Boolean) ?? undefined,
    notes
  };
}

// ==================== PDF (each company lays it out its own way) ====================

/** A piece of text with its place on the page. `y` grows downwards. */
export interface TextPiece {
  text: string;
  x: number;
  right: number;
  y: number;
  height: number;
}

type Cell = { text: string; x: number; right: number };
type Row = Cell[];

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Puts the loose pieces of a page back into rows, with one cell per column. */
export function toRows(pieces: TextPiece[]): Row[] {
  const lines: TextPiece[][] = [];
  for (const piece of pieces.filter(p => p.text.trim()).sort((a, b) => a.y - b.y)) {
    const line = lines.at(-1);
    if (line && piece.y - line[0].y < Math.max(2, line[0].height * 0.5)) line.push(piece);
    else lines.push([piece]);
  }
  return lines.map(line => {
    const cells: Cell[] = [];
    for (const piece of line.sort((a, b) => a.x - b.x)) {
      const last = cells.at(-1);
      const gap = last ? piece.x - last.right : Infinity;
      if (last && gap < piece.height * 0.8) {
        last.text += (gap > piece.height * 0.1 ? ' ' : '') + piece.text;
        last.right = Math.max(last.right, piece.right);
      } else {
        cells.push({ text: piece.text, x: piece.x, right: piece.right });
      }
    }
    return cells.map(c => ({ ...c, text: plain(c.text) }));
  });
}

/** What sits under a cell, in the same column */
const underneath = (rows: Row[], r: number, cell: Cell) =>
  rows.slice(r + 1, r + 3).flatMap((line, i) => line.filter(o => o.right > cell.x - 5 && o.x < cell.right + 5).map(o => ({ cell: o, r: r + 1 + i })));

/** The value of a label split in two lines, such as "Neto a" over "pagar", with the figure at its side. */
function valueOfSplitLabel<T>(rows: Row[], label: RegExp, parse: (text: string) => T | null): T | null {
  for (const [r, row] of rows.entries()) {
    for (const top of row) {
      for (const bottom of underneath(rows, r, top)) {
        const match = label.exec(`${top.text} ${bottom.cell.text}`);
        // It has to need both lines: a label in one line was already looked for
        if (!match || match.index >= top.text.length || match.index + match[0].length <= top.text.length + 1) continue;
        const right = Math.max(top.right, bottom.cell.right);
        const beside = rows.slice(r, bottom.r + 1).flat().filter(c => c.x >= right - 5).sort((a, b) => a.x - b.x);
        for (const c of [...beside, ...underneath(rows, bottom.r, bottom.cell).map(u => u.cell)]) {
          const value = parse(c.text);
          if (value !== null) return value;
        }
      }
    }
  }
  return null;
}

/** The value of a label: after it, in the next column, or right below. */
function valueOf<T>(rows: Row[], label: RegExp, parse: (text: string) => T | null): T | null {
  for (const [r, row] of rows.entries()) {
    for (const [c, cell] of row.entries()) {
      const match = label.exec(cell.text);
      if (!match) continue;
      const after = cell.text.slice(match.index + match[0].length).replace(/^[\s:.\-–]+/, '');
      const next = row.slice(c + 1).find(other => !/^(\$|:|mxn)$/.test(other.text));
      for (const text of [after, next?.text ?? '', ...underneath(rows, r, cell).map(u => u.cell.text)]) {
        const value = parse(text);
        if (value !== null) return value;
      }
    }
  }
  return valueOfSplitLabel(rows, label, parse);
}

function firstValue<T>(rows: Row[], labels: RegExp[], parse: (text: string) => T | null): T | null {
  for (const label of labels) {
    const value = valueOf(rows, label, parse);
    if (value !== null) return value;
  }
  return null;
}

/** Some payslips leave a space inside the figure: "9, 000.00" */
function parseMoney(text: string): number | null {
  const match = /^(?:mxn)?\s*\$?\s*(\d{1,3}(?:,\s?\d{3})+|\d+)(\.\d{2})(?!\d)/.exec(text);
  return match ? Number(match[1].replace(/[,\s]/g, '') + match[2]) : null;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function datesIn(text: string): string[] {
  const dates: string[] = [];
  const pattern = /(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})(?:\s*[/.-]\s*|\s+(?:de\s+)?)(\d{1,2}|[a-z]{3,10})(?:\s*[/.-]\s*|\s+(?:del?\s+)?)(\d{4}|\d{2})(?!\d)/g;
  for (const m of text.matchAll(pattern)) {
    const [year, month, day] = m[1] ? [m[1], m[2], m[3]] : [m[6].padStart(4, '20'), m[5], m[4]];
    const monthNumber = Number(month) || MONTHS.indexOf(month.slice(0, 3)) + 1;
    if (monthNumber < 1 || monthNumber > 12 || Number(day) < 1 || Number(day) > 31) continue;
    dates.push(`${year}-${String(monthNumber).padStart(2, '0')}-${day.padStart(2, '0')}`);
  }
  return dates;
}

const FREQUENCY_WORDS: [RegExp, string][] = [
  [/^(semanal|semana)\b/, '02'], [/^(catorcenal|catorcena)\b/, '03'], [/^(quincenal|quincena)\b/, '04'],
  [/^(mensual|mes)\b/, '05'], [/^(decenal|decena)\b/, '10'], [/^(diario|diaria)\b/, '01'], [/^bimestral\b/, '06']
];

/** "04", "04 - Quincenal" or "Quincenal" */
function parseFrequency(text: string): string | null {
  const word = text.replace(/^[\d\s:.\-–]+/, '');
  const code = /^(\d{2})(?:\s*-|\s+[a-z]|$)/.exec(text)?.[1];
  return FREQUENCY_WORDS.find(([pattern]) => pattern.test(word))?.[1] ?? (code && SAT_FREQUENCIES[code] ? code : null);
}

/** From the days that the payment covers, when the payslip does not say it. */
function frequencyOfPeriod(rows: Row[]): string | null {
  const lines = rows.map(row => row.map(c => c.text).join(' '));
  for (const [i, line] of lines.entries()) {
    const label = /periodo|fecha inicial|\bdel\b/.exec(line);
    if (!label) continue;
    const [start, end] = datesIn(line.slice(label.index) + ' | ' + (lines[i + 1] ?? ''));
    if (!start || !end) continue;
    const days = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;
    const calendarHalf = /-(01|16)$/.test(start);
    if (days === 7) return '02';
    if (days === 14 && !calendarHalf) return '03';
    if (days >= 13 && days <= 16 && calendarHalf) return '04';
    if (days >= 28 && days <= 31) return '05';
  }
  return null;
}

export function readPayslipPdf(rows: Row[]): Payslip {
  const text = rows.map(row => row.map(c => c.text).join(' ')).join('\n');
  if (!text) throw new PayslipError('Este PDF es una imagen y no podemos leerla. Sube el XML o el PDF original de tu empresa.');
  const isPayslip = /nomina|recibo de (pago|sueldo|salario)/.test(text) && /percepci/.test(text) && /deducci/.test(text);
  if (!isPayslip) throw new PayslipError(NOT_A_PAYSLIP);

  let amount = firstValue(rows, [
    /\bneto\s+(a\s+)?(pagar|pagado|recibir|recibido|percibido|depositar|depositado)\b/,
    /\b(total|importe|sueldo|salario|pago)\s+neto\b/,
    /^neto\b/,
    /\bliquido\s+a\s+(pagar|recibir)\b/,
    /\btotal\s+a\s+pagar\b/
  ], parseMoney);
  if (amount === null) {
    // Without a clear label, only trust a figure that is written and that adds up
    const total = (label: RegExp) => valueOf(rows, label, parseMoney);
    const perceptions = total(/\btotal\s+(de\s+)?percepciones\b/);
    const deductions = total(/\btotal\s+(de\s+)?deducciones\b/);
    if (perceptions !== null && deductions !== null) {
      const net = cents(perceptions - deductions + (total(/\btotal\s+(de\s+)?otros\s+pagos\b/) ?? 0));
      if (rows.flat().some(c => valueOf([[c]], /^(total)?/, parseMoney) === net)) amount = net;
    }
  }

  const code = firstValue(rows, [/\bperiodicidad(\s+(de|del)\s+pago)?\b/, /\b(frecuencia|tipo|forma|periodo)\s+de\s+(pago|nomina)\b/], parseFrequency)
    ?? FREQUENCY_WORDS.find(([w]) => new RegExp(`\\b(nomina|recibo|periodo|pago)\\s+(de\\s+pago\\s+)?(${w.source.slice(2, -3)})\\b`).test(text))?.[1]
    ?? frequencyOfPeriod(rows);

  const payrollType = valueOf(rows, /\btipo\s+(de\s+)?nomina\b/, value => /^(o|e)\b|^(extra)?ordinaria/.test(value) ? value[0] : null);
  const notes: string[] = [];
  if (/vales?\s+(de\s+|para\s+)?despensa/.test(text)) notes.push('Tu recibo menciona vales de despensa. Si no llegan a tu cuenta, corrige el monto.');
  const specialPay = /aguinaldo|prima vacacional|reparto de utilidades|\bptu\b/;
  if (specialPay.test(text)) notes.push('Este recibo menciona un pago especial, como aguinaldo. Revisa que el monto sea lo que cobras siempre.');

  const payslip: Payslip = {
    source: 'pdf',
    amount: amount || null,
    ...(code ? SAT_FREQUENCIES[code] : { frequency: null }),
    payDate: valueOf(rows, /\bfecha\s+(de\s+|del\s+)?(pago|deposito)\b/, value => datesIn(value.slice(0, 24))[0] ?? null),
    extraordinary: payrollType === 'e' || /\bnomina\s+extraordinaria\b/.test(text),
    special: !!valueOf(rows, specialPay, parseMoney),
    notes
  };
  if (payslip.amount === null && !payslip.frequency && !payslip.otherFrequency && !payslip.extraordinary)
    throw new PayslipError('No encontramos los datos en este PDF. Prueba con el XML o elige tú cada cuándo te pagan.');
  return payslip;
}

// ==================== How the user gets paid ====================

/** Joins one or several payslips, and the payments saved before, into a single answer. */
export function toPaySchedule(all: Payslip[], source?: IncomeSource | null, records: PayRecord[] = []): PayslipResult {
  const usual = all.filter(p => !p.extraordinary);
  if (!usual.length)
    throw new PayslipError('Este recibo es de un pago extraordinario, como aguinaldo o un bono. Sube uno de tu pago normal.');
  // The XML and the PDF of the same payment: the XML is exact
  const xmlDates = usual.filter(p => p.source === 'xml').map(p => p.payDate);
  const different = usual.filter(p => p.source === 'xml' || !xmlDates.length || (p.payDate && !xmlDates.includes(p.payDate)));

  if (new Set(different.map(p => p.employer).filter(Boolean)).size > 1)
    throw new PayslipError('Estos recibos son de dos empresas. Sube solo los de tu trabajo principal.');
  const other = different.find(p => p.otherFrequency)?.otherFrequency;
  if (other) throw new PayslipError(`Te pagan ${other} y todavía no calculamos ese ritmo. Elige tú lo más parecido.`);
  const frequencies = new Set(different.map(p => p.frequency).filter(f => f !== null));
  if (frequencies.size > 1)
    throw new PayslipError('Estos recibos tienen ritmos de pago distintos. Sube solo los más recientes.');
  const [frequency = null] = frequencies;

  // A payment with a bonus says nothing about the usual one, unless it is all there is
  const plainOnes = different.filter(p => !p.special);
  const payslips = plainOnes.length ? plainOnes : different;
  const dates = payslips.map(p => p.payDate).filter(d => d !== null).sort();
  const payments: Payment[] = plainOnes.filter(p => p.payDate && p.amount).map(p => ({ pay_date: p.payDate!, amount: p.amount! }));

  const sameRhythm = source && source.frequency === frequency ? source : null;
  // Adding an older payment brings back the ones after it
  const from = sameRhythm ? sameRhythm.pay_history_from && [sameRhythm.pay_history_from, ...dates].sort()[0] : dates[0];
  const history = source && frequency ? countedRecords(records, { ...source, frequency, pay_history_from: from }) : [];
  if (!plainOnes.length && history.length)
    throw new PayslipError('Este pago incluye algo que no cobras siempre, como aguinaldo. No cambia lo que ya sabemos de tu sueldo.');

  const result: PayslipResult = {
    amount: null,
    monthEndAmount: null,
    varies: false,
    frequency,
    weekday: frequency === 'weekly' && dates.length ? new Date(dates.at(-1) + 'T12:00:00').getDay() : null,
    notes: [...new Set(payslips.flatMap(p => p.notes))],
    payments,
    historyFrom: from ?? null,
    previous: 0,
    otherHalfMissing: frequency === 'biweekly' && payslips.length === 1
  };
  if (plainOnes.length < different.length && plainOnes.length)
    result.notes.push('No contamos el recibo que incluye algo especial, como aguinaldo.');

  const amounts = payslips.map(p => p.amount).filter(a => a !== null);
  if (amounts.length < payslips.length) return { ...result, payments: [] };
  if (!frequency || payments.length < payslips.length) {
    if (frequency && dates.length < payslips.length) result.notes.push('Falta la fecha en un recibo, así que ese pago no se guarda en tu historial.');
    return { ...result, amount: Math.min(...amounts), varies: !isUniform(amounts) };
  }

  const pool = mergePayments<Payment>(frequency, history, payments);
  const replaced = history.filter(h => !pool.includes(h));
  if (replaced.length) result.notes.push('Ya tenías guardado ese pago: lo cambiamos por este, no se cuenta dos veces.');
  const before = history.filter(h => pool.includes(h)).map(h => h.amount);
  if (before.length && payments.some(p => p.amount > 1.5 * Math.min(...before)))
    result.notes.push('Este pago es bastante mayor a los otros. Si incluye un bono, no lo agregues.');

  const schedule = scheduleFromPayments(frequency, pool, sameRhythm);
  return {
    ...result,
    amount: schedule.amount,
    monthEndAmount: schedule.month_end_amount ?? null,
    varies: !!schedule.is_variable,
    previous: before.length,
    otherHalfMissing: frequency === 'biweekly' && payslips.length === 1 && schedule.month_end_amount == null
      && new Set(pool.map(p => isMidMonth(p.pay_date))).size === 1
  };
}

/** Complete enough to save after a "yes". */
export function isComplete(r: PayslipResult): r is PayslipResult & Pick<PaySchedule, 'amount'> & { frequency: PayFrequency } {
  return r.amount !== null && r.frequency !== null && (r.frequency !== 'weekly' || r.weekday !== null);
}
