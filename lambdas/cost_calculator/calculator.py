"""
calculator.py — Pure cost calculation functions for a single day.

No AWS dependencies. All inputs are plain Python dicts/floats.
"""

import calendar
from datetime import datetime


def days_in_year(date_str: str) -> int:
    """Return 365 or 366 depending on whether date_str's year is a leap year."""
    year = int(date_str[:4])
    return 366 if calendar.isleap(year) else 365


def _r(rates: dict, key: str) -> float:
    """Get a rate value, defaulting to 0.0 if not present."""
    return float(rates.get(key, 0.0))


def _subcost(description: str, cost: float, consumption: float = None,
             rate: float = None, unit: str = None) -> dict:
    d = {"description": description, "cost": round(cost, 6)}
    if consumption is not None:
        d["consumption"] = consumption
    if rate is not None:
        d["rate"] = rate
    if unit is not None:
        d["unit"] = unit
    return d


def calculate_day(consumption: dict, rates: dict, date_str: str) -> dict:
    """
    Calculate all subcosts for a single day.

    Args:
        consumption: dict with keys (all floats, 0.0 if missing):
            elec_offtake_day, elec_offtake_night,
            elec_injection_day, elec_injection_night,
            electricity_peak (kW, optional — stored raw for monthly aggregation),
            solar_panel_production_total,
            car_consumption_day, car_consumption_night,
            gas_consumption
        rates: dict mapping subcost key → float value
            (PERCENTAGE values must be fractional, e.g. 0.21 for 21%)
        date_str: YYYY-MM-DD

    Returns:
        dict matching the costs DynamoDB item structure for a DAY record.
        peakKw is always None at DAY level; electricityPeak stores the raw reading.
    """
    days = days_in_year(date_str)

    d = datetime.strptime(date_str, "%Y-%m-%d")
    is_weekend = d.weekday() >= 5  # 5=Saturday, 6=Sunday (night meter runs all day)

    # ── Consumption ──────────────────────────────────────────────────────────
    offtake_day   = float(consumption.get("elec_offtake_day", 0.0))
    offtake_night = float(consumption.get("elec_offtake_night", 0.0))
    inj_day       = float(consumption.get("elec_injection_day", 0.0))
    inj_night     = float(consumption.get("elec_injection_night", 0.0))
    elec_peak     = consumption.get("electricity_peak")  # may be None
    solar_prod    = float(consumption.get("solar_panel_production_total", 0.0))
    car_day       = float(consumption.get("car_consumption_day", 0.0))
    car_night     = float(consumption.get("car_consumption_night", 0.0))
    gas_m3        = float(consumption.get("gas_consumption", 0.0))
    total_offtake = offtake_day + offtake_night

    # ── Presence flags — True when feature data exists in consumption ─────────
    has_electricity = ("elec_offtake_day"    in consumption
                       or "elec_offtake_night" in consumption
                       or "elec_injection_day" in consumption
                       or "elec_injection_night" in consumption)
    has_gas   = "gas_consumption" in consumption
    has_solar = "solar_panel_production_total" in consumption
    has_car   = ("car_consumption_day"   in consumption
                 or "car_consumption_night" in consumption)

    # Helper: return stored float or None for absent meter reading keys.
    # Preserves the distinction between "0 kWh measured" vs "no reading".
    def _sv(key):
        v = consumption.get(key)
        return float(v) if v is not None else None

    # ── Electricity — Supplier ────────────────────────────────────────────────
    r_sup_day       = _r(rates, "elec_sup_day")
    r_sup_night     = _r(rates, "elec_sup_night")
    r_sup_green     = _r(rates, "elec_sup_green")
    r_sup_fixed     = _r(rates, "elec_sup_fixed")
    r_sup_inj_day   = _r(rates, "elec_sup_injection_day")
    r_sup_inj_night = _r(rates, "elec_sup_injection_night")

    c_sup_day       = offtake_day   * r_sup_day
    c_sup_night     = offtake_night * r_sup_night
    c_sup_green     = total_offtake * r_sup_green
    c_sup_fixed     = r_sup_fixed   / days
    # Injection credits are negative (customer earns money for injecting)
    c_sup_inj_day   = inj_day   * r_sup_inj_day   * -1
    c_sup_inj_night = inj_night * r_sup_inj_night * -1

    c_sup_total   = c_sup_day + c_sup_night + c_sup_green + c_sup_fixed
    c_gains_total = c_sup_inj_day + c_sup_inj_night

    # ── Electricity — Fluvius (no capaciteitstarief at DAY level) ─────────────
    # Fluvius uses a single distribution rate — no day/night split.
    r_flu_dist     = _r(rates, "elec_flu_dist")
    r_flu_dist_fix = _r(rates, "elec_flu_dist_fix")
    r_flu_trans    = _r(rates, "elec_flu_trans")

    c_flu_dist       = total_offtake * r_flu_dist
    # Per-bucket portions kept for car cost apportionment (same rate, split by consumption)
    c_flu_dist_day   = offtake_day   * r_flu_dist
    c_flu_dist_night = offtake_night * r_flu_dist
    c_flu_dist_fix   = r_flu_dist_fix / days
    c_flu_trans      = total_offtake * r_flu_trans
    # capaciteitstarief: 0 at DAY level, computed at MONTH aggregation

    c_flu_total = c_flu_dist + c_flu_dist_fix + c_flu_trans

    # ── Electricity — Government ──────────────────────────────────────────────
    r_elec_contrib = _r(rates, "elec_gov_contribution")
    r_elec_vat     = _r(rates, "elec_gov_vat")  # fractional, e.g. 0.21

    c_elec_contrib = r_elec_contrib / days
    elec_pre_vat   = c_sup_total + c_flu_total + c_elec_contrib
    c_elec_vat     = elec_pre_vat * r_elec_vat

    c_elec_gov_total = c_elec_contrib + c_elec_vat
    c_elec_total     = elec_pre_vat + c_elec_vat

    # ── Solar ─────────────────────────────────────────────────────────────────
    solar_inj_day    = inj_day
    solar_inj_night  = inj_night
    solar_inj_total  = solar_inj_day + solar_inj_night
    # Self-consumption cannot be negative (edge case: production < actual injection)
    solar_self_consumed = max(0.0, solar_prod - solar_inj_total)

    solar_inj_gain_day   = solar_inj_day   * r_sup_inj_day    # positive (earning)
    solar_inj_gain_night = solar_inj_night * r_sup_inj_night  # positive (earning)

    # Belgian rule: night meter runs all day on Sat + Sun → use night rate for avoided cost
    avoided_rate       = r_sup_night if is_weekend else r_sup_day
    solar_avoided_cost = solar_self_consumed * avoided_rate

    solar_total_gain = solar_inj_gain_day + solar_inj_gain_night + solar_avoided_cost

    # ── Car — all-in electricity rate split by day/night ─────────────────────
    # Day-specific variable costs
    c_day_specific   = c_sup_day + c_flu_dist_day
    c_night_specific = c_sup_night + c_flu_dist_night
    # Shared costs: green, all fixed fees, trans, gov contribution + VAT
    c_shared = (c_sup_green + c_sup_fixed
                + c_flu_dist_fix + c_flu_trans
                + c_elec_contrib + c_elec_vat)

    if total_offtake > 0:
        day_frac   = offtake_day   / total_offtake
        night_frac = offtake_night / total_offtake
    else:
        day_frac, night_frac = 0.5, 0.5

    c_elec_day_total   = (c_day_specific   + c_shared * day_frac
                          + c_sup_inj_day)    # injection credits reduce bucket
    c_elec_night_total = (c_night_specific + c_shared * night_frac
                          + c_sup_inj_night)

    allin_day_rate   = c_elec_day_total   / offtake_day   if offtake_day   > 0 else None
    allin_night_rate = c_elec_night_total / offtake_night if offtake_night > 0 else None

    car_cost_day   = car_day   * allin_day_rate   if allin_day_rate   is not None else None
    car_cost_night = car_night * allin_night_rate if allin_night_rate is not None else None
    car_cost_total = (
        (car_cost_day or 0.0) + (car_cost_night or 0.0)
        if (car_cost_day is not None or car_cost_night is not None) else None
    )

    # ── Gas — Supplier ────────────────────────────────────────────────────────
    r_gas_sup_usage = _r(rates, "gas_sup_usage")
    r_gas_sup_fixed = _r(rates, "gas_sup_fixed")

    c_gas_sup_usage = gas_m3 * r_gas_sup_usage
    c_gas_sup_fixed = r_gas_sup_fixed / days
    c_gas_sup_total = c_gas_sup_usage + c_gas_sup_fixed

    # ── Gas — Fluvius ─────────────────────────────────────────────────────────
    r_gas_flu_dist     = _r(rates, "gas_flu_dist")
    r_gas_flu_dist_fix = _r(rates, "gas_flu_dist_fix")
    r_gas_flu_trans    = _r(rates, "gas_flu_trans")

    c_gas_flu_dist     = gas_m3 * r_gas_flu_dist
    c_gas_flu_dist_fix = r_gas_flu_dist_fix / days
    c_gas_flu_trans    = gas_m3 * r_gas_flu_trans
    c_gas_flu_total    = c_gas_flu_dist + c_gas_flu_dist_fix + c_gas_flu_trans

    # ── Gas — Government ──────────────────────────────────────────────────────
    r_gas_contrib = _r(rates, "gas_gov_contribution")
    r_gas_vat     = _r(rates, "gas_gov_vat")

    c_gas_contrib    = r_gas_contrib / days
    gas_pre_vat      = c_gas_sup_total + c_gas_flu_total + c_gas_contrib
    c_gas_vat        = gas_pre_vat * r_gas_vat
    c_gas_gov_total  = c_gas_contrib + c_gas_vat
    c_gas_total      = gas_pre_vat + c_gas_vat

    # ── Build result dict ─────────────────────────────────────────────────────
    return {
        # Raw consumption — None when meter reading absent
        "elecOfftakeDay":    _sv("elec_offtake_day"),
        "elecOfftakeNight":  _sv("elec_offtake_night"),
        "elecInjectionDay":  _sv("elec_injection_day"),
        "elecInjectionNight": _sv("elec_injection_night"),
        "electricityPeak":   float(elec_peak) if elec_peak is not None else None,
        "peakKw":            None,  # MONTH-level field; always None at DAY level
        "gasConsumption":    _sv("gas_consumption"),

        # Solar — None for all fields when no solar panel production data
        "solarProductionTotal":    round(solar_prod, 6)             if has_solar else None,
        "solarInjectionDay":       solar_inj_day                    if has_solar else None,
        "solarInjectionNight":     solar_inj_night                  if has_solar else None,
        "solarInjectionTotal":     solar_inj_total                  if has_solar else None,
        "solarSelfConsumed":       round(solar_self_consumed, 6)    if has_solar else None,
        "solarInjectionGainDay":   round(solar_inj_gain_day,   6)   if has_solar else None,
        "solarInjectionGainNight": round(solar_inj_gain_night, 6)   if has_solar else None,
        "solarAvoidedCost":        round(solar_avoided_cost,   6)   if has_solar else None,
        "solarTotalGain":          round(solar_total_gain,     6)   if has_solar else None,

        # Car — None for all fields when no EV charging data
        "carConsumptionDay":  car_day                                        if has_car else None,
        "carConsumptionNight": car_night                                     if has_car else None,
        "carCostDay":   round(car_cost_day,   6) if car_cost_day   is not None else None,
        "carCostNight": round(car_cost_night, 6) if car_cost_night is not None else None,
        "carCostTotal": round(car_cost_total, 6) if car_cost_total is not None else None,

        # Detailed cost breakdown
        "costs": {
            "electricity": None if not has_electricity else {
                "supplier": {
                    "subcosts": {
                        "elec_sup_day": _subcost(
                            "Afname dagtarief", c_sup_day,
                            offtake_day, r_sup_day, "EUR_PER_KWH"),
                        "elec_sup_night": _subcost(
                            "Afname nachttarief", c_sup_night,
                            offtake_night, r_sup_night, "EUR_PER_KWH"),
                        "elec_sup_green": _subcost(
                            "Bijdrage groene stroom", c_sup_green,
                            total_offtake, r_sup_green, "EUR_PER_KWH"),
                        "elec_sup_fixed": _subcost(
                            "Vaste abonnementskost", c_sup_fixed),
                    },
                    "total": round(c_sup_total, 6),
                },
                "fluvius": {
                    "subcosts": {
                        "elec_flu_dist": _subcost(
                            "Distributienettarief (variabel)", c_flu_dist,
                            total_offtake, r_flu_dist, "EUR_PER_KWH"),
                        "elec_flu_dist_fix": _subcost(
                            "Distributienettarief (vast)", c_flu_dist_fix),
                        "elec_flu_trans": _subcost(
                            "Transmissienettarief", c_flu_trans,
                            total_offtake, r_flu_trans, "EUR_PER_KWH"),
                        "elec_flu_cap": _subcost(
                            "Capaciteitstarief", 0.0),  # always 0 at DAY level
                    },
                    "total": round(c_flu_total, 6),
                },
                "government": {
                    "subcosts": {
                        "elec_gov_contribution": _subcost(
                            "Energiebijdrage", c_elec_contrib),
                        "elec_gov_vat": {
                            "description": "BTW 21%",
                            "rate":        r_elec_vat,
                            "baseAmount":  round(elec_pre_vat, 6),
                            "cost":        round(c_elec_vat,   6),
                        },
                    },
                    "total": round(c_elec_gov_total, 6),
                },
                "gains": {
                    "subcosts": {
                        "elec_sup_injection_day": _subcost(
                            "Injectietarief dag", c_sup_inj_day,
                            inj_day, r_sup_inj_day, "EUR_PER_KWH"),
                        "elec_sup_injection_night": _subcost(
                            "Injectietarief nacht", c_sup_inj_night,
                            inj_night, r_sup_inj_night, "EUR_PER_KWH"),
                    },
                    "total": round(c_gains_total, 6),
                },
                "total": round(c_elec_total, 6),
            },
            "gas": None if not has_gas else {
                "supplier": {
                    "subcosts": {
                        "gas_sup_usage": _subcost(
                            "Gas verbruikstarief", c_gas_sup_usage,
                            gas_m3, r_gas_sup_usage, "EUR_PER_M3"),
                        "gas_sup_fixed": _subcost(
                            "Gas vaste abonnementskost", c_gas_sup_fixed),
                    },
                    "total": round(c_gas_sup_total, 6),
                },
                "fluvius": {
                    "subcosts": {
                        "gas_flu_dist": _subcost(
                            "Gas distributienettarief (variabel)", c_gas_flu_dist,
                            gas_m3, r_gas_flu_dist, "EUR_PER_M3"),
                        "gas_flu_dist_fix": _subcost(
                            "Gas distributienettarief (vast)", c_gas_flu_dist_fix),
                        "gas_flu_trans": _subcost(
                            "Gas transmissienettarief", c_gas_flu_trans,
                            gas_m3, r_gas_flu_trans, "EUR_PER_M3"),
                    },
                    "total": round(c_gas_flu_total, 6),
                },
                "government": {
                    "subcosts": {
                        "gas_gov_contribution": _subcost(
                            "Gas energiebijdrage", c_gas_contrib),
                        "gas_gov_vat": {
                            "description": "BTW 21%",
                            "rate":        r_gas_vat,
                            "baseAmount":  round(gas_pre_vat, 6),
                            "cost":        round(c_gas_vat,   6),
                        },
                    },
                    "total": round(c_gas_gov_total, 6),
                },
                "total": round(c_gas_total, 6),
            },
        },
        "grandTotal": round(
            (c_elec_total if has_electricity else 0.0)
            + (c_gas_total if has_gas else 0.0),
            6),
    }
