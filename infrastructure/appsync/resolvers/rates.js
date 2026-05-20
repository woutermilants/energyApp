/**
 * AppSync JS resolver — rates (Query)
 *
 * Returns all rate entries for the authenticated user's projectId,
 * sorted by validFrom ascending. projectId is read from the Cognito
 * JWT claim `custom:projectId` — never from client input.
 */

import { util } from "@aws-appsync/utils";

export function request(ctx) {
  const projectId = ctx.identity.claims["custom:projectId"];
  if (!projectId) {
    util.error("Unauthorized: missing projectId claim", "Unauthorized");
  }

  return {
    operation: "Query",
    index: "ProjectIdIndex",
    query: {
      expression: "projectId = :pk",
      expressionValues: util.dynamodb.toMapValues({ ":pk": projectId }),
    },
    scanIndexForward: true,
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.result.items.map((item) => ({
    rateId:      item.rateId,
    utility:     item.utility,
    category:    item.category,
    subcost:     item.subcost,
    description: item.description,
    value:       item.value       ?? null,
    unit:        item.unit        ?? null,
    validFrom:   item.validFrom,
    validTo:     item.validTo     ?? null,
  }));
}
