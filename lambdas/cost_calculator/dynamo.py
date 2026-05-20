"""
dynamo.py — DynamoDB read/write helpers for the cost-calculator Lambda.

Table names are read from environment variables:
  METER_READINGS_TABLE  (default: meter-readings)
  RATES_TABLE           (default: rates)
  COSTS_TABLE           (default: costs)
"""

import os
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Optional

import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb")

METER_READINGS_TABLE = os.environ.get("METER_READINGS_TABLE", "raw-meter-data")
RATES_TABLE          = os.environ.get("RATES_TABLE",          "rates")
COSTS_TABLE          = os.environ.get("COSTS_TABLE",          "costs")

_meter_readings = dynamodb.Table(METER_READINGS_TABLE)
_rates          = dynamodb.Table(RATES_TABLE)
_costs          = dynamodb.Table(COSTS_TABLE)


# ── Decimal helpers ───────────────────────────────────────────────────────────

def _to_python(obj):
    """Recursively convert Decimal → float/int for DynamoDB items."""
    if isinstance(obj, Decimal):
        f = float(obj)
        return int(f) if f == int(f) else f
    if isinstance(obj, dict):
        return {k: _to_python(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_to_python(v) for v in obj]
    return obj


def _to_decimal(obj):
    """Recursively convert float → Decimal for DynamoDB writes."""
    if isinstance(obj, float):
        return Decimal(str(obj))
    if isinstance(obj, dict):
        return {k: _to_decimal(v) for k, v in obj.items() if v is not None}
    if isinstance(obj, list):
        return [_to_decimal(v) for v in obj]
    return obj


# ── Meter-readings ────────────────────────────────────────────────────────────

def get_reading(project_id: str, date_str: str) -> Optional[dict]:
    """
    Fetch a single meter-readings record.

    PK: "{projectId}~{date_str}"
    Returns None if the record does not exist.
    """
    pk = f"{project_id}~{date_str}"
    resp = _meter_readings.get_item(Key={"key": pk})
    item = resp.get("Item")
    return _to_python(item) if item else None


def get_consumption(project_id: str, date_str: str) -> Optional[dict]:
    """
    Compute daily consumption by diffing today's and yesterday's readings.

    Returns a dict with keys:
      elec_offtake_day, elec_offtake_night,
      elec_injection_day, elec_injection_night,
      electricity_peak,
      solar_panel_production_total,
      car_consumption_day, car_consumption_night,
      gas_consumption

    Returns None if today's reading does not exist.
    """
    today = get_reading(project_id, date_str)
    if today is None:
        return None

    prev_date = (datetime.strptime(date_str, "%Y-%m-%d") - timedelta(days=1)).strftime("%Y-%m-%d")
    yesterday = get_reading(project_id, prev_date)

    def delta(field: str) -> Optional[float]:
        """Return None when today's reading lacks the field or yesterday's reading is missing."""
        if field not in today:
            return None
        if yesterday is None:
            return None
        t = float(today[field] or 0.0)
        y = float(yesterday.get(field, 0.0))
        return max(0.0, t - y)  # never negative (meter reset edge case)

    def direct(field: str) -> Optional[float]:
        """Return None when today's reading lacks the field (feature doesn't exist)."""
        if field not in today:
            return None
        return float(today[field] or 0.0)

    consumption: dict = {
        "elec_offtake_day":             delta("electricityOfftakeMeterReadingDay"),
        "elec_offtake_night":           delta("electricityOfftakeMeterReadingNight"),
        "elec_injection_day":           delta("electricityInjectionMeterReadingDay"),
        "elec_injection_night":         delta("electricityInjectionMeterReadingNight"),
        "electricity_peak":             today.get("electricityPeak"),  # intentionally nullable
        "solar_panel_production_total": direct("solarPanelProductionTotal"),
        "car_consumption_day":          direct("carConsumptionDay"),
        "car_consumption_night":        direct("carConsumptionNight"),
        "gas_consumption":              delta("gasMeterReading"),
    }
    # Drop keys where value is None — their absence signals the meter/feature
    # doesn't exist for this installation. Keep electricity_peak even when None
    # (it's a nullable direct reading, not a missing feature).
    return {k: v for k, v in consumption.items()
            if v is not None or k == "electricity_peak"}


# ── Rates ─────────────────────────────────────────────────────────────────────

def get_rates_for_date(project_id: str, date_str: str) -> dict:
    """
    Return a dict mapping subcost → rate value for all subcosts valid on date_str.

    A rate is valid when: validFrom <= date_str <= validTo.
    For multiple valid rates for the same subcost (shouldn't happen with clean data),
    the one with the latest validFrom wins.

    The rates table has a GSI on projectId (GSI name: ProjectIdIndex).
    """
    resp = _rates.query(
        IndexName="ProjectIdIndex",
        KeyConditionExpression=Key("projectId").eq(project_id),
    )
    items = _to_python(resp.get("Items", []))

    # Filter to rates valid on date_str and pick latest validFrom per subcost
    valid: dict[str, dict] = {}
    for item in items:
        valid_from = item.get("validFrom", "")
        valid_to   = item.get("validTo", "9999-12-31")
        subcost    = item.get("subcost")
        if not subcost:
            continue
        if valid_from <= date_str <= valid_to:
            existing = valid.get(subcost)
            if existing is None or valid_from > existing.get("validFrom", ""):
                valid[subcost] = item

    return {k: float(v["value"]) for k, v in valid.items()}


def get_rate_value(project_id: str, subcost_key: str, date_str: str) -> float:
    """Convenience: get a single rate value, 0.0 if not found."""
    rates = get_rates_for_date(project_id, date_str)
    return rates.get(subcost_key, 0.0)


def get_max_peak_kw_for_month(project_id: str, year: str, month: str) -> Optional[float]:
    """
    Scan meter-readings for the given month and return max(electricityPeak).
    Returns None if no peak readings exist for the month.
    """
    month_padded = month.zfill(2)
    # PK format: "{projectId}~{date}" → scan all days in the month
    # Use a filter on the key prefix
    resp = _meter_readings.scan(
        FilterExpression=(
            boto3.dynamodb.conditions.Attr("projectId").eq(project_id)
            & boto3.dynamodb.conditions.Attr("date").begins_with(f"{year}-{month_padded}")
            & boto3.dynamodb.conditions.Attr("electricityPeak").exists()
        )
    )
    items = _to_python(resp.get("Items", []))
    peaks = [float(item["electricityPeak"]) for item in items if item.get("electricityPeak")]
    return max(peaks) if peaks else None


# ── Costs ─────────────────────────────────────────────────────────────────────

def write_costs(project_id: str, sk: str, cost_record: dict) -> None:
    """
    Write a cost record to the costs table.

    SK examples: "DAY#2025-10-10", "MONTH#2025-10", "YEAR#2025"
    """
    granularity = sk.split("#")[0]  # DAY | MONTH | YEAR
    date        = sk.split("#")[1]  # YYYY-MM-DD | YYYY-MM | YYYY

    item = {
        "PK":          project_id,
        "SK":          sk,
        "granularity": granularity,
        "date":        date,
        **cost_record,
    }
    _costs.put_item(Item=_to_decimal(item))


def query_days_in_month(project_id: str, year: str, month: str) -> list:
    """
    Query all DAY cost records for a given year/month from the costs table.
    Returns a list of item dicts sorted by date ascending.
    """
    month_padded = month.zfill(2)
    prefix_start = f"DAY#{year}-{month_padded}-01"
    prefix_end   = f"DAY#{year}-{month_padded}-31"

    resp = _costs.query(
        KeyConditionExpression=(
            Key("PK").eq(project_id)
            & Key("SK").between(prefix_start, prefix_end)
        )
    )
    items = _to_python(resp.get("Items", []))
    return sorted(items, key=lambda x: x.get("SK", ""))


def query_months_in_year(project_id: str, year: str) -> list:
    """
    Query all MONTH cost records for a given year from the costs table.
    Returns a list of item dicts sorted by date ascending.
    """
    resp = _costs.query(
        KeyConditionExpression=(
            Key("PK").eq(project_id)
            & Key("SK").begins_with(f"MONTH#{year}-")
        )
    )
    items = _to_python(resp.get("Items", []))
    return sorted(items, key=lambda x: x.get("SK", ""))


def query_all_days_from(project_id: str, from_date: str) -> list:
    """
    Query all DAY cost records with date >= from_date (used for rate-change recalculation).
    Returns list sorted by date ascending.
    """
    resp = _costs.query(
        KeyConditionExpression=(
            Key("PK").eq(project_id)
            & Key("SK").between(f"DAY#{from_date}", "DAY#9999-99-99")
        )
    )
    items = _to_python(resp.get("Items", []))
    return sorted(items, key=lambda x: x.get("SK", ""))
