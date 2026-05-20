/**
 * AWS Amplify configuration.
 *
 * Replace the placeholder values with the outputs from your CDK deployment:
 *   aws cloudformation describe-stacks --stack-name EnergyDashboard-prod \
 *     --query "Stacks[0].Outputs"
 */
const amplifyConfig = {
  Auth: {
    Cognito: {
      userPoolId:       import.meta.env.VITE_USER_POOL_ID       ?? "eu-west-1_XXXXXXXXX",
      userPoolClientId: import.meta.env.VITE_USER_POOL_CLIENT_ID ?? "xxxxxxxxxxxxxxxxxxxxxxxxxx",
      loginWith: {
        email: true,
      },
    },
  },
  API: {
    GraphQL: {
      endpoint: import.meta.env.VITE_APPSYNC_URL ?? "https://xxxxxxxxxx.appsync-api.eu-west-1.amazonaws.com/graphql",
      region:   import.meta.env.VITE_AWS_REGION  ?? "eu-west-1",
      defaultAuthMode: "userPool" as const,
    },
  },
};

export default amplifyConfig;
