export interface CostConfigEntry {
  id: string;
  category: "electricity" | "gas";
  subcategory: "supplier" | "fluvius" | "government";
  key: string;
  description: string;
  rate: number | null;
  unit: string | null;
  validFrom: string; // YYYY-MM-DD
  validTo: string | null; // YYYY-MM-DD or null (open-ended)
}
