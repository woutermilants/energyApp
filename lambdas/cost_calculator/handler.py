"""
handler.py — Lambda entry point for the cost-calculator.

Handles three event types:
  1. DynamoDB Stream event from meter-readings table (INSERT/MODIFY)
  2. DynamoDB Stream event from rates table (INSERT/MODIFY)
  3. Manual backfill invocation: {"type": "backfill", "projectId": "...", "fromDate": "YYYY-MM-DD", "toDate": "YYYY-MM-DD"}
"""

import json
import logging
import os
from datetime import datetime, timedelta

from calculator import calculate_day
from aggregator import aggregate_month, aggregate_year
from dynamo import (
    get_consumption,
    get_rates_for_date,
    get_rate_value,
    get_max_peak_kw_for_month,
    write_costs,
    query_days_in_month,
    query_months_in_year,
    query_all_days_from,
)

logger = logging.getLogger()
logger.setLevel(logging.INFO)

METER_READINGS_TABLE_ARN_FRAGMENT = os.environ.get("METER_READINGS_TABLE", "meter-readings")
RATES_TABLE_ARN_FRAGMENT          = os.environ.get("RATES_TABLE",           "rates")


def lambda_handler(event, context):
    # ── Manual backfill invocation ────────────────────────────────────────────
    if event.get("type") == "backfill":
        return _handle_backfill(event)

    # ── DynamoDB Stream event ─────────────────────────────────────────────────
    records = event.get("Records", [])
    if not records:
        logger.warning("No records in event")
        return

    # Determine event source from first record
    source_arn = records[0].get("eventSourceARN", "")
    if METER_READINGS_TABLE_ARN_FRAGMENT in source_arn:
        return _handle_meter_readings_stream(records)
    elif RATES_TABLE_ARN_FRAGMENT in source_arn:
        return _handle_rates_stream(records)
    else:
        logger.warning(f"Unknown event source: {source_arn}")


# ── Meter-readings stream ─────────────────────────────────────────────────────

def _handle_meter_readings_stream(records: list):
    processed = set()
    for record in records:
        if record.get("eventName") not in ("INSERT", "MODIFY"):
            continue
        new_image = record.get("dynamodb", {}).get("NewImage", {})
        pk = _ddb_str(new_image.get("key", {}))
        if not pk:
            continue
        # PK format: "{projectId}~{date}"
        parts = pk.split("~", 1)
        if len(parts) != 2:
            logger.warning(f"Unexpected key format: {pk}")
            continue
        project_id, date_str = parts
        if (project_id, date_str) not in processed:
            processed.add((project_id, date_str))
            _recalculate(project_id, date_str)


# ── Rates stream ──────────────────────────────────────────────────────────────

def _handle_rates_stream(records: list):
    """
    When a rate changes, recalculate all affected days from validFrom onwards.
    """
    for record in records:
        if record.get("eventName") not in ("INSERT", "MODIFY"):
            continue
        new_image = record.get("dynamodb", {}).get("NewImage", {})
        project_id = _ddb_str(new_image.get("projectId", {}))
        valid_from  = _ddb_str(new_image.get("validFrom",  {}))
        if not project_id or not valid_from:
            continue

        logger.info(f"Rate changed for {project_id} from {valid_from} — recalculating affected days")

        # Get all DAY records from validFrom onwards
        affected_days = query_all_days_from(project_id, valid_from)
        if not affected_days:
            logger.info("No existing cost records to update")
            continue

        # Recalculate each day (this also triggers MONTH and YEAR recomputation)
        processed_months = set()
        processed_years  = set()
        for day_record in affected_days:
            date_str = day_record.get("date")
            if date_str:
                _recalculate_day_only(project_id, date_str)
                year_str, month_str = date_str[:4], date_str[5:7]
                processed_months.add((year_str, month_str))
                processed_years.add(year_str)

        # Recompute each affected month and year once
        for year_str, month_str in sorted(processed_months):
            _recompute_month(project_id, year_str, month_str)
        for year_str in sorted(processed_years):
            _recompute_year(project_id, year_str)


# ── Manual backfill ───────────────────────────────────────────────────────────

def _handle_backfill(event: dict):
    """
    Recalculate all days between fromDate and toDate (inclusive).
    Event: {"type": "backfill", "projectId": "...", "fromDate": "YYYY-MM-DD", "toDate": "YYYY-MM-DD"}
    """
    project_id = event["projectId"]
    from_date  = datetime.strptime(event["fromDate"], "%Y-%m-%d")
    to_date    = datetime.strptime(event["toDate"],   "%Y-%m-%d")

    logger.info(f"Backfill {project_id} from {from_date.date()} to {to_date.date()}")

    current = from_date
    processed_months = set()
    processed_years  = set()

    while current <= to_date:
        date_str = current.strftime("%Y-%m-%d")
        _recalculate_day_only(project_id, date_str)
        year_str, month_str = date_str[:4], date_str[5:7]
        processed_months.add((year_str, month_str))
        processed_years.add(year_str)
        current += timedelta(days=1)

    for year_str, month_str in sorted(processed_months):
        _recompute_month(project_id, year_str, month_str)
    for year_str in sorted(processed_years):
        _recompute_year(project_id, year_str)

    return {"status": "ok", "message": f"Backfill complete for {project_id}"}


# ── Core recalculation ────────────────────────────────────────────────────────

def _recalculate(project_id: str, date_str: str):
    """Recalculate DAY → MONTH → YEAR for the given date."""
    _recalculate_day_only(project_id, date_str)
    year_str  = date_str[:4]
    month_str = date_str[5:7]
    _recompute_month(project_id, year_str, month_str)
    _recompute_year(project_id, year_str)


def _recalculate_day_only(project_id: str, date_str: str):
    """Compute and write the DAY cost record for one date."""
    consumption = get_consumption(project_id, date_str)
    if consumption is None:
        logger.info(f"No meter-reading for {project_id}/{date_str} — skipping")
        return

    rates = get_rates_for_date(project_id, date_str)
    if not rates:
        logger.warning(f"No rates found for {project_id}/{date_str} — writing zeros")

    day_record = calculate_day(consumption, rates, date_str)
    write_costs(project_id, f"DAY#{date_str}", day_record)
    logger.info(f"Wrote DAY#{date_str} for {project_id} — grandTotal={day_record['grandTotal']}")


def _recompute_month(project_id: str, year_str: str, month_str: str):
    """Re-aggregate all DAY records for the month and write the MONTH record."""
    day_records = query_days_in_month(project_id, year_str, month_str)

    # Determine the last day of the month for rate lookup
    last_day = _last_day_of_month(year_str, month_str)
    cap_rate      = get_rate_value(project_id, "elec_flu_cap",      last_day)
    elec_vat_rate = get_rate_value(project_id, "elec_gov_vat",      last_day)
    peak_kw       = get_max_peak_kw_for_month(project_id, year_str, month_str)

    month_record = aggregate_month(day_records, peak_kw, cap_rate, elec_vat_rate)
    sk = f"MONTH#{year_str}-{month_str.zfill(2)}"
    write_costs(project_id, sk, month_record)
    logger.info(f"Wrote {sk} for {project_id} — grandTotal={month_record['grandTotal']}")


def _recompute_year(project_id: str, year_str: str):
    """Re-aggregate all MONTH records for the year and write the YEAR record."""
    month_records = query_months_in_year(project_id, year_str)
    year_record   = aggregate_year(month_records)
    write_costs(project_id, f"YEAR#{year_str}", year_record)
    logger.info(f"Wrote YEAR#{year_str} for {project_id} — grandTotal={year_record['grandTotal']}")


# ── DynamoDB stream deserialization helpers ───────────────────────────────────

def _ddb_str(attr: dict) -> str:
    """Extract string value from a DynamoDB stream attribute dict {"S": "..."}."""
    return attr.get("S", "")


def _last_day_of_month(year_str: str, month_str: str) -> str:
    """Return the last day of the given month as YYYY-MM-DD."""
    year  = int(year_str)
    month = int(month_str)
    if month == 12:
        last = datetime(year + 1, 1, 1) - timedelta(days=1)
    else:
        last = datetime(year, month + 1, 1) - timedelta(days=1)
    return last.strftime("%Y-%m-%d")
