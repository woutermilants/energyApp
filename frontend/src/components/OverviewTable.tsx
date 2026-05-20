/**
 * Table 1 — Overzicht
 *
 * Last 10 years at a glance. No expansion.
 * Columns: Jaar | Verbruik elektriciteit | Verbruik gas | Totale kost | Besparing zonnepanelen | Kost wagen
 */

import { useMemo } from "react";
import { MaterialReactTable, type MRT_ColumnDef } from "material-react-table";
import { CostRecord } from "../types/energy";
import { fmt, fmtKwhN, fmtM3N, fmtN } from "../utils/format";

interface Props {
  records: CostRecord[];
  loading: boolean;
}

interface Row {
  year: string;
  elecKwh: number | null;
  gasM3: number | null;
  totalCost: number;
  solarSaving: number | null;
  carCost: number | null;
}

const R = { align: "right" as const };
const cellN = (f: (v: number | null) => string) =>
  ({ cell }: { cell: { getValue: () => unknown } }) => f(cell.getValue() as number | null);

export default function OverviewTable({ records, loading }: Props) {
  const rows: Row[] = useMemo(
    () =>
      records.map((r) => ({
        year:        r.period,
        elecKwh:     r.elecOfftakeDay != null || r.elecOfftakeNight != null
                       ? (r.elecOfftakeDay ?? 0) + (r.elecOfftakeNight ?? 0)
                       : null,
        gasM3:       r.gasConsumption,
        totalCost:   r.grandTotal,
        solarSaving: r.solar?.totalGain ?? null,
        carCost:     r.car?.costTotal ?? null,
      })),
    [records]
  );

  const columns: MRT_ColumnDef<Row>[] = [
    {
      accessorKey: "year",
      header: "Jaar",
      size: 80,
    },
    {
      accessorKey: "elecKwh",
      header: "Verbruik elektriciteit",
      Cell: cellN(fmtKwhN),
      muiTableBodyCellProps: R,
      muiTableHeadCellProps:  R,
    },
    {
      accessorKey: "gasM3",
      header: "Verbruik gas",
      Cell: cellN(fmtM3N),
      muiTableBodyCellProps: R,
      muiTableHeadCellProps:  R,
    },
    {
      accessorKey: "totalCost",
      header: "Totale kost",
      Cell: ({ cell }) => fmt(cell.getValue<number>()),
      muiTableBodyCellProps: R,
      muiTableHeadCellProps:  R,
    },
    {
      accessorKey: "solarSaving",
      header: "Besparing zonnepanelen",
      Cell: ({ cell }) => {
        const v = cell.getValue() as number | null;
        return v == null ? <span>—</span> : <span style={{ color: "green" }}>+{fmt(v)}</span>;
      },
      muiTableBodyCellProps: R,
      muiTableHeadCellProps:  R,
    },
    {
      accessorKey: "carCost",
      header: "Kost wagen",
      Cell: cellN(fmtN),
      muiTableBodyCellProps: R,
      muiTableHeadCellProps:  R,
    },
  ];

  return (
    <MaterialReactTable
      columns={columns}
      data={rows}
      state={{ isLoading: loading }}
      enableSorting={false}
      enableColumnFilters={false}
      enablePagination={false}
      enableBottomToolbar={false}
      enableHiding={false}
      enableFullScreenToggle={false}
      enableDensityToggle={false}
      enableGlobalFilter={false}
      enableColumnActions={false}
      renderTopToolbarCustomActions={() => (
        <span style={{ fontWeight: 600, fontSize: 16, padding: "8px 4px" }}>
          Overzicht
        </span>
      )}
    />
  );
}
