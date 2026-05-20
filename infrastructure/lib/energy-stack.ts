import * as path from "path";
import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as lambdaEventSources from "aws-cdk-lib/aws-lambda-event-sources";
import * as appsync from "aws-cdk-lib/aws-appsync";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as iam from "aws-cdk-lib/aws-iam";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";

export interface EnergyStackProps extends cdk.StackProps {
  stage: string;
}

// Existing table managed outside this project — do not modify.
const RAW_METER_DATA_TABLE_ARN  = "arn:aws:dynamodb:eu-central-1:536442584405:table/raw-meter-data";
const RAW_METER_DATA_STREAM_ARN = "arn:aws:dynamodb:eu-central-1:536442584405:table/raw-meter-data/stream/2026-03-13T11:05:40.888";

export class EnergyStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: EnergyStackProps) {
    super(scope, id, props);

    const { stage } = props;

    // ── DynamoDB: raw-meter-data (existing, external table) ─────────────────
    // This table is managed outside of this CDK app. We import it read-only
    // and attach to its existing stream.
    const meterReadingsTable = dynamodb.Table.fromTableAttributes(this, "RawMeterDataTable", {
      tableArn:       RAW_METER_DATA_TABLE_ARN,
      tableStreamArn: RAW_METER_DATA_STREAM_ARN,
    });

    // ── DynamoDB: rates ─────────────────────────────────────────────────────
    const ratesTable = new dynamodb.Table(this, "RatesTable", {
      tableName:     `energy-dashboard-rates-${stage}`,
      partitionKey:  { name: "rateId", type: dynamodb.AttributeType.STRING },
      billingMode:   dynamodb.BillingMode.PAY_PER_REQUEST,
      stream:        dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
      removalPolicy: stage === "prod"
        ? cdk.RemovalPolicy.RETAIN
        : cdk.RemovalPolicy.DESTROY,
    });

    // GSI to query all rates for a projectId sorted by validFrom
    ratesTable.addGlobalSecondaryIndex({
      indexName:      "ProjectIdIndex",
      partitionKey:   { name: "projectId", type: dynamodb.AttributeType.STRING },
      sortKey:        { name: "validFrom", type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // ── DynamoDB: costs ─────────────────────────────────────────────────────
    const costsTable = new dynamodb.Table(this, "CostsTable", {
      tableName:     `energy-dashboard-costs-${stage}`,
      partitionKey:  { name: "PK", type: dynamodb.AttributeType.STRING },
      sortKey:       { name: "SK", type: dynamodb.AttributeType.STRING },
      billingMode:   dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: stage === "prod"
        ? cdk.RemovalPolicy.RETAIN
        : cdk.RemovalPolicy.DESTROY,
    });

    // ── Lambda: cost-calculator ─────────────────────────────────────────────
    const calculatorFn = new lambda.Function(this, "CostCalculatorFn", {
      functionName: `cost-calculator-${stage}`,
      runtime:      lambda.Runtime.PYTHON_3_12,
      handler:      "handler.lambda_handler",
      // boto3 is pre-installed in the Lambda Python 3.12 runtime — no Docker bundling needed
      code:         lambda.Code.fromAsset(
        path.join(__dirname, "../../lambdas/cost_calculator")
      ),
      memorySize:  256,
      timeout:     cdk.Duration.minutes(5),
      environment: {
        METER_READINGS_TABLE: "raw-meter-data",
        RATES_TABLE:          ratesTable.tableName,
        COSTS_TABLE:          costsTable.tableName,
      },
    });

    // IAM permissions
    meterReadingsTable.grantReadData(calculatorFn);
    ratesTable.grantReadData(calculatorFn);
    costsTable.grantReadWriteData(calculatorFn);

    // Allow Lambda to query the rates GSI
    calculatorFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions:   ["dynamodb:Query", "dynamodb:Scan"],
        resources: [`${ratesTable.tableArn}/index/*`],
      })
    );

    // Allow Lambda to scan the external meter-readings table
    // (used by get_max_peak_kw_for_month via table scan with filter)
    calculatorFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions:   ["dynamodb:Scan"],
        resources: [RAW_METER_DATA_TABLE_ARN],
      })
    );

    // ── Lambda event sources (DynamoDB Streams) ─────────────────────────────
    const streamFilter = lambda.FilterCriteria.filter({
      eventName: lambda.FilterRule.or("INSERT", "MODIFY"),
    });

    // Listen to the existing raw-meter-data stream
    calculatorFn.addEventSource(
      new lambdaEventSources.DynamoEventSource(meterReadingsTable, {
        startingPosition: lambda.StartingPosition.LATEST,
        batchSize:        10,
        filters:          [streamFilter],
        retryAttempts:    2,
      })
    );

    // Listen to the rates table stream (triggers full recalculation when rates change)
    calculatorFn.addEventSource(
      new lambdaEventSources.DynamoEventSource(ratesTable, {
        startingPosition: lambda.StartingPosition.LATEST,
        batchSize:        10,
        filters:          [streamFilter],
        retryAttempts:    2,
      })
    );

    // ── Lambda: pre-token-generation (V2) ───────────────────────────────────
    // Copies custom:projectId into the access token so AppSync resolvers can
    // read ctx.identity.claims["custom:projectId"].
    // Amplify v6 sends the access token to AppSync; custom attributes are only
    // in the ID token by default, so we need this trigger to bridge the gap.
    const preTokenFn = new lambda.Function(this, "PreTokenGenerationFn", {
      functionName: `pre-token-gen-${stage}`,
      runtime:      lambda.Runtime.PYTHON_3_12,
      handler:      "handler.lambda_handler",
      code:         lambda.Code.fromAsset(
        path.join(__dirname, "../../lambdas/pre_token_gen")
      ),
      timeout: cdk.Duration.seconds(5),
    });

    // ── Cognito User Pool ───────────────────────────────────────────────────
    const userPool = new cognito.UserPool(this, "UserPool", {
      userPoolName:           `energy-dashboard-${stage}`,
      selfSignUpEnabled:      false,   // admin-only user creation
      signInAliases:          { email: true },
      autoVerify:             { email: true },
      standardAttributes: {
        email: { required: true, mutable: true },
      },
      customAttributes: {
        projectId: new cognito.StringAttribute({ mutable: true }),
      },
      passwordPolicy: {
        minLength:        8,
        requireUppercase: true,
        requireLowercase: true,
        requireDigits:    true,
        requireSymbols:   false,
      },
      removalPolicy: stage === "prod"
        ? cdk.RemovalPolicy.RETAIN
        : cdk.RemovalPolicy.DESTROY,
    });

    const userPoolClient = new cognito.UserPoolClient(this, "UserPoolClient", {
      userPool,
      userPoolClientName:      `energy-dashboard-web-${stage}`,
      generateSecret:          false,
      authFlows: {
        userSrp:       true,
        userPassword:  false,
        adminUserPassword: false,
      },
      preventUserExistenceErrors: true,
    });

    // Attach pre-token-generation as a V2 trigger via CloudFormation escape
    // hatch (CDK's addTrigger() only supports V1 which cannot modify the
    // access token).
    preTokenFn.addPermission("CognitoInvoke", {
      principal: new iam.ServicePrincipal("cognito-idp.amazonaws.com"),
      sourceArn: userPool.userPoolArn,
    });
    const cfnUserPool = userPool.node.defaultChild as cognito.CfnUserPool;
    cfnUserPool.addOverride("Properties.LambdaConfig.PreTokenGenerationConfig", {
      LambdaArn:     preTokenFn.functionArn,
      LambdaVersion: "V2_0",
    });

    // ── AppSync GraphQL API ─────────────────────────────────────────────────
    const api = new appsync.GraphqlApi(this, "AppSyncApi", {
      name:   `energy-dashboard-${stage}`,
      schema: appsync.SchemaFile.fromAsset(
        path.join(__dirname, "../appsync/schema.graphql")
      ),
      authorizationConfig: {
        defaultAuthorization: {
          authorizationType: appsync.AuthorizationType.USER_POOL,
          userPoolConfig:    { userPool },
        },
      },
      logConfig: {
        fieldLogLevel: appsync.FieldLogLevel.ERROR,
      },
      xrayEnabled: false,
    });

    // DynamoDB data source for the costs table
    const costsDs = api.addDynamoDbDataSource("CostsDS", costsTable);

    // DynamoDB data source for the rates table
    const ratesDs = api.addDynamoDbDataSource("RatesDS", ratesTable);

    // JS resolvers (UNIT resolvers — direct DynamoDB, no Lambda)
    const resolverRuntime = appsync.FunctionRuntime.JS_1_0_0;
    const resolversDir = path.join(__dirname, "../appsync/resolvers");

    new appsync.Resolver(this, "YearlyRecordsResolver", {
      api,
      typeName:   "Query",
      fieldName:  "yearlyRecords",
      dataSource: costsDs,
      code:       appsync.Code.fromAsset(
        path.join(resolversDir, "yearlyRecords.js")
      ),
      runtime: resolverRuntime,
    });

    new appsync.Resolver(this, "MonthlyRecordsResolver", {
      api,
      typeName:   "Query",
      fieldName:  "monthlyRecords",
      dataSource: costsDs,
      code:       appsync.Code.fromAsset(
        path.join(resolversDir, "monthlyRecords.js")
      ),
      runtime: resolverRuntime,
    });

    new appsync.Resolver(this, "DailyRecordsResolver", {
      api,
      typeName:   "Query",
      fieldName:  "dailyRecords",
      dataSource: costsDs,
      code:       appsync.Code.fromAsset(
        path.join(resolversDir, "dailyRecords.js")
      ),
      runtime: resolverRuntime,
    });

    new appsync.Resolver(this, "RatesResolver", {
      api,
      typeName:   "Query",
      fieldName:  "rates",
      dataSource: ratesDs,
      code:       appsync.Code.fromAsset(
        path.join(resolversDir, "rates.js")
      ),
      runtime: resolverRuntime,
    });

    new appsync.Resolver(this, "UpsertRateResolver", {
      api,
      typeName:   "Mutation",
      fieldName:  "upsertRate",
      dataSource: ratesDs,
      code:       appsync.Code.fromAsset(
        path.join(resolversDir, "upsertRate.js")
      ),
      runtime: resolverRuntime,
    });

    new appsync.Resolver(this, "DeleteRateResolver", {
      api,
      typeName:   "Mutation",
      fieldName:  "deleteRate",
      dataSource: ratesDs,
      code:       appsync.Code.fromAsset(
        path.join(resolversDir, "deleteRate.js")
      ),
      runtime: resolverRuntime,
    });

    // ── S3 + CloudFront (frontend hosting) ──────────────────────────────────
    const frontendBucket = new s3.Bucket(this, "FrontendBucket", {
      bucketName:          `energy-dashboard-${stage}-${this.account}`,
      blockPublicAccess:   s3.BlockPublicAccess.BLOCK_ALL,
      encryption:          s3.BucketEncryption.S3_MANAGED,
      enforceSSL:          true,
      removalPolicy:       stage === "prod"
        ? cdk.RemovalPolicy.RETAIN
        : cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects:   stage !== "prod",
    });

    const distribution = new cloudfront.Distribution(this, "CloudFrontDistribution", {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(frontendBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy:          cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
      defaultRootObject: "index.html",
      // SPA: serve index.html for 403/404 so React handles routing
      errorResponses: [
        { httpStatus: 403, responseHttpStatus: 200, responsePagePath: "/index.html" },
        { httpStatus: 404, responseHttpStatus: 200, responsePagePath: "/index.html" },
      ],
    });

    // ── Outputs ─────────────────────────────────────────────────────────────
    new cdk.CfnOutput(this, "UserPoolId", {
      value:       userPool.userPoolId,
      description: "Cognito User Pool ID — set as VITE_USER_POOL_ID in frontend/.env.local",
      exportName:  `energy-UserPoolId-${stage}`,
    });

    new cdk.CfnOutput(this, "UserPoolClientId", {
      value:       userPoolClient.userPoolClientId,
      description: "Cognito App Client ID — set as VITE_USER_POOL_CLIENT_ID in frontend/.env.local",
      exportName:  `energy-UserPoolClientId-${stage}`,
    });

    new cdk.CfnOutput(this, "AppSyncUrl", {
      value:       api.graphqlUrl,
      description: "AppSync GraphQL endpoint — set as VITE_APPSYNC_URL in frontend/.env.local",
      exportName:  `energy-AppSyncUrl-${stage}`,
    });

    new cdk.CfnOutput(this, "CloudFrontUrl", {
      value:       `https://${distribution.distributionDomainName}`,
      description: "CloudFront URL",
      exportName:  `energy-CloudFrontUrl-${stage}`,
    });

    new cdk.CfnOutput(this, "FrontendBucketName", {
      value:       frontendBucket.bucketName,
      description: "S3 bucket for frontend assets — used during npm run deploy",
      exportName:  `energy-FrontendBucket-${stage}`,
    });

    new cdk.CfnOutput(this, "CloudFrontDistributionId", {
      value:       distribution.distributionId,
      description: "CloudFront distribution ID — used to invalidate cache after deploy",
      exportName:  `energy-CloudFrontId-${stage}`,
    });
  }
}
