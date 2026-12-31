import { Injectable } from '@angular/core';
import {
  ISR_MONTHLY_BRACKETS,
  EMPLOYMENT_SUBSIDY_MONTHLY,
  IMSS_RATES,
  IMSS_MAX_BASE_UMAS,
  UMA_MONTHLY,
  MAX_INCOME_FOR_SUBSIDY,
  TaxBracket
} from '../../data/tax-tables';

export interface TaxBreakdown {
  grossSalary: number;
  isr: number;
  imss: number;
  employmentSubsidy: number;
  netSalary: number;
  effectiveTaxRate: number;
}

export interface ISRDetails {
  bracket: TaxBracket;
  excess: number;
  marginalTax: number;
  fixedFee: number;
  totalISR: number;
}

@Injectable({
  providedIn: 'root'
})
export class TaxCalculationService {

  calculateTaxBreakdown(grossSalary: number): TaxBreakdown {
    if (grossSalary <= 0) {
      return {
        grossSalary: 0,
        isr: 0,
        imss: 0,
        employmentSubsidy: 0,
        netSalary: 0,
        effectiveTaxRate: 0
      };
    }

    const isrDetails = this.calculateISR(grossSalary);
    const imss = this.calculateIMSS(grossSalary);
    // The subsidy only offsets ISR: any excess is not paid to the worker
    const subsidy = Math.min(
      this.calculateEmploymentSubsidy(grossSalary),
      isrDetails.totalISR
    );
    const isrAfterSubsidy = isrDetails.totalISR - subsidy;

    const netSalary = grossSalary - isrAfterSubsidy - imss;
    const totalDeductions = isrAfterSubsidy + imss;
    const effectiveTaxRate = (totalDeductions / grossSalary) * 100;

    return {
      grossSalary,
      isr: isrDetails.totalISR,
      imss,
      employmentSubsidy: subsidy,
      netSalary,
      effectiveTaxRate
    };
  }

  calculateISR(grossSalary: number): ISRDetails {
    const bracket = this.findTaxBracket(grossSalary);
    const excess = grossSalary - bracket.lowerLimit;
    const marginalTax = excess * bracket.rate;
    const totalISR = bracket.fixedFee + marginalTax;

    return {
      bracket,
      excess,
      marginalTax,
      fixedFee: bracket.fixedFee,
      totalISR
    };
  }

  private findTaxBracket(salary: number): TaxBracket {
    for (const bracket of ISR_MONTHLY_BRACKETS) {
      if (salary >= bracket.lowerLimit && salary <= bracket.upperLimit) {
        return bracket;
      }
    }
    // Return highest bracket if salary exceeds all brackets
    return ISR_MONTHLY_BRACKETS[ISR_MONTHLY_BRACKETS.length - 1];
  }

  calculateIMSS(grossSalary: number): number {
    // Contribution base, capped at 25 UMAs
    const base = Math.min(grossSalary, UMA_MONTHLY * IMSS_MAX_BASE_UMAS);

    // Sickness and Maternity surplus (only on the part above 3 UMAs)
    const surplus = Math.max(0, base - UMA_MONTHLY * 3) * IMSS_RATES.sicknessMaternitySurplus;

    // The rest applies to the whole base
    const fullBaseRate =
      IMSS_RATES.cashBenefits +
      IMSS_RATES.pensionerMedical +
      IMSS_RATES.disabilityLife +
      IMSS_RATES.retirementUnemployment;

    return surplus + base * fullBaseRate;
  }

  calculateEmploymentSubsidy(grossSalary: number): number {
    return grossSalary <= MAX_INCOME_FOR_SUBSIDY ? EMPLOYMENT_SUBSIDY_MONTHLY : 0;
  }

  getISRBrackets(): TaxBracket[] {
    return [...ISR_MONTHLY_BRACKETS];
  }
}
