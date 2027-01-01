import { Component, input, output } from '@angular/core';
import { PayPeriod } from '../../models';

@Component({
  selector: 'app-pay-period-picker',
  standalone: true,
  template: `
    <div class="segmented" role="group" [attr.aria-labelledby]="labelledBy()">
      @for (o of options; track o.value) {
        <button type="button" [class.active]="value() === o.value" [attr.aria-pressed]="value() === o.value"
          [disabled]="disabled()" (click)="valueChange.emit(o.value)">{{ o.label }}</button>
      }
    </div>
  `
})
export class PayPeriodPickerComponent {
  value = input.required<PayPeriod>();
  labelledBy = input.required<string>();
  disabled = input(false);
  valueChange = output<PayPeriod>();

  options: { value: PayPeriod; label: string }[] = [
    { value: 'first', label: 'Del 1 al 15' },
    { value: 'second', label: 'Del 16 al fin' },
    { value: 'both', label: 'Mitad y mitad' }
  ];
}
