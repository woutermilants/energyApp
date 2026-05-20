#!/usr/bin/env node
import "source-map-support/register";
import * as cdk from "aws-cdk-lib";
import { EnergyStack } from "../lib/energy-stack";

const app = new cdk.App();

// Pass --context stage=dev to deploy a dev stack (default: prod)
const stage = app.node.tryGetContext("stage") ?? "prod";

new EnergyStack(app, `EnergyDashboard-${stage}`, {
  stage,
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region:  process.env.CDK_DEFAULT_REGION ?? "eu-central-1",
  },
  description: `Energy Dashboard infrastructure — ${stage}`,
});
