/**
 * Table 3 — Elektriciteit kostenoverzicht
 *
 * Year → Month → Day expandable. Electricity costs only.
 * Day/night pairs collapse to a total column by default; a "Details" link expands them.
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
import { fmt, fmtKwhN, fmtN } from "../utils/format";

interface Props {
  yearRecords: CostRecord[];
  loading: boolean;
}

interface ElecRow {
  period: string;
  granularity: "YEAR" | "MONTH" | "DAY";
  year: number;
  month: number | null;

  // Verbruik
  afnameDag: number | null;
  afnameNacht: number | null;
  afnameTotaal: number | null;
  wagenDag: number | null;
  wagenNacht: number | null;
  wagenTotaal: number | null;

  // Leverancier
  supAfnameDag: number | null;
  supAfnameNacht: number | null;
  supAfnameTotaal: number | null;
  supGroeneStroom: number | null;
  supVast: number | null;
  supTotaal: number | null;

  // Fluvius
  fluDistVar: number | null;
  fluDistVast: number | null;
  fluDistTotaal: number | null;
  fluTrans: number | null;
  fluCap: number | null;
  fluTotaal: number | null;

  // Overheid
  govContributie: number | null;
  govBtw: number | null;
  govTotaal: number | null;

  // Totaal
  elecTotaal: number | null;

  subRows?: ElecRow[];
}

function findElecSubcost(
  record: CostRecord,
  category: "supplier" | "fluvius" | "government" | "gains",
  key: string,
): number | null {
  if (!record.electricity) return null;
  const cat = record.electricity[category];
  if (!cat) return null;
  return cat.subcosts.find((s) => s.key === key)?.cost ?? 0;
}

function nullSum(...vals: (number | null)[]): number | null {
  const present = vals.filter((v): v is number => v != null);
  return present.length > 0 ? present.reduce((a, b) => a + b, 0) : null;
}

function recordToElecRow(r: CostRecord): ElecRow {
  const [yearStr, monthStr] = r.period.split("-");

  const afnameDag   = r.elecOfftakeDay;
  const afnameNacht = r.elecOfftakeNight;
  const wagenDag    = r.car?.consumptionDay ?? null;
  const wagenNacht  = r.car?.consumptionNight ?? null;

  const supAfnameDag    = findElecSubcost(r, "supplier", "elec_sup_day");
  const supAfnameNacht  = findElecSubcost(r, "supplier", "elec_sup_night");

  const fluDistVar  = findElecSubcost(r, "fluvius", "elec_flu_dist");
  const fluDistVast = findElecSubcost(r, "fluvius", "elec_flu_dist_fix");

  return {
    period:      r.period,
    granularity: r.granularity as ElecRow["granularity"],
    year:        Number(yearStr),
    month:       monthStr ? Number(monthStr) : null,

    afnameDag,
    afnameNacht,
    afnameTotaal: nullSum(afnameDag, afnameNacht),
    wagenDag,
    wagenNacht,
    wagenTotaal:  nullSum(wagenDag, wagenNacht),

    supAfnameDag,
    supAfnameNacht,
    supAfnameTotaal:   nullSum(supAfnameDag, supAfnameNacht),
    supGroeneStroom:   findElecSubcost(r, "supplier", "elec_sup_green"),
    supVast:  findElecSubcost(r, "supplier", "elec_sup_fixed"),
    supTotaal: r.electricity?.supplier.total ?? null,

    fluDistVar,
    fluDistVast,
    fluDistTotaal: nullSum(fluDistVar, fluDistVast),
    fluTrans:           findElecSubcost(r, "fluvius", "elec_flu_trans"),
    fluCap:             findElecSubcost(r, "fluvius", "elec_flu_cap"),
    fluTotaal:          r.electricity?.fluvius.total ?? null,

    govContributie: findElecSubcost(r, "government", "elec_gov_contribution"),
    govBtw:         r.electricity?.government.subcosts.find((s) => s.key === "elec_gov_vat")?.cost ?? null,
    govTotaal:      r.electricity?.government.total ?? null,

    elecTotaal: r.electricity?.total ?? null,
  };
}

const toggleLinkStyle: React.CSSProperties = {
  fontSize: "0.7em", fontWeight: 400, opacity: 0.55, color: "inherit",
  textDecoration: "underline", cursor: "pointer", marginLeft: 4,
};

const R = { align: "right" as const };
const cellN     = (f: (v: number | null) => string) =>
  ({ cell }: { cell: { getValue: () => unknown } }) => f(cell.getValue() as number | null);
const boldCellN = (f: (v: number | null) => string) =>
  ({ cell }: { cell: { getValue: () => unknown } }) => <strong>{f(cell.getValue() as number | null)}</strong>;

export default function ElecTable({ yearRecords, loading }: Props) {
  const { cache: monthCache, loading: monthLoading, fetchYear } = useLazyMonthlyRecords();
  const { cache: dayCache,   loading: dayLoading,   fetchMonth } = useLazyDailyRecords();
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({"0": true});
  const [details, setDetails] = useState({
    afname:     false,
    wagen:      false,
    supAfname:  false,
    supDetails: false,
    fluDist:    false,
  });

  useEffect(() => {
    fetchYear(new Date().getFullYear());
  }, []);

  const yearRows: ElecRow[] = useMemo(
    () => yearRecords.map(recordToElecRow),
    [yearRecords]
  );

  const rowsWithSubRows: ElecRow[] = useMemo(() => {
    return yearRows.map((yr) => {
      const monthRecords = monthCache[yr.year];
      if (!monthRecords) return yr;
      const monthRows: ElecRow[] = monthRecords.map((mr) => {
        const mRow = recordToElecRow(mr);
        const dayRecords = dayCache[`${mRow.year}-${mRow.month}`];
        mRow.subRows = dayRecords ? dayRecords.map(recordToElecRow) : [];
        return mRow;
      });
      return { ...yr, subRows: monthRows };
    });
  }, [yearRows, monthCache, dayCache]);

  const toggle = (key: keyof typeof details) => (e: React.MouseEvent) => {
    e.preventDefault();
    setDetails(d => ({ ...d, [key]: !d[key] }));
  };

  const columnVisibility = {
    afnameTotaal:    !details.afname,
    afnameDag:       details.afname,
    afnameNacht:     details.afname,
    wagenTotaal:     !details.wagen,
    wagenDag:        details.wagen,
    wagenNacht:      details.wagen,
    supAfnameTotaal: details.supDetails && !details.supAfname,
    supAfnameDag:    details.supDetails && details.supAfname,
    supAfnameNacht:  details.supDetails && details.supAfname,
    supGroeneStroom: details.supDetails,
    supVast:         details.supDetails,
    fluDistTotaal:   !details.fluDist,
    fluDistVar:      details.fluDist,
    fluDistVast:     details.fluDist,
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const columns: MRT_ColumnDef<ElecRow>[] = useMemo(() => [
    { accessorKey: "period", header: "Periode", size: 110 },

    // ── Verbruik ──────────────────────────────────────────────────────────────
    {
      id: "consumption",
      header: "Verbruik",
      columns: [
        {
          accessorKey: "afnameTotaal",
          header: "Afname",
          Header: () => <span>Afname<a style={toggleLinkStyle} href="#" onClick={toggle("afname")}>details</a></span>,
          Cell: cellN(fmtKwhN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 115,
        },
        { accessorKey: "afnameDag",   header: "Afname dag",
          Header: () => <span>Afname dag<a style={toggleLinkStyle} href="#" onClick={toggle("afname")}>verberg</a></span>,
          Cell: cellN(fmtKwhN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 110 },
        { accessorKey: "afnameNacht", header: "Afname nacht",   Cell: cellN(fmtKwhN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 115 },
        {
          accessorKey: "wagenTotaal",
          header: "Wagen",
          Header: () => <span>Wagen<a style={toggleLinkStyle} href="#" onClick={toggle("wagen")}>details</a></span>,
          Cell: cellN(fmtKwhN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 110,
        },
        { accessorKey: "wagenDag",   header: "Wagen dag",
          Header: () => <span>Wagen dag<a style={toggleLinkStyle} href="#" onClick={toggle("wagen")}>verberg</a></span>,
          Cell: cellN(fmtKwhN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 105 },
        { accessorKey: "wagenNacht", header: "Wagen nacht",     Cell: cellN(fmtKwhN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 115 },
      ],
    },

    // ── Leverancier ───────────────────────────────────────────────────────────
    {
      id: "supplier",
      header: "Leverancier",
      columns: [
        {
          accessorKey: "supAfnameTotaal",
          header: "Afname",
          Header: () => <span>Afname<a style={toggleLinkStyle} href="#" onClick={toggle("supAfname")}>details</a></span>,
          Cell: cellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 105,
        },
        { accessorKey: "supAfnameDag",   header: "Afname dag",
          Header: () => <span>Afname dag<a style={toggleLinkStyle} href="#" onClick={toggle("supAfname")}>verberg</a></span>,
          Cell: cellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 100 },
        { accessorKey: "supAfnameNacht", header: "Afname nacht",           Cell: cellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 105 },
        { accessorKey: "supGroeneStroom", header: "Bijdr. groene stroom", Cell: cellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 150 },
        { accessorKey: "supVast",         header: "Vaste kost",           Cell: cellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 95  },
        {
          accessorKey: "supTotaal",
          header: "Totaal lev.",
          Header: () => (
            <span>
              Totaal lev.
              <a style={toggleLinkStyle} href="#" onClick={toggle("supDetails")}>
                {details.supDetails ? "verberg" : "details"}
              </a>
            </span>
          ),
          Cell: boldCellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 100,
        },
      ],
    },

    // ── Fluvius ───────────────────────────────────────────────────────────────
    {
      id: "fluvius",
      header: "Fluvius",
      columns: [
        {
          accessorKey: "fluDistTotaal",
          header: "Distributie",
          Header: () => <span>Distributie<a style={toggleLinkStyle} href="#" onClick={toggle("fluDist")}>details</a></span>,
          Cell: cellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 115,
        },
        { accessorKey: "fluDistVar",  header: "Dist. variabel",
          Header: () => <span>Dist. variabel<a style={toggleLinkStyle} href="#" onClick={toggle("fluDist")}>verberg</a></span>,
          Cell: cellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 120 },
        { accessorKey: "fluDistVast", header: "Dist. vast", Cell: cellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 100 },
        { accessorKey: "fluTrans",         header: "Transmissie",          Cell: cellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 100 },
        { accessorKey: "fluCap",           header: "Capaciteitstarief",    Cell: cellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 140 },
        { accessorKey: "fluTotaal",        header: "Totaal Fluvius",       Cell: boldCellN(fmtN), muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 120 },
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
          accessorKey: "elecTotaal",
          header: "Totaal",
          Cell: ({ cell }) => {
            const v = cell.getValue() as number | null;
            return <strong style={{ fontSize: "1.05em" }}>{fmtN(v)}</strong>;
          },
          muiTableBodyCellProps: R, muiTableHeadCellProps: R, size: 100,
        },
      ],
    },
  ], [details]);

  function handleToggle(row: MRT_Row<ElecRow>) {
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
      state={{ isLoading: loading, expanded: expandedRows, columnVisibility }}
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
          Elektriciteit
        </span>
      )}
    />
  );
}
