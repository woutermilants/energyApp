const eurFormatter  = new Intl.NumberFormat("nl-BE", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kwhFormatter  = new Intl.NumberFormat("nl-BE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const m3Formatter   = new Intl.NumberFormat("nl-BE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const fmt    = (v: number) => eurFormatter.format(v);
export const fmtKwh = (v: number) => `${kwhFormatter.format(v)} kWh`;
export const fmtM3  = (v: number) => `${m3Formatter.format(v)} m³`;

/** Null-safe variants — render "—" when the value is absent. */
export const fmtN    = (v: number | null) => v == null ? "—" : eurFormatter.format(v);
export const fmtKwhN = (v: number | null) => v == null ? "—" : `${kwhFormatter.format(v)} kWh`;
export const fmtM3N  = (v: number | null) => v == null ? "—" : `${m3Formatter.format(v)} m³`;
