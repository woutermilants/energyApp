/**
 * Table 2 — Zonnepanelen
 *
 * Year → Month → Day expandable. Same columns at every level.
 * Only shows records that have solar data (r.solar != null).
 */

import React, {useEffect, useMemo, useState} from "react";
import {LinearProgress} from "@mui/material";
import {
    MaterialReactTable,
    type MRT_ColumnDef,
    type MRT_Row,
} from "material-react-table";
import {CostRecord} from "../types/energy";
import {useLazyMonthlyRecords, useLazyDailyRecords} from "../hooks/useEnergyData";
import {fmt, fmtKwh, fmtKwhN, fmtN} from "../utils/format";

interface Props {
    yearRecords: CostRecord[];
    loading: boolean;
}

interface SolarRow {
    period: string;
    granularity: "YEAR" | "MONTH" | "DAY";
    year: number;
    month: number | null;
    productionTotal: number;
    injectionDay: number | null;
    injectionNight: number | null;
    injectionTotal: number | null;
    selfConsumed: number;
    injectionGainDay: number | null;
    injectionGainNight: number | null;
    avoidedCost: number;
    totalGain: number;
    // Sub-rows populated lazily
    subRows?: SolarRow[];
}

/** Only call when r.solar != null */
function recordToSolarRow(r: CostRecord): SolarRow {
    const [yearStr, monthStr] = r.period.split("-");
    const solar = r.solar!;
    return {
        period: r.period,
        granularity: r.granularity as SolarRow["granularity"],
        year: Number(yearStr),
        month: monthStr ? Number(monthStr) : null,
        productionTotal:   solar.productionTotal,
        injectionDay:      solar.injectionDay,
        injectionNight:    solar.injectionNight,
        injectionTotal:    solar.injectionTotal,
        selfConsumed:      solar.selfConsumed,
        injectionGainDay:  solar.injectionGainDay,
        injectionGainNight: solar.injectionGainNight,
        avoidedCost:       solar.avoidedCost,
        totalGain:         solar.totalGain,
    };
}

const toggleLinkStyle: React.CSSProperties = {
    fontSize: "0.7em", fontWeight: 400, opacity: 0.55, color: "inherit",
    textDecoration: "underline", cursor: "pointer", marginLeft: 4,
};

const cellN = (f: (v: number | null) => string) =>
    ({ cell }: { cell: { getValue: () => unknown } }) => f(cell.getValue() as number | null);

export default function SolarTable({yearRecords, loading}: Props) {
    const {cache: monthCache, loading: monthLoading, fetchYear} = useLazyMonthlyRecords();
    const {cache: dayCache, loading: dayLoading, fetchMonth} = useLazyDailyRecords();
    const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({"0": true});
    const [injectionDetails, setInjectionDetails] = useState(false);

    useEffect(() => {
        fetchYear(new Date().getFullYear());
    }, []);

    // Build year-level rows; only years with solar data
    const yearRows: SolarRow[] = useMemo(
        () => yearRecords.filter(r => r.solar != null).map(recordToSolarRow),
        [yearRecords]
    );

    // Inject month sub-rows when available; only months with solar data
    const rowsWithMonths: SolarRow[] = useMemo(() => {
        return yearRows.map((yr) => {
            const monthRecords = monthCache[yr.year];
            if (!monthRecords) return yr;
            const monthRows: SolarRow[] = monthRecords
                .filter(mr => mr.solar != null)
                .map((mr) => {
                    const mRow = recordToSolarRow(mr);
                    const dayRecords = dayCache[`${mRow.year}-${mRow.month}`];
                    if (dayRecords) {
                        mRow.subRows = dayRecords.filter(dr => dr.solar != null).map(recordToSolarRow);
                    } else {
                        mRow.subRows = []; // placeholder so MRT shows expand arrow
                    }
                    return mRow;
                });
            return {...yr, subRows: monthRows};
        });
    }, [yearRows, monthCache, dayCache]);

    const columnVisibility = {
        injectionDay: injectionDetails,
        injectionNight: injectionDetails,
        injectionTotal: !injectionDetails,
    };

    const toggleInjection = (e: React.MouseEvent) => {
        e.preventDefault();
        setInjectionDetails(d => !d);
    };

    const columns: MRT_ColumnDef<SolarRow>[] = useMemo(() => [
        {accessorKey: "period", header: "Periode", size: 120},
        {
            accessorKey: "productionTotal", header: "Productie totaal",
            Cell: ({cell}) => fmtKwh(cell.getValue<number>()),
            muiTableBodyCellProps: {align: "right"}, muiTableHeadCellProps: {align: "right"},
        },
        {
            accessorKey: "injectionDay",
            header: "Injectie dag",
            Header: () => <span>Injectie dag<a style={toggleLinkStyle} href="#" onClick={toggleInjection}>totaal</a></span>,
            Cell: cellN(fmtKwhN),
            muiTableBodyCellProps: {align: "right"}, muiTableHeadCellProps: {align: "right"},
        },
        {
            accessorKey: "injectionNight", header: "Injectie nacht",
            Cell: cellN(fmtKwhN),
            muiTableBodyCellProps: {align: "right"}, muiTableHeadCellProps: {align: "right"},
        },
        {
            accessorKey: "injectionTotal",
            header: "Injectie totaal",
            Header: () => <span>Injectie totaal<a style={toggleLinkStyle} href="#" onClick={toggleInjection}>details</a></span>,
            Cell: cellN(fmtKwhN),
            muiTableBodyCellProps: {align: "right"}, muiTableHeadCellProps: {align: "right"},
        },
        {
            accessorKey: "selfConsumed", header: "Zelfverbruik",
            Cell: ({cell}) => fmtKwh(cell.getValue<number>()),
            muiTableBodyCellProps: {align: "right"}, muiTableHeadCellProps: {align: "right"},
        },
        {
            accessorKey: "injectionGainDay", header: "Opbrengst injectie dag",
            Cell: cellN(fmtN),
            muiTableBodyCellProps: {align: "right"}, muiTableHeadCellProps: {align: "right"},
        },
        {
            accessorKey: "injectionGainNight", header: "Opbrengst injectie nacht",
            Cell: cellN(fmtN),
            muiTableBodyCellProps: {align: "right"}, muiTableHeadCellProps: {align: "right"},
        },
        {
            accessorKey: "avoidedCost", header: "Vermeden kost",
            Cell: ({cell}) => fmt(cell.getValue<number>()),
            muiTableBodyCellProps: {align: "right"}, muiTableHeadCellProps: {align: "right"},
        },
        {
            accessorKey: "totalGain", header: "Totale opbrengst",
            Cell: ({cell}) => <span style={{color: "green", fontWeight: 600}}>+{fmt(cell.getValue<number>())}</span>,
            muiTableBodyCellProps: {align: "right"}, muiTableHeadCellProps: {align: "right"},
        },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    ], [injectionDetails]);

    function handleToggle(row: MRT_Row<SolarRow>) {
        const {granularity, year, month} = row.original;
        if (!row.getIsExpanded()) {
            setExpandedRows(() => {
                if (granularity === "YEAR") return {[row.id]: true};
                return {[row.parentId!]: true, [row.id]: true};
            });
            if (granularity === "YEAR") fetchYear(year);
            else if (granularity === "MONTH" && month !== null) fetchMonth(year, month);
        } else {
            setExpandedRows(old => {
                const next = {...old};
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
                data={rowsWithMonths}
                state={{isLoading: loading, expanded: expandedRows, columnVisibility}}
                onExpandedChange={() => {/* controlled via onClick */}}
                enableExpanding
                enableExpandAll={false}
                getSubRows={(row) => row.subRows}
                getRowCanExpand={(row) =>
                    row.original.granularity === "YEAR" || row.original.granularity === "MONTH"
                }
                muiExpandButtonProps={({row}) => {
                    if (row.original.granularity === "DAY") {
                        return {sx: {visibility: "hidden"}};
                    }
                    const {granularity, year, month} = row.original;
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
                muiTableBodyRowProps={({row}) => {
                    const {granularity, year, month} = row.original;
                    if (granularity === "DAY") return {};
                    const isLoading =
                        row.getIsExpanded() &&
                        (granularity === "YEAR"
                            ? !!monthLoading[year]
                            : month !== null && !!dayLoading[`${year}-${month}`]);
                    return {
                        onClick: () => {if (!isLoading) handleToggle(row);},
                        sx: {cursor: isLoading ? "default" : "pointer"},
                    };
                }}
                renderDetailPanel={({row}) => {
                    const {granularity, year, month} = row.original;
                    if (granularity === "YEAR" && monthLoading[year]) return <LinearProgress/>;
                    if (granularity === "MONTH" && month !== null && dayLoading[`${year}-${month}`]) return <LinearProgress/>;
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
                renderTopToolbarCustomActions={() => (
                    <span style={{fontWeight: 600, fontSize: 16, padding: "8px 4px"}}>
          Zonnepanelen
        </span>
                )}
        />
    );
}
