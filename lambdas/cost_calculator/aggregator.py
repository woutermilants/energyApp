"""
aggregator.py — Month and year aggregation of pre-computed DAY cost records.

Month aggregation: sum DAY records + add capaciteitstarief (with VAT).
Year aggregation: sum MONTH records.
"""

from typing import Optional


def _sum_field(records: list, key: str) -> float:
    return sum(float(r.get(key, 0.0) or 0.0) for r in records)


def _sum_field_nullable(records: list, key: str) -> Optional[float]:
    """Sum a field. Returns None if all records have None/absent for this key."""
    values = [float(r[key]) for r in records if r.get(key) is not None]
    return sum(values) if values else None


def _sum_subcost_cost(records: list, utility: str, category: str, key: str) -> float:
    total = 0.0
    for r in records:
        cost = (r.get("costs", {})
                 .get(utility, {})
                 .get(category, {})
                 .get("subcosts", {})
                 .get(key, {})
                 .get("cost", 0.0))
        total += float(cost or 0.0)
    return total


def _sum_subcost_consumption(records: list, utility: str, category: str, key: str) -> float:
    total = 0.0
    for r in records:
        val = (r.get("costs", {})
                .get(utility, {})
                .get(category, {})
                .get("subcosts", {})
                .get(key, {})
                .get("consumption"))
        if val is not None:
            total += float(val)
    return total


def _sum_vat_base(records: list, utility: str) -> float:
    """Sum the baseAmount from the VAT subcost across all records."""
    vat_key = f"{utility[:4]}_gov_vat"  # elec_gov_vat or gas_gov_vat
    total = 0.0
    for r in records:
        val = (r.get("costs", {})
                .get(utility, {})
                .get("government", {})
                .get("subcosts", {})
                .get(vat_key, {})
                .get("baseAmount", 0.0))
        total += float(val or 0.0)
    return total


def _get_vat_rate(records: list, utility: str) -> float:
    """Extract the VAT rate from the first record that has it."""
    vat_key = f"{utility[:4]}_gov_vat"
    for r in records:
        rate = (r.get("costs", {})
                 .get(utility, {})
                 .get("government", {})
                 .get("subcosts", {})
                 .get(vat_key, {})
                 .get("rate"))
        if rate is not None:
            return float(rate)
    return 0.0


def aggregate_month(
    day_records: list,
    peak_kw: Optional[float],
    cap_rate: float,
    elec_vat_rate: float,
) -> dict:
    """
    Aggregate a list of DAY cost records into a MONTH record.

    Special MONTH-only logic:
    - capaciteitstarief = peak_kw × cap_rate  (Fluvius, pre-VAT)
    - VAT on cap cost is added on top of already-summed electricity VAT

    Args:
        day_records:   list of DAY cost record dicts from DynamoDB
        peak_kw:       max(electricityPeak) across meter-readings for the month
                       (may be None if no peak readings exist)
        cap_rate:      elec_flu_cap rate value (EUR_PER_KW_PER_MONTH)
        elec_vat_rate: electricity VAT rate (fractional, e.g. 0.21)

    Returns:
        dict matching the costs DynamoDB item structure for a MONTH record.
    """
    if not day_records:
        return _empty_month_record(peak_kw, cap_rate, elec_vat_rate)

    # ── Sum raw consumption ───────────────────────────────────────────────────
    offtake_day   = _sum_field_nullable(day_records, "elecOfftakeDay")
    offtake_night = _sum_field_nullable(day_records, "elecOfftakeNight")
    inj_day       = _sum_field_nullable(day_records, "elecInjectionDay")
    inj_night     = _sum_field_nullable(day_records, "elecInjectionNight")
    gas_m3        = _sum_field_nullable(day_records, "gasConsumption")
    total_offtake = (offtake_day or 0.0) + (offtake_night or 0.0)

    # ── Sum solar ─────────────────────────────────────────────────────────────
    solar_prod        = _sum_field_nullable(day_records, "solarProductionTotal")
    solar_inj_day     = _sum_field_nullable(day_records, "solarInjectionDay")
    solar_inj_night   = _sum_field_nullable(day_records, "solarInjectionNight")
    solar_inj_total   = _sum_field_nullable(day_records, "solarInjectionTotal")
    solar_self        = _sum_field_nullable(day_records, "solarSelfConsumed")
    solar_gain_day    = _sum_field_nullable(day_records, "solarInjectionGainDay")
    solar_gain_night  = _sum_field_nullable(day_records, "solarInjectionGainNight")
    solar_avoided     = _sum_field_nullable(day_records, "solarAvoidedCost")
    solar_total_gain  = _sum_field_nullable(day_records, "solarTotalGain")
    has_solar         = solar_prod is not None

    # ── Sum car ───────────────────────────────────────────────────────────────
    car_day        = _sum_field_nullable(day_records, "carConsumptionDay")
    car_night      = _sum_field_nullable(day_records, "carConsumptionNight")
    car_cost_day   = _sum_field_nullable(day_records, "carCostDay")
    car_cost_night = _sum_field_nullable(day_records, "carCostNight")
    car_cost_total = _sum_field_nullable(day_records, "carCostTotal")
    has_car        = car_day is not None or car_night is not None

    # ── Sum electricity subcosts ──────────────────────────────────────────────
    def e_sup(k):
        return _sum_subcost_cost(day_records, "electricity", "supplier", k)

    def e_flu(k):
        return _sum_subcost_cost(day_records, "electricity", "fluvius", k)

    def e_gov(k):
        return _sum_subcost_cost(day_records, "electricity", "government", k)

    def e_gains(k):
        return _sum_subcost_cost(day_records, "electricity", "gains", k)

    c_sup_day       = e_sup("elec_sup_day")
    c_sup_night     = e_sup("elec_sup_night")
    c_sup_green     = e_sup("elec_sup_green")
    c_sup_fixed     = e_sup("elec_sup_fixed")
    c_sup_total     = c_sup_day + c_sup_night + c_sup_green + c_sup_fixed
    c_sup_inj_day   = e_gains("elec_sup_injection_day")
    c_sup_inj_night = e_gains("elec_sup_injection_night")
    c_gains_total   = c_sup_inj_day + c_sup_inj_night

    c_flu_dist     = e_flu("elec_flu_dist")
    c_flu_dist_fix = e_flu("elec_flu_dist_fix")
    c_flu_trans    = e_flu("elec_flu_trans")

    # ── Capaciteitstarief (MONTH only) ────────────────────────────────────────
    # cap_rate is stored as an annual rate (€/kW/year); divide by 12 for monthly cost.
    c_flu_cap     = round(float(peak_kw or 0.0) * cap_rate / 12, 6)
    c_cap_vat     = round(c_flu_cap * elec_vat_rate, 6)

    c_flu_total = c_flu_dist + c_flu_dist_fix + c_flu_trans + c_flu_cap

    # Government: sum existing, then add VAT on cap
    c_elec_contrib     = e_gov("elec_gov_contribution")
    c_elec_vat_summed  = _sum_field(day_records, "__elec_vat_placeholder__")  # computed below
    # Recalculate from base amounts
    elec_vat_base_sum  = _sum_vat_base(day_records, "electricity")
    elec_vat_rate_used = _get_vat_rate(day_records, "electricity") or elec_vat_rate
    c_elec_vat         = round(elec_vat_base_sum * elec_vat_rate_used, 6) + c_cap_vat
    c_elec_gov_total   = c_elec_contrib + c_elec_vat

    # Updated electricity total including cap and its VAT
    c_elec_total_pre_cap = _sum_field(day_records, "grandTotal") - _sum_field(day_records, "grandTotal")
    # Sum all pre-cap electricity from day records
    c_elec_base = sum(
        float(r.get("costs", {}).get("electricity", {}).get("total", 0.0) or 0.0)
        for r in day_records
    )
    c_elec_total = round(c_elec_base + c_flu_cap + c_cap_vat, 6)

    # ── Sum gas subcosts ──────────────────────────────────────────────────────
    def g_sup(k):
        return _sum_subcost_cost(day_records, "gas", "supplier", k)

    def g_flu(k):
        return _sum_subcost_cost(day_records, "gas", "fluvius", k)

    def g_gov(k):
        return _sum_subcost_cost(day_records, "gas", "government", k)

    c_gas_sup_usage = g_sup("gas_sup_usage")
    c_gas_sup_fixed = g_sup("gas_sup_fixed")
    c_gas_sup_total = c_gas_sup_usage + c_gas_sup_fixed

    c_gas_flu_dist     = g_flu("gas_flu_dist")
    c_gas_flu_dist_fix = g_flu("gas_flu_dist_fix")
    c_gas_flu_trans    = g_flu("gas_flu_trans")
    c_gas_flu_total    = c_gas_flu_dist + c_gas_flu_dist_fix + c_gas_flu_trans

    c_gas_contrib = g_gov("gas_gov_contribution")
    gas_vat_base  = _sum_vat_base(day_records, "gas")
    gas_vat_rate  = _get_vat_rate(day_records, "gas")
    c_gas_vat     = round(gas_vat_base * gas_vat_rate, 6)
    c_gas_gov_total = c_gas_contrib + c_gas_vat
    c_gas_total   = sum(
        float(r.get("costs", {}).get("gas", {}).get("total", 0.0) or 0.0)
        for r in day_records
    )

    grand_total = round(c_elec_total + float(c_gas_total), 6)

    # Get representative rates from first day record for display purposes
    def _first_rate(utility, category, subcost_key):
        for r in day_records:
            v = (r.get("costs", {})
                  .get(utility, {})
                  .get(category, {})
                  .get("subcosts", {})
                  .get(subcost_key, {})
                  .get("rate"))
            if v is not None:
                return float(v)
        return None

    r_sup_day       = _first_rate("electricity", "supplier", "elec_sup_day")
    r_sup_night     = _first_rate("electricity", "supplier", "elec_sup_night")
    r_sup_green     = _first_rate("electricity", "supplier", "elec_sup_green")
    r_sup_inj_day   = _first_rate("electricity", "gains", "elec_sup_injection_day")
    r_sup_inj_night = _first_rate("electricity", "gains", "elec_sup_injection_night")
    r_flu_dist = _first_rate("electricity", "fluvius", "elec_flu_dist")
    r_flu_trans     = _first_rate("electricity", "fluvius", "elec_flu_trans")
    r_gas_sup_usage = _first_rate("gas", "supplier", "gas_sup_usage")
    r_gas_flu_dist  = _first_rate("gas", "fluvius", "gas_flu_dist")
    r_gas_flu_trans = _first_rate("gas", "fluvius", "gas_flu_trans")

    def sc(description, cost, consumption=None, rate=None, unit=None, **kwargs):
        d = {"description": description, "cost": round(cost, 6)}
        if consumption is not None:
            d["consumption"] = consumption
        if rate is not None:
            d["rate"] = rate
        if unit is not None:
            d["unit"] = unit
        d.update(kwargs)
        return d

    return {
        "elecOfftakeDay":    offtake_day,
        "elecOfftakeNight":  offtake_night,
        "elecInjectionDay":  inj_day,
        "elecInjectionNight": inj_night,
        "electricityPeak":   None,  # not used at MONTH level
        "peakKw":            float(peak_kw) if peak_kw is not None else None,
        "gasConsumption":    gas_m3,

        # Solar — None for all fields when no solar panel production data
        "solarProductionTotal":    round(solar_prod, 6)        if has_solar else None,
        "solarInjectionDay":       solar_inj_day               if has_solar else None,
        "solarInjectionNight":     solar_inj_night             if has_solar else None,
        "solarInjectionTotal":     solar_inj_total             if has_solar else None,
        "solarSelfConsumed":       round(solar_self, 6)        if has_solar else None,
        "solarInjectionGainDay":   round(solar_gain_day,   6)  if has_solar else None,
        "solarInjectionGainNight": round(solar_gain_night, 6)  if has_solar else None,
        "solarAvoidedCost":        round(solar_avoided,    6)  if has_solar else None,
        "solarTotalGain":          round(solar_total_gain, 6)  if has_solar else None,

        # Car — None for all fields when no EV charging data
        "carConsumptionDay":  car_day             if has_car else None,
        "carConsumptionNight": car_night          if has_car else None,
        "carCostDay":   round(car_cost_day,   6)  if has_car else None,
        "carCostNight": round(car_cost_night, 6)  if has_car else None,
        "carCostTotal": round(car_cost_total, 6)  if has_car else None,

        "costs": {
            "electricity": {
                "supplier": {
                    "subcosts": {
                        "elec_sup_day": sc("Afname dagtarief", c_sup_day,
                                           offtake_day, r_sup_day, "EUR_PER_KWH"),
                        "elec_sup_night": sc("Afname nachttarief", c_sup_night,
                                             offtake_night, r_sup_night, "EUR_PER_KWH"),
                        "elec_sup_green": sc("Bijdrage groene stroom", c_sup_green,
                                             total_offtake, r_sup_green, "EUR_PER_KWH"),
                        "elec_sup_fixed": sc("Vaste abonnementskost", c_sup_fixed),
                    },
                    "total": round(c_sup_total, 6),
                },
                "fluvius": {
                    "subcosts": {
                        "elec_flu_dist": sc("Distributienettarief (variabel)",
                                            c_flu_dist, total_offtake, r_flu_dist, "EUR_PER_KWH"),
                        "elec_flu_dist_fix": sc("Distributienettarief (vast)", c_flu_dist_fix),
                        "elec_flu_trans": sc("Transmissienettarief",
                                             c_flu_trans, total_offtake, r_flu_trans, "EUR_PER_KWH"),
                        "elec_flu_cap": {
                            "description": "Capaciteitstarief",
                            "peakKw":      float(peak_kw) if peak_kw is not None else None,
                            "rate":        cap_rate,
                            "cost":        c_flu_cap,
                            "unit":        "EUR_PER_KW_PER_MONTH",
                        },
                    },
                    "total": round(c_flu_total, 6),
                },
                "government": {
                    "subcosts": {
                        "elec_gov_contribution": sc("Energiebijdrage", c_elec_contrib),
                        "elec_gov_vat": {
                            "description": "BTW 21%",
                            "rate":        elec_vat_rate_used,
                            "baseAmount":  round(elec_vat_base_sum + c_flu_cap, 6),
                            "cost":        c_elec_vat,
                        },
                    },
                    "total": round(c_elec_gov_total, 6),
                },
                "gains": {
                    "subcosts": {
                        "elec_sup_injection_day": sc("Injectietarief dag", c_sup_inj_day,
                                                     inj_day, r_sup_inj_day, "EUR_PER_KWH"),
                        "elec_sup_injection_night": sc("Injectietarief nacht", c_sup_inj_night,
                                                       inj_night, r_sup_inj_night, "EUR_PER_KWH"),
                    },
                    "total": round(c_gains_total, 6),
                },
                "total": c_elec_total,
            },
            "gas": {
                "supplier": {
                    "subcosts": {
                        "gas_sup_usage": sc("Gas verbruikstarief", c_gas_sup_usage,
                                            gas_m3, r_gas_sup_usage, "EUR_PER_M3"),
                        "gas_sup_fixed": sc("Gas vaste abonnementskost", c_gas_sup_fixed),
                    },
                    "total": round(c_gas_sup_total, 6),
                },
                "fluvius": {
                    "subcosts": {
                        "gas_flu_dist": sc("Gas distributienettarief (variabel)",
                                           c_gas_flu_dist, gas_m3, r_gas_flu_dist, "EUR_PER_M3"),
                        "gas_flu_dist_fix": sc("Gas distributienettarief (vast)", c_gas_flu_dist_fix),
                        "gas_flu_trans": sc("Gas transmissienettarief",
                                            c_gas_flu_trans, gas_m3, r_gas_flu_trans, "EUR_PER_M3"),
                    },
                    "total": round(c_gas_flu_total, 6),
                },
                "government": {
                    "subcosts": {
                        "gas_gov_contribution": sc("Gas energiebijdrage", c_gas_contrib),
                        "gas_gov_vat": {
                            "description": "BTW 21%",
                            "rate":        gas_vat_rate,
                            "baseAmount":  round(gas_vat_base, 6),
                            "cost":        c_gas_vat,
                        },
                    },
                    "total": round(c_gas_gov_total, 6),
                },
                "total": round(c_gas_total, 6),
            },
        },
        "grandTotal": grand_total,
    }


def aggregate_year(month_records: list) -> dict:
    """
    Aggregate a list of MONTH cost records into a YEAR record.

    YEAR = sum of MONTH records. Capaciteitstarief is already included
    in each MONTH record, so the sum carries it forward.

    Args:
        month_records: list of MONTH cost record dicts from DynamoDB

    Returns:
        dict matching the costs DynamoDB item structure for a YEAR record.
    """
    if not month_records:
        return _empty_year_record()

    # ── Sum all fields using same helpers as aggregate_month ──────────────────
    offtake_day   = _sum_field_nullable(month_records, "elecOfftakeDay")
    offtake_night = _sum_field_nullable(month_records, "elecOfftakeNight")
    inj_day       = _sum_field_nullable(month_records, "elecInjectionDay")
    inj_night     = _sum_field_nullable(month_records, "elecInjectionNight")
    gas_m3        = _sum_field_nullable(month_records, "gasConsumption")
    total_offtake = (offtake_day or 0.0) + (offtake_night or 0.0)

    solar_prod       = _sum_field_nullable(month_records, "solarProductionTotal")
    solar_inj_day    = _sum_field_nullable(month_records, "solarInjectionDay")
    solar_inj_night  = _sum_field_nullable(month_records, "solarInjectionNight")
    solar_inj_total  = _sum_field_nullable(month_records, "solarInjectionTotal")
    solar_self       = _sum_field_nullable(month_records, "solarSelfConsumed")
    solar_gain_day   = _sum_field_nullable(month_records, "solarInjectionGainDay")
    solar_gain_night = _sum_field_nullable(month_records, "solarInjectionGainNight")
    solar_avoided    = _sum_field_nullable(month_records, "solarAvoidedCost")
    solar_total_gain = _sum_field_nullable(month_records, "solarTotalGain")
    has_solar        = solar_prod is not None

    car_day        = _sum_field_nullable(month_records, "carConsumptionDay")
    car_night      = _sum_field_nullable(month_records, "carConsumptionNight")
    car_cost_day   = _sum_field_nullable(month_records, "carCostDay")
    car_cost_night = _sum_field_nullable(month_records, "carCostNight")
    car_cost_total = _sum_field_nullable(month_records, "carCostTotal")
    has_car        = car_day is not None or car_night is not None

    def e_sup(k):
        return _sum_subcost_cost(month_records, "electricity", "supplier", k)

    def e_flu(k):
        return _sum_subcost_cost(month_records, "electricity", "fluvius", k)

    def e_gov(k):
        return _sum_subcost_cost(month_records, "electricity", "government", k)

    def e_gains(k):
        return _sum_subcost_cost(month_records, "electricity", "gains", k)

    c_sup_day       = e_sup("elec_sup_day")
    c_sup_night     = e_sup("elec_sup_night")
    c_sup_green     = e_sup("elec_sup_green")
    c_sup_fixed     = e_sup("elec_sup_fixed")
    c_sup_total     = c_sup_day + c_sup_night + c_sup_green + c_sup_fixed
    c_sup_inj_day   = e_gains("elec_sup_injection_day")
    c_sup_inj_night = e_gains("elec_sup_injection_night")
    c_gains_total   = c_sup_inj_day + c_sup_inj_night

    c_flu_dist     = e_flu("elec_flu_dist")
    c_flu_dist_fix = e_flu("elec_flu_dist_fix")
    c_flu_trans    = e_flu("elec_flu_trans")
    c_flu_cap      = sum(
        float((r.get("costs", {})
                .get("electricity", {})
                .get("fluvius", {})
                .get("subcosts", {})
                .get("elec_flu_cap", {})
                .get("cost", 0.0)) or 0.0)
        for r in month_records
    )
    c_flu_total = c_flu_dist + c_flu_dist_fix + c_flu_trans + c_flu_cap

    c_elec_contrib = e_gov("elec_gov_contribution")
    c_elec_vat     = e_gov("elec_gov_vat")  # uses "cost" key via e_gov helper
    # The e_gov helper looks at "cost" key; for VAT subcost, "cost" is correct
    c_elec_vat = sum(
        float((r.get("costs", {})
                .get("electricity", {})
                .get("government", {})
                .get("subcosts", {})
                .get("elec_gov_vat", {})
                .get("cost", 0.0)) or 0.0)
        for r in month_records
    )
    c_elec_gov_total = c_elec_contrib + c_elec_vat

    c_elec_total = sum(
        float(r.get("costs", {}).get("electricity", {}).get("total", 0.0) or 0.0)
        for r in month_records
    )

    def g_sup(k):
        return _sum_subcost_cost(month_records, "gas", "supplier", k)

    def g_flu(k):
        return _sum_subcost_cost(month_records, "gas", "fluvius", k)

    c_gas_sup_usage = g_sup("gas_sup_usage")
    c_gas_sup_fixed = g_sup("gas_sup_fixed")
    c_gas_sup_total = c_gas_sup_usage + c_gas_sup_fixed

    c_gas_flu_dist     = g_flu("gas_flu_dist")
    c_gas_flu_dist_fix = g_flu("gas_flu_dist_fix")
    c_gas_flu_trans    = g_flu("gas_flu_trans")
    c_gas_flu_total    = c_gas_flu_dist + c_gas_flu_dist_fix + c_gas_flu_trans

    c_gas_contrib = _sum_subcost_cost(month_records, "gas", "government", "gas_gov_contribution")
    c_gas_vat     = sum(
        float((r.get("costs", {})
                .get("gas", {})
                .get("government", {})
                .get("subcosts", {})
                .get("gas_gov_vat", {})
                .get("cost", 0.0)) or 0.0)
        for r in month_records
    )
    c_gas_gov_total = c_gas_contrib + c_gas_vat
    c_gas_total = sum(
        float(r.get("costs", {}).get("gas", {}).get("total", 0.0) or 0.0)
        for r in month_records
    )

    grand_total = round(c_elec_total + c_gas_total, 6)

    def sc(description, cost, consumption=None, rate=None, unit=None):
        d = {"description": description, "cost": round(cost, 6)}
        if consumption is not None:
            d["consumption"] = consumption
        if rate is not None:
            d["rate"] = rate
        if unit is not None:
            d["unit"] = unit
        return d

    return {
        "elecOfftakeDay":    offtake_day,
        "elecOfftakeNight":  offtake_night,
        "elecInjectionDay":  inj_day,
        "elecInjectionNight": inj_night,
        "electricityPeak":   None,
        "peakKw":            None,  # not applicable at YEAR level
        "gasConsumption":    gas_m3,

        # Solar — None for all fields when no solar panel production data
        "solarProductionTotal":    round(solar_prod, 6)        if has_solar else None,
        "solarInjectionDay":       solar_inj_day               if has_solar else None,
        "solarInjectionNight":     solar_inj_night             if has_solar else None,
        "solarInjectionTotal":     solar_inj_total             if has_solar else None,
        "solarSelfConsumed":       round(solar_self, 6)        if has_solar else None,
        "solarInjectionGainDay":   round(solar_gain_day,   6)  if has_solar else None,
        "solarInjectionGainNight": round(solar_gain_night, 6)  if has_solar else None,
        "solarAvoidedCost":        round(solar_avoided,    6)  if has_solar else None,
        "solarTotalGain":          round(solar_total_gain, 6)  if has_solar else None,

        # Car — None for all fields when no EV charging data
        "carConsumptionDay":  car_day             if has_car else None,
        "carConsumptionNight": car_night          if has_car else None,
        "carCostDay":   round(car_cost_day,   6)  if has_car else None,
        "carCostNight": round(car_cost_night, 6)  if has_car else None,
        "carCostTotal": round(car_cost_total, 6)  if has_car else None,

        "costs": {
            "electricity": {
                "supplier": {
                    "subcosts": {
                        "elec_sup_day": sc("Afname dagtarief", c_sup_day, offtake_day),
                        "elec_sup_night": sc("Afname nachttarief", c_sup_night, offtake_night),
                        "elec_sup_green": sc("Bijdrage groene stroom", c_sup_green, total_offtake),
                        "elec_sup_fixed": sc("Vaste abonnementskost", c_sup_fixed),
                    },
                    "total": round(c_sup_total, 6),
                },
                "fluvius": {
                    "subcosts": {
                        "elec_flu_dist": sc("Distributienettarief (variabel)", c_flu_dist, total_offtake),
                        "elec_flu_dist_fix": sc("Distributienettarief (vast)", c_flu_dist_fix),
                        "elec_flu_trans": sc("Transmissienettarief", c_flu_trans, total_offtake),
                        "elec_flu_cap": sc("Capaciteitstarief (jaarsom)", c_flu_cap),
                    },
                    "total": round(c_flu_total, 6),
                },
                "government": {
                    "subcosts": {
                        "elec_gov_contribution": sc("Energiebijdrage", c_elec_contrib),
                        "elec_gov_vat": {
                            "description": "BTW 21%",
                            "cost":        round(c_elec_vat, 6),
                        },
                    },
                    "total": round(c_elec_gov_total, 6),
                },
                "gains": {
                    "subcosts": {
                        "elec_sup_injection_day": sc("Injectietarief dag", c_sup_inj_day, inj_day),
                        "elec_sup_injection_night": sc("Injectietarief nacht", c_sup_inj_night, inj_night),
                    },
                    "total": round(c_gains_total, 6),
                },
                "total": round(c_elec_total, 6),
            },
            "gas": {
                "supplier": {
                    "subcosts": {
                        "gas_sup_usage": sc("Gas verbruikstarief", c_gas_sup_usage, gas_m3),
                        "gas_sup_fixed": sc("Gas vaste abonnementskost", c_gas_sup_fixed),
                    },
                    "total": round(c_gas_sup_total, 6),
                },
                "fluvius": {
                    "subcosts": {
                        "gas_flu_dist": sc("Gas distributienettarief (variabel)", c_gas_flu_dist, gas_m3),
                        "gas_flu_dist_fix": sc("Gas distributienettarief (vast)", c_gas_flu_dist_fix),
                        "gas_flu_trans": sc("Gas transmissienettarief", c_gas_flu_trans, gas_m3),
                    },
                    "total": round(c_gas_flu_total, 6),
                },
                "government": {
                    "subcosts": {
                        "gas_gov_contribution": sc("Gas energiebijdrage", c_gas_contrib),
                        "gas_gov_vat": {
                            "description": "BTW 21%",
                            "cost":        round(c_gas_vat, 6),
                        },
                    },
                    "total": round(c_gas_gov_total, 6),
                },
                "total": round(c_gas_total, 6),
            },
        },
        "grandTotal": grand_total,
    }


def _empty_month_record(peak_kw, cap_rate, elec_vat_rate):
    return {
        "elecOfftakeDay": None, "elecOfftakeNight": None,
        "elecInjectionDay": None, "elecInjectionNight": None,
        "electricityPeak": None, "peakKw": peak_kw, "gasConsumption": None,
        "solarProductionTotal": None, "solarInjectionDay": None, "solarInjectionNight": None,
        "solarInjectionTotal": None, "solarSelfConsumed": None,
        "solarInjectionGainDay": None, "solarInjectionGainNight": None,
        "solarAvoidedCost": None, "solarTotalGain": None,
        "carConsumptionDay": None, "carConsumptionNight": None,
        "carCostDay": None, "carCostNight": None, "carCostTotal": None,
        "costs": {"electricity": {"supplier": {"subcosts": {}, "total": 0.0},
                                  "fluvius": {"subcosts": {}, "total": 0.0},
                                  "government": {"subcosts": {}, "total": 0.0},
                                  "gains": {"subcosts": {}, "total": 0.0}, "total": 0.0},
                  "gas": {"supplier": {"subcosts": {}, "total": 0.0},
                          "fluvius": {"subcosts": {}, "total": 0.0},
                          "government": {"subcosts": {}, "total": 0.0}, "total": 0.0}},
        "grandTotal": 0.0,
    }


def _empty_year_record():
    return _empty_month_record(None, 0.0, 0.0)
