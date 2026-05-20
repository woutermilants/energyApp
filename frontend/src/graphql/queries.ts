// Fragment used in all three queries to avoid repetition
const COST_RECORD_FIELDS = /* GraphQL */ `
  period
  granularity
  elecOfftakeDay
  elecOfftakeNight
  elecInjectionDay
  elecInjectionNight
  gasConsumption
  peakKw
  solar {
    productionTotal
    injectionDay
    injectionNight
    injectionTotal
    selfConsumed
    injectionGainDay
    injectionGainNight
    avoidedCost
    totalGain
  }
  car {
    consumptionDay
    consumptionNight
    costDay
    costNight
    costTotal
  }
  electricity {
    total
    supplier {
      total
      subcosts { key description cost consumption rate unit peakKw baseAmount }
    }
    fluvius {
      total
      subcosts { key description cost consumption rate unit peakKw baseAmount }
    }
    government {
      total
      subcosts { key description cost consumption rate unit peakKw baseAmount }
    }
  }
  gas {
    total
    supplier {
      total
      subcosts { key description cost consumption rate unit peakKw baseAmount }
    }
    fluvius {
      total
      subcosts { key description cost consumption rate unit peakKw baseAmount }
    }
    government {
      total
      subcosts { key description cost consumption rate unit peakKw baseAmount }
    }
  }
  grandTotal
`;

export const YEARLY_RECORDS = /* GraphQL */ `
  query YearlyRecords {
    yearlyRecords {
      ${COST_RECORD_FIELDS}
    }
  }
`;

export const MONTHLY_RECORDS = /* GraphQL */ `
  query MonthlyRecords($year: Int!) {
    monthlyRecords(year: $year) {
      ${COST_RECORD_FIELDS}
    }
  }
`;

export const DAILY_RECORDS = /* GraphQL */ `
  query DailyRecords($year: Int!, $month: Int!) {
    dailyRecords(year: $year, month: $month) {
      ${COST_RECORD_FIELDS}
    }
  }
`;

export const RATES = /* GraphQL */ `
  query Rates {
    rates {
      rateId
      utility
      category
      subcost
      description
      value
      unit
      validFrom
      validTo
    }
  }
`;
