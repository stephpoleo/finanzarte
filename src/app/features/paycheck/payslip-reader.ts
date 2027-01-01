import { PayslipError, Payslip, PayslipResult, readPayslipPdf, readPayslipXml, TextPiece, toPaySchedule, toRows } from './payslip';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PAGES = 3;

/** Reads the payslips on this device. The files are not sent or saved anywhere. */
export async function readPayslips(files: File[]): Promise<PayslipResult> {
  return toPaySchedule(await Promise.all(files.map(readPayslip)));
}

async function readPayslip(file: File): Promise<Payslip> {
  if (file.size > MAX_BYTES) throw new PayslipError('Este archivo es demasiado grande para ser un recibo de nómina.');
  // By its content: on a phone the name or the type may be wrong
  const start = (await file.slice(0, 1024).text()).trimStart();
  if (start.includes('%PDF-')) return readPayslipPdf(toRows(await pdfText(file)));
  if (start.startsWith('<')) return readPayslipXml((await file.text()).trimStart());
  throw new PayslipError('Solo podemos leer archivos XML o PDF.');
}

/** pdf.js is heavy, so it is only downloaded when someone uploads a PDF. */
async function pdfText(file: File): Promise<TextPiece[]> {
  const folder = new URL('assets/pdfjs/', document.baseURI).href;
  let pdfjs: typeof import('pdfjs-dist');
  try {
    pdfjs = await import(/* @vite-ignore */ folder + 'pdf.min.mjs');
  } catch {
    throw new PayslipError('No pudimos abrir el lector de PDF. Revisa tu conexión e intenta de nuevo.');
  }
  pdfjs.GlobalWorkerOptions.workerSrc = folder + 'pdf.worker.min.mjs';

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const pdf = await task.promise;
    const pieces: TextPiece[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n++) {
      const page = await pdf.getPage(n);
      const { height } = page.getViewport({ scale: 1 });
      for (const item of (await page.getTextContent()).items) {
        if (!('str' in item)) continue;
        const [, , , , x, y] = item.transform;
        pieces.push({ text: item.str, x, right: x + item.width, y: n * 10_000 + height - y, height: item.height || 10 });
      }
    }
    return pieces;
  } catch (error) {
    throw new PayslipError((error as Error).name === 'PasswordException'
      ? 'Este PDF tiene contraseña. Sube el XML o un PDF sin contraseña.'
      : 'No pudimos abrir este PDF. Puede estar dañado; prueba con el XML.');
  } finally {
    void task.destroy();
  }
}
