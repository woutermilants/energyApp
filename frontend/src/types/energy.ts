export interface Subcost {
  key: string;
  description: string;
  cost: number;
  consumption?: number | null;
  rate?: number | null;
  unit?: string | null;
  peakKw?: number | null;
  baseAmount?: number | null;
}

export interface CategoryCost {
  subcosts: Subcost[];
  total: number;
}

export interface UtilityCost {
  supplier: CategoryCost;
  fluvius: CategoryCost;
  government: CategoryCost;
  gains: CategoryCost | null;  // injection credits; null for gas
  total: number;
}

export interface SolarData {
  productionTotal: number;
  injectionDay: number | null;
  injectionNight: number | null;
  injectionTotal: number | null;
  selfConsumed: number;
  injectionGainDay: number | null;
  injectionGainNight: number | null;
  avoidedCost: number;
  totalGain: number;
}

export interface CarData {
  consumptionDay: number | null;
  consumptionNight: number | null;
  costDay: number | null;
  costNight: number | null;
  costTotal: number;
}

export interface CostRecord {
  period: string;          // YYYY-MM-DD | YYYY-MM | YYYY
  granularity: "DAY" | "MONTH" | "YEAR";
  elecOfftakeDay: number | null;
  elecOfftakeNight: number | null;
  elecInjectionDay: number | null;
  elecInjectionNight: number | null;
  gasConsumption: number | null;
  peakKw: number | null;  // MONTH only
  solar: SolarData | null;
  car: CarData | null;
  electricity: UtilityCost | null;
  gas: UtilityCost | null;
  grandTotal: number;
}
