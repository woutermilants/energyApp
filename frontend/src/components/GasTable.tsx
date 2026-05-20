/**
 * Table 4 — Gas kostenoverzicht
 *
 * Year → Month → Day expandable. Gas costs only. No day/night splits.
 */

import React, { useEffect, useMemo, useState } from "react";
import { LinearProgress } from "@mui/material";
import {
  MaterialReactTable,
  type MRT_ColumnDef,
  type MRT_Row,
} from "material-react-table";
import { CostRecord } from "../types/energy";
import { useLazyMonthlyRecords, useLazyDailyRecords } from "../hooks/useEnergyData";
import { fmtN, fmtM3N } from "../utils/format";

interface Props {
  yearRecords: CostRecord[];
  loading: boolean;
}

interface GasRow {
  period: string;
  granularity: "YEAR" | "MONTH" | "DAY";
  year: number;
  month: number | null;

  // Verbruik
  verbruik: number | null;

  // Leverancier
  supVerbruik: number | null;
  supVast: number | null;
  supTotaal: number | null;

  // Fluvius
  fluDistVar: number | null;
  fluDistVast: number | null;
  fluTrans: number | null;
  fluTotaal: number | null;

  // Overheid
  govContributie: number | null;
  govBtw: number | null;
  govTotaal: number | null;

  // Totaal
  gasTotaal: number | null;

  subRows?: GasRow[];
}

function findGasSubcost(
  record: CostRecord,
  category: "supplier" | "fluvius" | "government",
  key: string,
): number | null {
  if (!record.gas) return null;
  return record.gas[category].subcosts.find((s) => s.key === key)?.cost ?? 0;
}

function recordToGasRow(r: CostRecord): GasRow {
  const [yearStr, monthStr] = r.period.split("-");

  return {
    period:      r.period,
    granularity: r.granularity as GasRow["granularity"],
    year:        Number(yearStr),
    month:       monthStr ? Number(monthStr) : null,

    verbruik: r.gasConsumption,

    supVerbruik: findGasSubcost(r, "supplier", "gas_sup_usage"),
    supVast:     findGasSubcost(r, "supplier", "gas_sup_fixed"),
    supTotaal:   r.gas?.supplier.total ?? null,

    fluDistVar:  findGasSubcost(r, "fluvius", "gas_flu_dist"),
    fluDistVast: findGasSubcost(r, "fluvius", "gas_flu_dist_fix"),
    fluTrans:    findGasSubcost(r, "fluvius", "gas_flu_trans"),
    fluTotaal:   r.gas?.fluvius.total ?? null,

    govContributie: findGasSubcost(r, "government", "gas_gov_contribution"),
    govBtw:         findGasSubcost(r, "government", "gas_gov_vat"),
    govTotaal:      r.gas?.government.total ?? null,

    gasTotaal: r.gas?.total ?? null,
  };
}

const R = { align: "right" as const };
const cellN     = (f: (v: number | null) => string) =>
  ({ cell }: { cell: { getValue: () => unknown } }) => f(cell.getValue() as number | null);
const boldCellN = (f: (v: number | null) => string) =>
  ({ cell }: { cell: { getValue: () => unknown } }) => <strong>{f(cell.getValue() as number | null)}</strong>;

export default function GasTable({ yearRecords, loading }: Props) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const columns: MRT_ColumnDef<GasRow>[] = useMemo(() => [
    { accessorKey: "period", header: "Periode", size: 110 },

    // ── Verbruik ──────────────────────────────────────────────────────────────
    {
      id: "consumption",
      header: "Verbruik",
      columns: [
        { accessorKey: "verbruik", header: "Verbruik", Cell: cellN(fmtM3N), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 115 },
      ],
    },

    // ── Leverancier ───────────────────────────────────────────────────────────
    {
      id: "supplier",
      header: "Leverancier",
      columns: [
        { accessorKey: "supVerbruik", header: "Verbruik",    Cell: cellN(fmtN),     muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 110 },
        { accessorKey: "supVast",     header: "Vaste kost",  Cell: cellN(fmtN),     muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 100 },
        { accessorKey: "supTotaal",   header: "Totaal lev.", Cell: boldCellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 100 },
      ],
    },

    // ── Fluvius ───────────────────────────────────────────────────────────────
    {
      id: "fluvius",
      header: "Fluvius",
      columns: [
        { accessorKey: "fluDistVar",  header: "Dist. variabel", Cell: cellN(fmtN),     muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 120 },
        { accessorKey: "fluDistVast", header: "Dist. vast",     Cell: cellN(fmtN),     muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 100 },
        { accessorKey: "fluTrans",    header: "Transmissie",    Cell: cellN(fmtN),     muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 110 },
        { accessorKey: "fluTotaal",   header: "Totaal Fluvius", Cell: boldCellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 120 },
      ],
    },

    // ── Overheid ──────────────────────────────────────────────────────────────
    {
      id: "government",
      header: "Overheid",
      columns: [
        { accessorKey: "govContributie", header: "Energiebijdrage", Cell: cellN(fmtN),     muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 130 },
        { accessorKey: "govBtw",         header: "BTW",             Cell: cellN(fmtN),     muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 90  },
        { accessorKey: "govTotaal",      header: "Totaal overheid", Cell: boldCellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 125 },
      ],
    },

    // ── Totaal ────────────────────────────────────────────────────────────────
    {
      id: "totals",
      header: "Totaal",
      columns: [
        {
          accessorKey: "gasTotaal",
          header: "Totaal",
          Cell: ({ cell }) => {
            const v = cell.getValue() as number | null;
            return <strong style={{ fontSize: "1.05em" }}>{fmtN(v)}</strong>;
          },
          muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 100,
        },
      ],
    },
  ], []);
  const { cache: monthCache, loading: monthLoading, fetchYear } = useLazyMonthlyRecords();
  const { cache: dayCache,   loading: dayLoading,   fetchMonth } = useLazyDailyRecords();
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({"0": true});

  useEffect(() => {
    fetchYear(new Date().getFullYear());
  }, []);

  const yearRows: GasRow[] = useMemo(
    () => yearRecords.map(recordToGasRow),
    [yearRecords]
  );

  const rowsWithSubRows: GasRow[] = useMemo(() => {
    return yearRows.map((yr) => {
      const monthRecords = monthCache[yr.year];
      if (!monthRecords) return yr;
      const monthRows: GasRow[] = monthRecords.map((mr) => {
        const mRow = recordToGasRow(mr);
        const dayRecords = dayCache[`${mRow.year}-${mRow.month}`];
        mRow.subRows = dayRecords ? dayRecords.map(recordToGasRow) : [];
        return mRow;
      });
      return { ...yr, subRows: monthRows };
    });
  }, [yearRows, monthCache, dayCache]);

  function handleToggle(row: MRT_Row<GasRow>) {
    const { granularity, year, month } = row.original;
    if (!row.getIsExpanded()) {
      setExpandedRows(() => {
        if (granularity === "YEAR") return { [row.id]: true };
        return { [row.parentId!]: true, [row.id]: true };
      });
      if (granularity === "YEAR") fetchYear(year);
      else if (granularity === "MONTH" && month !== null) fetchMonth(year, month);
    } else {
      setExpandedRows(old => {
        const next = { ...old };
        delete next[row.id];
        if (granularity === "YEAR") {
          Object.keys(next).forEach(id => {
            if (id.startsWith(row.id + "_")) delete next[id];
          });
        }
        return next;
      });
    }
  }

  return (
    <MaterialReactTable
      columns={columns}
      data={rowsWithSubRows}
      state={{ isLoading: loading, expanded: expandedRows }}
      onExpandedChange={() => {/* controlled via onClick */}}
      enableExpanding
      enableExpandAll={false}
      getSubRows={(row) => row.subRows}
      getRowCanExpand={(row) =>
        row.original.granularity === "YEAR" || row.original.granularity === "MONTH"
      }
      muiExpandButtonProps={({ row }) => {
        if (row.original.granularity === "DAY") {
          return { sx: { visibility: "hidden" } };
        }
        const { granularity, year, month } = row.original;
        const isLoading =
          row.getIsExpanded() &&
          (granularity === "YEAR"
            ? !!monthLoading[year]
            : month !== null && !!dayLoading[`${year}-${month}`]);
        return {
          disabled: isLoading,
          onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            handleToggle(row);
          },
        };
      }}
      muiTableBodyRowProps={({ row }) => {
        const { granularity, year, month } = row.original;
        if (granularity === "DAY") return {};
        const isLoading =
          row.getIsExpanded() &&
          (granularity === "YEAR"
            ? !!monthLoading[year]
            : month !== null && !!dayLoading[`${year}-${month}`]);
        return {
          onClick: () => { if (!isLoading) handleToggle(row); },
          sx: { cursor: isLoading ? "default" : "pointer" },
        };
      }}
      renderDetailPanel={({ row }) => {
        const { granularity, year, month } = row.original;
        if (granularity === "YEAR" && monthLoading[year]) return <LinearProgress />;
        if (granularity === "MONTH" && month !== null && dayLoading[`${year}-${month}`]) return <LinearProgress />;
        return undefined;
      }}
      enableSorting={false}
      enableColumnFilters={false}
      enablePagination={false}
      enableBottomToolbar={false}
      enableHiding={false}
      enableFullScreenToggle={false}
      enableDensityToggle={false}
      enableGlobalFilter={false}
      enableColumnActions={false}
      enableColumnPinning
      initialState={{ columnPinning: { left: ["mrt-row-expand", "period"] } }}
      renderTopToolbarCustomActions={() => (
        <span style={{ fontWeight: 600, fontSize: 16, padding: "8px 4px" }}>
          Gas
        </span>
      )}
    />
  );
}
