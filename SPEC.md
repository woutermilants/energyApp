# Energy Dashboard — Specification

## Purpose
A web app that displays the exact cost breakdown of home energy and utility consumption per day, month, and year — split by billing party (supplier, Fluvius, government).

## Utilities
- **Electricity**: day/night tariff, digital meter
- **Gas**
- **Solar panels**: `solarPanelProductionTotal` (direct daily kWh), injection day/night from meter reading deltas, self-consumption = production - injection (day rate assumed for avoided cost)
- **Car**: `carConsumptionDay` + `carConsumptionNight` fields in meter-readings (direct daily kWh, not cumulative)
- ~~**Water**~~: out of scope for v1

---

## Tech Stack
- **Frontend**: React + `material-react-table` (MRT) for all three tables
- **Row expansion**: MRT built-in expand/collapse — year → month → day
- **Styling**: MUI (Material UI) components and theming

---

## UI Structure

Four independent `material-react-table` tables, stacked vertically on a single page.

### UX convention — day/night columns

For every field that has a day and a night variant, a **total column** is shown by default.
A small **"Details"** hyperlink in the total column header expands it into the individual day and night sub-columns (the total column is then hidden). A **"Verberg"** link collapses them back.

This applies to:
- **Table 2**: Injectie (dag/nacht → totaal), Opbrengst injectie (dag/nacht → totaal)
- **Table 3**: Afname kWh (dag/nacht → totaal), Wagen kWh (dag/nacht → totaal), Leverancier afname € (dag/nacht → totaal), Leverancier injectie € (dag/nacht → totaal), Fluvius distributie dag (variabel/vast → subtotaal), Fluvius distributie nacht (variabel/vast → subtotaal)
- **Table 4**: No day/night splits — gas has a single tariff

---

### Table 1 — Overzicht (last 10 years, no expansion)

| Jaar | Verbruik elektriciteit | Verbruik gas | Totale kost | Besparing zonnepanelen | Kost wagen |
|------|------------------------|--------------|-------------|------------------------|------------|
| 2016 | XXX kWh                | XXX m³       | €XXX.XX     | +€XXX.XX               | €XXX.XX    |
| ...  |                        |              |             |                        |            |
| 2025 | XXX kWh                | XXX m³       | €XXX.XX     | +€XXX.XX               | €XXX.XX    |

- **Verbruik elektriciteit**: `elecOfftakeDay + elecOfftakeNight` (kWh)
- **Verbruik gas**: `gasConsumption` (m³)
- **Totale kost**: grand total electricity + gas (€)
- **Besparing zonnepanelen**: `solarTotalGain` (injection credit + avoided cost) (€)
- **Kost wagen**: `carCostDay + carCostNight` (€)

---

### Table 2 — Zonnepanelen (year → month → day)

Columns shown at every level (year / month / day). Day/night pairs follow the Details convention above.

| Periode | Productie totaal | Injectie totaal *(Details → dag / nacht)* | Zelfverbruik | Opbrengst injectie *(Details → dag / nacht)* | Vermeden kost | Totale opbrengst |
|---------|------------------|-------------------------------------------|--------------|----------------------------------------------|---------------|------------------|
| 2025    | XXX kWh          | XXX kWh                                   | XXX kWh      | €XX.XX                                       | €XX.XX        | €XX.XX           |

> Zelfverbruik = productie - injectie totaal. Vermeden kost berekend aan dagtarief (weekdag) of nachttarief (zaterdag + zondag) — Belgisch dag/nachttarief: nachtmeter loopt de hele dag in het weekend.

Expand year → shows one row per month.
Expand month → shows one row per day.

---

### Table 3 — Elektriciteit kostenoverzicht (year → month → day)

Electricity costs only. Columns grouped into sections. Shown at every level (year / month / day). Day/night pairs follow the Details convention above.

**Verbruik**
| Periode | Afname totaal *(Details → dag / nacht)* (kWh) | Wagen totaal *(Details → dag / nacht)* (kWh) |

**Leverancier**
| Afname totaal *(Details → dag / nacht)* (€) | Bijdrage groene stroom (€) | Vaste kost (€) | Injectie totaal *(Details → dag / nacht)* (€) | Totaal leverancier (€) |

**Fluvius**
| Dist. dag *(Details → variabel / vast)* (€) | Dist. nacht *(Details → variabel / vast)* (€) | Transmissie (€) | Capaciteitstarief (€) | Totaal Fluvius (€) |

**Overheid**
| Energiebijdrage (€) | BTW (€) | Totaal overheid (€) |

**Totaal**
| Totaal elektriciteit (€) |

Expand year → shows one row per month.
Expand month → shows one row per day.

> Note: `Capaciteitstarief` is only non-zero at month level (based on max peak kW of that month).
> At day level it shows €0.00 or is omitted.

---

### Table 4 — Gas kostenoverzicht (year → month → day)

Gas costs only. No day/night splits. Columns grouped into sections. Shown at every level (year / month / day).

**Verbruik**
| Periode | Verbruik (m³) |

**Leverancier**
| Verbruik (€) | Vaste kost (€) | Totaal leverancier (€) |

**Fluvius**
| Distributie variabel (€) | Distributie vast (€) | Transmissie (€) | Totaal Fluvius (€) |

**Overheid**
| Energiebijdrage (€) | BTW (€) | Totaal overheid (€) |

**Totaal**
| Totaal gas (€) |

Expand year → shows one row per month.
Expand month → shows one row per day.

---

## Data Model

### DynamoDB Table: `raw-meter-data` (external, existing)
This table exists outside this project and is managed independently.
The CDK stack imports it read-only and attaches to its existing stream:
- **Table name**: `raw-meter-data`
- **Stream ARN**: `arn:aws:dynamodb:eu-central-1:536442584405:table/raw-meter-data/stream/2026-03-13T11:05:40.888`
- **Region**: `eu-central-1`

One record per day. All sensor/meter fields are **optional** — absence means no reading was available, not zero consumption.

```
key                              PK: "{projectId}~{date}"
projectId                        string (e.g. "Graethemstraat1")
date                             string (YYYY-MM-DD)
time                             string ("23:59:00")

# Electricity — cumulative meter readings (kWh); absent when meter not read
electricityOfftakeMeterReadingDay     number?
electricityOfftakeMeterReadingNight   number?
electricityInjectionMeterReadingDay   number?
electricityInjectionMeterReadingNight number?

# Peak power — present on some days only (kW)
electricityPeak                        number?

# EV — direct daily consumption (NOT cumulative), kWh charged that day; absent when not charged / not recorded
carConsumptionDay                number?
carConsumptionNight              number?

# Gas — cumulative meter reading (m³); absent when meter not read
gasMeterReading                  number?

# Water — cumulative meter reading (m³)  [TBD: field to be added]
waterMeterReading                number? (planned)

# Solar — direct daily production (NOT cumulative), kWh produced that day; absent when inverter not reporting
solarPanelProductionTotal        number?

lastModified                     string (ISO timestamp)
touchId                          number
```

**Important**: records store cumulative readings, not daily consumption.
Daily consumption = `today.reading - yesterday.reading` per field.

**Absent fields are not the same as zero.** Every field in `raw-meter-data` is optional. A missing field means the sensor/meter was not present or the reading was not recorded — it does **not** mean the consumption was zero. The cost calculator must treat a missing field as `null` and skip any computation that depends on it. Writing `0` for a missing reading would corrupt aggregates and historical comparisons.

| Field absent | Meaning | Correct behaviour |
|---|---|---|
| `electricityOfftakeMeterReadingDay` / `Night` | Electricity meter not read | Skip all electricity consumption and cost calculation for that day |
| `electricityInjectionMeterReadingDay` / `Night` | Injection meter not read | Skip injection delta + solar injection/gain |
| `gasMeterReading` | Gas meter not read | Skip gas consumption and cost calculation |
| `solarPanelProductionTotal` | Solar production not recorded | Skip all solar fields (production, self-consumption, avoided cost) |
| `carConsumptionDay` / `Night` | EV not charged / field absent | Skip EV cost calculation for that day |
| `electricityPeak` | No peak reading that day | Omit from month's max; only non-null values feed `max(peakKw)` |

**Peak power**: only some daily records have `electricityPeak`. For the monthly
capaciteitstarief, use `max(electricityPeak)` across all days in that month where the field is present (non-null).

### DynamoDB Table: `energy-dashboard-rates-{stage}`
One record per rate, with validity period.
```
rateId          PK: string (e.g. "elec-flu-dist-day-2025-Q1")
projectId       string
validFrom       string (YYYY-MM-DD)
validTo         string (YYYY-MM-DD, or "9999-12-31" for open-ended)
utility         enum: ELECTRICITY | GAS | WATER
category        enum: SUPPLIER | FLUVIUS | GOVERNMENT
subcost         string (see subcost definitions below)
value           number
unit            enum: EUR_PER_KWH | EUR_PER_M3 | EUR_PER_KW_PER_MONTH
                      EUR_PER_YEAR | PERCENTAGE
description     string (human-readable label shown in UI)
```

### Subcost definitions

#### Electricity — Supplier
| subcost key                | unit          | description                               |
|----------------------------|---------------|-------------------------------------------|
| `elec_sup_day`             | EUR_PER_KWH   | Afname dagtarief                          |
| `elec_sup_night`           | EUR_PER_KWH   | Afname nachttarief                        |
| `elec_sup_green`           | EUR_PER_KWH   | Bijdrage groene stroom (on total offtake) |
| `elec_sup_fixed`           | EUR_PER_YEAR  | Vaste abonnementskost                     |
| `elec_sup_injection_day`   | EUR_PER_KWH   | Injectietarief dag (applied as negative)  |
| `elec_sup_injection_night` | EUR_PER_KWH   | Injectietarief nacht (applied as negative)|

#### Electricity — Fluvius
| subcost key              | unit                  | description                              |
|--------------------------|-----------------------|------------------------------------------|
| `elec_flu_dist_day`      | EUR_PER_KWH           | Distributienettarief afname dag (variable)|
| `elec_flu_dist_day_fix`  | EUR_PER_YEAR          | Distributienettarief afname dag (fixed)  |
| `elec_flu_dist_night`    | EUR_PER_KWH           | Distributienettarief afname nacht (variable)|
| `elec_flu_dist_night_fix`| EUR_PER_YEAR          | Distributienettarief afname nacht (fixed)|
| `elec_flu_trans`         | EUR_PER_KWH           | Transmissienettarief                     |
| `elec_flu_cap`           | EUR_PER_KW_PER_MONTH  | Capaciteitstarief (peak kW of month)     |

#### Electricity — Government
| subcost key              | unit          | description                          |
|--------------------------|---------------|--------------------------------------|
| `elec_gov_contribution`  | EUR_PER_YEAR  | Energiebijdrage (federal)            |
| `elec_gov_vat`           | PERCENTAGE    | BTW 21%                              |

#### Gas — Supplier
| subcost key              | unit          | description                          |
|--------------------------|---------------|--------------------------------------|
| `gas_sup_usage`          | EUR_PER_M3    | Usage rate                           |
| `gas_sup_fixed`          | EUR_PER_YEAR  | Fixed subscription fee               |

#### Gas — Fluvius
| subcost key              | unit          | description                          |
|--------------------------|---------------|--------------------------------------|
| `gas_flu_dist`           | EUR_PER_M3    | Distributienettarief (variable)      |
| `gas_flu_dist_fix`       | EUR_PER_YEAR  | Distributienettarief (fixed)         |
| `gas_flu_trans`          | EUR_PER_M3    | Transmissienettarief                 |

#### Gas — Government
| subcost key              | unit          | description                          |
|--------------------------|---------------|--------------------------------------|
| `gas_gov_contribution`   | EUR_PER_YEAR  | Energiebijdrage (federal)            |
| `gas_gov_vat`            | PERCENTAGE    | BTW 21%                              |

#### Water — De Watergroep
| subcost key              | unit          | description                          |
|--------------------------|---------------|--------------------------------------|
| `water_fixed`            | EUR_PER_YEAR  | Fixed annual fee                     |
| `water_usage`            | EUR_PER_M3    | Usage rate                           |
| `water_sanitation`       | EUR_PER_M3    | Sanitation / riolering               |
| `water_vat`              | PERCENTAGE    | BTW 6%                               |

---

### How annual/fixed costs are allocated

| Granularity | Annual cost allocation                        |
|-------------|-----------------------------------------------|
| Daily       | `annual_cost / days_in_year`                  |
| Monthly     | `annual_cost / 12`                            |
| Yearly      | `annual_cost` (full amount)                   |

This applies to all `EUR_PER_YEAR` subcosts (fixed fees, energy contribution, etc.)

---

### DynamoDB Table: `energy-dashboard-costs-{stage}` (precomputed, single table)

**Key design:**
```
PK: projectId                    e.g. "Graethemstraat1"
SK: {granularity}#{date}         e.g. "DAY#2025-10-10"
                                      "MONTH#2025-10"
                                      "YEAR#2025"
```

**Query patterns:**
- All days in a month:  `PK = proj`, `SK between DAY#2025-10-01 and DAY#2025-10-31`
- All months in a year: `PK = proj`, `SK begins_with MONTH#2025`
- All years:            `PK = proj`, `SK begins_with YEAR#`
- Specific day:         `PK = proj`, `SK = DAY#2025-10-10`

**Item structure (same shape for DAY / MONTH / YEAR):**

Fields are **omitted entirely** when the underlying source data was absent — they are never written as `0` to stand in for a missing reading. Aggregates (MONTH/YEAR) omit a field only if *all* contributing DAY records also omit it; if at least one DAY record has the field, the aggregate sums only the present values.

```
PK                    string
SK                    string
granularity           enum: DAY | MONTH | YEAR
date                  string (YYYY-MM-DD | YYYY-MM | YYYY)

# Electricity consumption — omitted when meter readings are absent
elecOfftakeDay          number? (kWh)
elecOfftakeNight        number? (kWh)
elecInjectionDay        number? (kWh)
elecInjectionNight      number? (kWh)
peakKw                  number? (kW) — max of month (MONTH only), omitted for DAY/YEAR
                                       or when no electricityPeak readings exist

# Gas — omitted when meter reading is absent
gasConsumption          number? (m³)

# Solar — omitted when solarPanelProductionTotal is absent
solarProductionTotal    number? (kWh)   # = solarPanelProductionTotal
solarInjectionDay       number? (kWh)   # delta of electricityInjectionMeterReadingDay
solarInjectionNight     number? (kWh)   # delta of electricityInjectionMeterReadingNight
solarInjectionTotal     number? (kWh)   # solarInjectionDay + solarInjectionNight
solarSelfConsumed       number? (kWh)   # solarProductionTotal - solarInjectionTotal

# Solar financial gain — omitted when solar fields are absent
solarInjectionGainDay   number? (€)
solarInjectionGainNight number? (€)
solarAvoidedCost        number? (€)     # Belgian day/night meter: night tariff all day Sat+Sun
solarTotalGain          number? (€)

# EV — omitted when carConsumption fields are absent
carConsumptionDay       number? (kWh)
carConsumptionNight     number? (kWh)
carCostDay              number? (€)
carCostNight            number? (€)
carCostTotal            number? (€)

# Cost breakdown — entire electricity/gas block omitted when all source readings absent
costs:
  electricity:              # omitted when elecOfftake readings are absent
    supplier:
      subcosts:
        elec_sup_day:             { description, consumption, rate, cost }
        elec_sup_night:           { description, consumption, rate, cost }
        elec_sup_green:           { description, consumption, rate, cost }
        elec_sup_fixed:           { description, cost }
        elec_sup_injection_day:   { description, consumption, rate, cost }  # negative; omitted if injection absent
        elec_sup_injection_night: { description, consumption, rate, cost }  # negative; omitted if injection absent
      total: number
    fluvius:
      subcosts:
        elec_flu_dist_day:      { description, consumption, rate, cost }
        elec_flu_dist_day_fix:  { description, cost }
        elec_flu_dist_night:    { description, consumption, rate, cost }
        elec_flu_dist_night_fix:{ description, cost }
        elec_flu_trans:         { description, consumption, rate, cost }
        elec_flu_cap:           { description, peakKw, rate, cost }  # MONTH only; omitted if no peakKw
      total: number
    government:
      subcosts:
        elec_gov_contribution: { description, cost }
        elec_gov_vat:          { description, rate, baseAmount, cost }
      total: number
    total: number

  gas:                      # omitted when gasMeterReading is absent
    supplier:
      subcosts:
        gas_sup_usage: { description, consumption, rate, cost }
        gas_sup_fixed: { description, cost }
      total: number
    fluvius:
      subcosts:
        gas_flu_dist:     { description, consumption, rate, cost }
        gas_flu_dist_fix: { description, cost }
        gas_flu_trans:    { description, consumption, rate, cost }
      total: number
    government:
      subcosts:
        gas_gov_contribution: { description, cost }
        gas_gov_vat:          { description, rate, baseAmount, cost }
      total: number
    total: number

grandTotal: number   # sum of whichever utility totals are present
```

**Note on capaciteitstarief in DAY records:**
The capaciteitstarief is a monthly charge. In DAY records it is omitted.
In MONTH records it is computed as `max(peakKw in month) × rate`, only when at least one day has a non-null `electricityPeak`.
In YEAR records it is the sum of monthly capaciteitstarief values (only present months contribute).

---

## Authentication

- **Provider**: Amazon Cognito User Pool
- **AppSync auth mode**: `AMAZON_COGNITO_USER_POOLS`
- **projectId binding**: stored as a custom attribute `custom:projectId` on the Cognito user
- **Authorization flow**:
  1. User logs in via Cognito (hosted UI or Amplify)
  2. JWT token issued, containing `custom:projectId` in claims
  3. Frontend sends JWT with every AppSync request
  4. AppSync resolver reads `custom:projectId` from `$ctx.identity.claims` and scopes all DynamoDB queries to that projectId — the frontend never passes `projectId` as an argument
  5. A user can only ever see data for their own projectId

```
Frontend → Cognito (login) → JWT token
Frontend → AppSync (query + JWT) → resolver reads projectId from token → DynamoDB
```

**Frontend**: use AWS Amplify (`@aws-amplify/auth`) for Cognito sign-in/sign-out flow. Show a login screen if unauthenticated, redirect to dashboard on success.

---

## Architecture

```
┌─────────────────────────────────────────────┐
│        Frontend (S3 + CloudFront)            │
│        React + material-react-table          │
│        @aws-amplify/auth (Cognito)           │
└──────────┬──────────────────────────────────┘
           │ JWT (Cognito)     │ AppSync GraphQL + JWT
           ▼                   ▼
┌──────────────────┐  ┌────────────────────────┐
│  Cognito         │  │  AWS AppSync            │
│  User Pool       │  │  Auth: Cognito          │
│  custom:projectId│  │  Resolvers read         │
└──────────────────┘  │  projectId from JWT     │
                      │  (never from client)    │
                      └───────────┬────────────┘
                                  │
                      ┌───────────▼────────────┐
                      │  DynamoDB: `costs`      │
                      │  DAY / MONTH / YEAR     │
                      └───────────▲────────────┘
                                  │
                      ┌───────────┴────────────┐
                      │  Lambda: cost-calculator│
                      │  Trigger: DynamoDB      │
                      │  Stream on              │
                      │  raw-meter-data         │
                      │  (external table)       │
                      │                        │
                      │  1. Compute deltas      │
                      │  2. Fetch rates         │
                      │  3. Write DAY record    │
                      │  4. Recompute MONTH     │
                      │  5. Recompute YEAR      │
                      └──────┬─────────────┬───┘
                             │             │
                   ┌─────────────┐ ┌──────────────┐
                   │raw-meter-data│ │    rates     │
                   │ (external)  │ │  (DynamoDB)  │
                   └──────▲──────┘ └──────────────┘
                          │ stream (listen only)
```

**AppSync resolvers** are direct DynamoDB resolvers (no Lambda needed for reads) — fast and cheap.
The **cost-calculator Lambda** does all the heavy lifting on write.

---

## GraphQL Schema (AppSync)

```graphql
type Subcost {
  key: String!
  description: String!
  cost: Float!
  consumption: Float     # null for fixed costs
  rate: Float            # null for fixed costs
  unit: String
}

type CategoryCost {
  subcosts: [Subcost!]!
  total: Float!
}

type UtilityCost {
  supplier: CategoryCost!
  fluvius: CategoryCost!
  government: CategoryCost!
  total: Float!
}

type SolarData {
  productionTotal: Float!
  injectionDay: Float         # null when injection meter readings were absent
  injectionNight: Float
  injectionTotal: Float
  selfConsumed: Float!        # productionTotal - (injectionDay + injectionNight), treats absent injection as 0
  injectionGainDay: Float     # null when injection absent
  injectionGainNight: Float
  avoidedCost: Float!         # selfConsumed × day rate (weekday) or night rate (weekend)
  totalGain: Float!           # sum of present gain fields
}

type CarData {
  consumptionDay: Float       # null when not recorded
  consumptionNight: Float
  costDay: Float
  costNight: Float
  costTotal: Float!
}

type CostRecord {
  period: String!         # YYYY-MM-DD | YYYY-MM | YYYY
  granularity: String!    # DAY | MONTH | YEAR
  elecOfftakeDay: Float   # null when electricity meter readings were absent
  elecOfftakeNight: Float
  elecInjectionDay: Float # null when injection meter readings were absent
  elecInjectionNight: Float
  gasConsumption: Float   # null when gas meter reading was absent
  peakKw: Float           # MONTH level only; null when no electricityPeak readings in month
  solar: SolarData        # null when solarPanelProductionTotal was absent
  car: CarData            # null when carConsumption fields were absent
  electricity: UtilityCost  # null when electricity readings were absent
  gas: UtilityCost          # null when gas reading was absent
  grandTotal: Float!
}

type Query {
  # projectId is NOT a client argument — resolved from JWT claims server-side

  # Table 1 + Table 2 + Table 3 top level
  yearlyRecords: [CostRecord!]!

  # Expand year → months
  monthlyRecords(year: Int!): [CostRecord!]!

  # Expand month → days
  dailyRecords(year: Int!, month: Int!): [CostRecord!]!
}
```

---

## Lambda: cost-calculator

### Triggers
| Event | Source | Action |
|-------|--------|--------|
| Meter reading inserted or updated | DynamoDB Stream on `raw-meter-data` (existing external table) | Recalculate DAY → MONTH → YEAR for that date |
| Rate inserted or updated | DynamoDB Stream on `rates` | Recalculate DAY → MONTH → YEAR for all days where date >= `validFrom` of the changed rate |
| Manual backfill | Direct Lambda invocation | Recalculate all days for a given projectId in date order |

> Bulk imports (init only) will cause redundant MONTH/YEAR recomputation but this is acceptable — it only happens during development/setup.

### Pseudocode
```python
def handle(event):
    for record in event['Records']:
        project_id, date = parse_key(record)
        recalculate(project_id, date)

def recalculate(project_id: str, date: str):
    # 1. Compute daily consumption (returns None for absent fields)
    today     = get_reading(project_id, date)
    yesterday = get_reading(project_id, prev_day(date))
    consumption = delta(today, yesterday)  # field is None if either reading is None

    # 2. Fetch rates valid on date
    rates = get_rates_for_date(project_id, date)

    # 3. Calculate daily subcosts — each block is skipped if its inputs are None
    day_costs = calculate_day(consumption, rates, date)

    # 4. Write DAY record (only writes fields that are not None)
    write_costs(project_id, f"DAY#{date}", day_costs)

    # 5. Recompute MONTH record
    year, month = date[:7].split('-')
    all_days = query_days_in_month(project_id, year, month)
    month_costs = aggregate_month(all_days)  # sums only present fields; max(peakKw) over non-None values
    write_costs(project_id, f"MONTH#{year}-{month}", month_costs)

    # 6. Recompute YEAR record
    all_months = query_months_in_year(project_id, year)
    year_costs = aggregate_year(all_months)  # sums only present fields
    write_costs(project_id, f"YEAR#{year}", year_costs)

def calculate_day(consumption, rates, date):
    days = days_in_year(date)
    result = {}

    # ── Electricity ─────────────────────────────────────────────────────────
    # Skip entire electricity block if offtake readings are absent
    if consumption.elec_offtake_day is not None and consumption.elec_offtake_night is not None:
        elec_sup_day   = consumption.elec_offtake_day   * rates['elec_sup_day']
        elec_sup_night = consumption.elec_offtake_night * rates['elec_sup_night']
        elec_sup_green = (consumption.elec_offtake_day + consumption.elec_offtake_night) \
                         * rates['elec_sup_green']
        elec_sup_fixed = rates['elec_sup_fixed'] / days

        # Injection subcosts: only if injection readings are present
        if consumption.elec_injection_day is not None and consumption.elec_injection_night is not None:
            elec_sup_inj_day   = consumption.elec_injection_day   * rates['elec_sup_injection_day']   * -1
            elec_sup_inj_night = consumption.elec_injection_night * rates['elec_sup_injection_night'] * -1
        else:
            elec_sup_inj_day = elec_sup_inj_night = None  # omit from subcosts

        elec_flu_dist_day       = consumption.elec_offtake_day   * rates['elec_flu_dist_day']
        elec_flu_dist_day_fix   = rates['elec_flu_dist_day_fix']   / days
        elec_flu_dist_night     = consumption.elec_offtake_night * rates['elec_flu_dist_night']
        elec_flu_dist_night_fix = rates['elec_flu_dist_night_fix'] / days
        elec_flu_trans          = (consumption.elec_offtake_day + consumption.elec_offtake_night) \
                                  * rates['elec_flu_trans']
        # capaciteitstarief: omitted at DAY level, computed at MONTH level only

        elec_pre_vat = sum of all present elec supplier + fluvius costs
        elec_contrib = rates['elec_gov_contribution'] / days
        elec_vat     = (elec_pre_vat + elec_contrib) * rates['elec_gov_vat']

        result['electricity'] = build_electricity_cost_block(...)

    # ── Solar ────────────────────────────────────────────────────────────────
    # Skip solar block if production is absent
    if consumption.solar_panel_production_total is not None:
        # Injection gain requires injection readings
        if consumption.elec_injection_day is not None and consumption.elec_injection_night is not None:
            solar_inj_gain_day   = consumption.elec_injection_day   * rates['elec_sup_injection_day']
            solar_inj_gain_night = consumption.elec_injection_night * rates['elec_sup_injection_night']
        else:
            solar_inj_gain_day = solar_inj_gain_night = None

        solar_self_consumed = consumption.solar_panel_production_total \
                              - (consumption.elec_injection_day or 0) \
                              - (consumption.elec_injection_night or 0)
        is_weekend = date.weekday() >= 5
        avoided_rate = rates['elec_sup_night'] if is_weekend else rates['elec_sup_day']
        solar_avoided_cost = solar_self_consumed * avoided_rate
        result['solar'] = build_solar_block(...)

    # ── EV ───────────────────────────────────────────────────────────────────
    # Skip EV block if car consumption fields are absent
    if consumption.car_consumption_day is not None or consumption.car_consumption_night is not None:
        # all-in rate based on electricity costs; only compute if electricity block was computed
        if 'electricity' in result:
            allin_day_rate   = elec_total_day_cost   / consumption.elec_offtake_day   if consumption.elec_offtake_day   else 0
            allin_night_rate = elec_total_night_cost / consumption.elec_offtake_night if consumption.elec_offtake_night else 0
        car_cost_day   = (consumption.car_consumption_day   or 0) * allin_day_rate
        car_cost_night = (consumption.car_consumption_night or 0) * allin_night_rate
        result['car'] = build_car_block(...)

    # ── Gas ──────────────────────────────────────────────────────────────────
    # Skip gas block if meter reading is absent (i.e. consumption delta is None)
    if consumption.gas is not None:
        gas_sup_usage = consumption.gas * rates['gas_sup_usage']
        gas_sup_fixed = rates['gas_sup_fixed'] / days
        # ... fluvius + government follow same pattern
        result['gas'] = build_gas_cost_block(...)

    result['grandTotal'] = sum of present utility totals
    return result
```

---

## File / Folder Structure

```
energyApp/
├── SPEC.md
├── infrastructure/
│   ├── bin/app.ts                 # CDK entry point
│   ├── lib/energy-stack.ts        # CDK stack (rates, costs, Lambda, AppSync, S3, CloudFront)
│   ├── cdk.json
│   ├── package.json
│   ├── tsconfig.json
│   └── appsync/
│       ├── schema.graphql
│       └── resolvers/             # VTL or JS resolver mappings
├── lambdas/
│   └── cost_calculator/
│       ├── handler.py             # Lambda entry point — handles stream events + manual backfill invocation
│       ├── calculator.py          # Pure cost calculation functions
│       ├── aggregator.py          # Month/year aggregation logic
│       ├── dynamo.py              # DynamoDB read/write helpers
│       └── requirements.txt
└── frontend/
    ├── package.json
    ├── src/
    │   ├── main.tsx
    │   ├── App.tsx                    # wraps Amplify auth, shows login or dashboard
    │   ├── amplify-config.ts          # Cognito + AppSync config
    │   ├── graphql/
    │   │   └── queries.ts             # GraphQL query strings
    │   ├── hooks/
    │   │   └── useEnergyData.ts       # data fetching hooks (AppSync + auth)
    │   ├── components/
    │   │   ├── LoginPage.tsx          # Cognito sign-in UI
    │   │   ├── Dashboard.tsx          # authenticated wrapper, renders 4 tables
    │   │   ├── OverviewTable.tsx      # Table 1 — Overzicht
    │   │   ├── SolarTable.tsx         # Table 2 — Zonnepanelen
    │   │   ├── ElecTable.tsx          # Table 3 — Elektriciteit kostenoverzicht
    │   │   └── GasTable.tsx           # Table 4 — Gas kostenoverzicht
    │   └── types/
    │       └── energy.ts              # TypeScript types matching GraphQL schema
```

---

## Definition of Done
- [ ] Cognito User Pool configured with `custom:projectId` attribute
- [ ] AppSync auth mode set to `AMAZON_COGNITO_USER_POOLS`
- [ ] All resolvers scope queries to `projectId` from JWT — never from client input
- [ ] Frontend shows login screen when unauthenticated
- [ ] Frontend redirects to dashboard after successful sign-in
- [ ] Sign-out clears session and returns to login screen

- [ ] `calculator.py` correctly computes all subcosts for a given day
- [ ] Annual costs correctly prorated to day (÷ days_in_year) and month (÷ 12)
- [ ] Bijdrage groene stroom applied on total offtake (day + night)
- [ ] Injection split into day and night, applied as negative supplier subcosts
- [ ] Capaciteitstarief computed at MONTH level using max peakKw of that month
- [ ] MONTH record = sum of all DAY records in month + capaciteitstarief
- [ ] YEAR record = sum of all MONTH records
- [ ] Rate lookup correctly selects rate valid on a given date
- [ ] VAT applied on correct subtotal per utility
- [ ] Solar: self-consumed = production - injection per tariff (day/night)
- [ ] Solar: avoided cost uses the matching offtake rate (day/night)
- [ ] Solar: total gain = injection credit + avoided cost
- [ ] AppSync returns yearly summaries (10 years)
- [ ] AppSync returns monthly summaries for current year
- [ ] AppSync returns daily costs for a given month (lazy-loaded on expand)
- [ ] Frontend: 10-year overview table at top
- [ ] Frontend: current year monthly table, each month collapsible
- [ ] Frontend: each day within a month collapsible, full subcost breakdown shown
- [ ] Frontend: Zonnepanelen section with production / injection / zelfverbruik / opbrengst
- [ ] Frontend: Elektriciteit kostenoverzicht table (Table 3) — electricity costs only, no gas column
- [ ] Frontend: Gas kostenoverzicht table (Table 4) — gas costs only, separate table
- [ ] Backfill Lambda can recompute all historical records

## Out of Scope (v1)
- Water (De Watergroep)
- Charts / graphs
- User authentication
- Multiple projects/addresses in UI
- Budget forecasting
- Notifications / alerts
- Real-time meter reading integration
