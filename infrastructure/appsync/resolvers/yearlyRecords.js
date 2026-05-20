/**
 * AppSync JS resolver — yearlyRecords
 *
 * Queries the costs table for the last 10 YEAR records for the authenticated
 * user's projectId. projectId is read from the Cognito JWT claim
 * `custom:projectId` — never from client input.
 */

import { util } from "@aws-appsync/utils";

export function request(ctx) {
  const projectId = ctx.identity.claims["custom:projectId"];
  if (!projectId) {
    util.error("Unauthorized: missing projectId claim", "Unauthorized");
  }

  return {
    operation: "Query",
    query: {
      expression: "PK = :pk AND begins_with(SK, :prefix)",
      expressionValues: util.dynamodb.toMapValues({
        ":pk":     projectId,
        ":prefix": "YEAR#",
      }),
    },
    scanIndexForward: false,
    limit: 10,
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.result.items.map(transformItem);
}

function transformItem(item) {
  return {
    period:             item.date,
    granularity:        "YEAR",
    elecOfftakeDay:     item.elecOfftakeDay     ?? null,
    elecOfftakeNight:   item.elecOfftakeNight   ?? null,
    elecInjectionDay:   item.elecInjectionDay   ?? null,
    elecInjectionNight: item.elecInjectionNight ?? null,
    gasConsumption:     item.gasConsumption      ?? null,
    peakKw:             item.peakKw              ?? null,
    solar:              item.solarProductionTotal != null ? transformSolar(item) : null,
    car:                (item.carConsumptionDay != null || item.carConsumptionNight != null) ? transformCar(item) : null,
    electricity:        transformUtility(item.costs?.electricity),
    gas:                transformUtility(item.costs?.gas),
    grandTotal:         item.grandTotal ?? 0,
  };
}

function transformSolar(item) {
  return {
    productionTotal:    item.solarProductionTotal,
    injectionDay:       item.solarInjectionDay       ?? null,
    injectionNight:     item.solarInjectionNight     ?? null,
    injectionTotal:     item.solarInjectionTotal     ?? null,
    selfConsumed:       item.solarSelfConsumed        ?? 0,
    injectionGainDay:   item.solarInjectionGainDay   ?? null,
    injectionGainNight: item.solarInjectionGainNight ?? null,
    avoidedCost:        item.solarAvoidedCost         ?? 0,
    totalGain:          item.solarTotalGain           ?? 0,
  };
}

function transformCar(item) {
  return {
    consumptionDay:   item.carConsumptionDay   ?? null,
    consumptionNight: item.carConsumptionNight ?? null,
    costDay:          item.carCostDay          ?? null,
    costNight:        item.carCostNight        ?? null,
    costTotal:        item.carCostTotal        ?? 0,
  };
}

function transformUtility(utility) {
  if (!utility) return null;
  return {
    supplier:   transformCategory(utility.supplier),
    fluvius:    transformCategory(utility.fluvius),
    government: transformCategory(utility.government),
    gains:      utility.gains ? transformCategory(utility.gains) : null,
    total:      utility.total ?? 0,
  };
}

function transformCategory(category) {
  if (!category) return { subcosts: [], total: 0 };
  const subcostsMap = category.subcosts ?? {};
  const subcosts = Object.entries(subcostsMap).map(([key, val]) => ({
    key,
    description: val.description ?? key,
    cost:        val.cost        ?? 0,
    consumption: val.consumption ?? null,
    rate:        val.rate        ?? null,
    unit:        val.unit        ?? null,
    peakKw:      val.peakKw      ?? null,
    baseAmount:  val.baseAmount  ?? null,
  }));
  return { subcosts, total: category.total ?? 0 };
}
