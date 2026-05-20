/**
 * AppSync JS resolver — deleteRate (Mutation)
 *
 * Deletes a rate entry by rateId. A condition expression ensures a user
 * can only delete their own rates (projectId must match the JWT claim).
 * Returns the deleted rateId on success.
 */

import { util } from "@aws-appsync/utils";

export function request(ctx) {
  const projectId = ctx.identity.claims["custom:projectId"];
  if (!projectId) {
    util.error("Unauthorized: missing projectId claim", "Unauthorized");
  }

  return {
    operation: "DeleteItem",
    key: util.dynamodb.toMapValues({ rateId: ctx.args.rateId }),
    condition: {
      expression: "projectId = :projectId",
      expressionValues: util.dynamodb.toMapValues({ ":projectId": projectId }),
    },
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.args.rateId;
}
