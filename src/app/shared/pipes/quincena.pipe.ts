import { Pipe, PipeTransform } from '@angular/core';

/** "2027-01-16" becomes "Del 16 al 31 de enero" */
@Pipe({
  name: 'quincena',
  standalone: true
})
export class QuincenaPipe implements PipeTransform {
  transform(start: string): string {
    const [year, month, day] = start.split('-').map(Number);
    const lastDay = day === 1 ? 15 : new Date(year, month, 0).getDate();
    const monthName = new Date(year, month - 1, 1).toLocaleDateString('es-MX', { month: 'long' });
    return `Del ${day} al ${lastDay} de ${monthName}`;
  }
}
