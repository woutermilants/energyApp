/**
 * AppSync JS resolver — upsertRate (Mutation)
 *
 * Creates or updates a rate entry in the rates table.
 * - If input.rateId is provided the existing item is updated.
 * - If input.rateId is absent a new UUID is generated.
 * projectId is always sourced from the JWT claim — never from client input.
 * A condition expression prevents one user from overwriting another user's rate.
 */

import { util } from "@aws-appsync/utils";

export function request(ctx) {
  const projectId = ctx.identity.claims["custom:projectId"];
  if (!projectId) {
    util.error("Unauthorized: missing projectId claim", "Unauthorized");
  }

  const input  = ctx.args.input;
  const rateId = input.rateId ?? util.autoId();

  // Stash the (potentially generated) rateId so the response function can use it.
  ctx.stash.rateId = rateId;

  const attributeValues = {
    projectId,
    utility:     input.utility,
    category:    input.category,
    subcost:     input.subcost,
    description: input.description,
    validFrom:   input.validFrom,
  };

  if (input.value != null) attributeValues.value   = input.value;
  if (input.unit)          attributeValues.unit     = input.unit;
  if (input.validTo)       attributeValues.validTo  = input.validTo;

  return {
    operation: "PutItem",
    key: util.dynamodb.toMapValues({ rateId }),
    attributeValues: util.dynamodb.toMapValues(attributeValues),
    // When updating, ensure the existing item belongs to the same projectId.
    condition: {
      expression: "attribute_not_exists(rateId) OR projectId = :projectId",
      expressionValues: util.dynamodb.toMapValues({ ":projectId": projectId }),
    },
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  // PutItem returns the OLD item; reconstruct the saved item from the input args.
  const input = ctx.args.input;
  return {
    rateId:      ctx.stash.rateId,
    utility:     input.utility,
    category:    input.category,
    subcost:     input.subcost,
    description: input.description,
    value:       input.value    ?? null,
    unit:        input.unit     ?? null,
    validFrom:   input.validFrom,
    validTo:     input.validTo  ?? null,
  };
}
