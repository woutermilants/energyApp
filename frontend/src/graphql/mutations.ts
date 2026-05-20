const RATE_FIELDS = /* GraphQL */ `
  rateId
  utility
  category
  subcost
  description
  value
  unit
  validFrom
  validTo
`;

export const UPSERT_RATE = /* GraphQL */ `
  mutation UpsertRate($input: RateInput!) {
    upsertRate(input: $input) {
      ${RATE_FIELDS}
    }
  }
`;

export const DELETE_RATE = /* GraphQL */ `
  mutation DeleteRate($rateId: ID!) {
    deleteRate(rateId: $rateId)
  }
`;
