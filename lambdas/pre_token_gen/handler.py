"""
Cognito Pre Token Generation V2 trigger.

Copies custom:projectId from the user's attributes into the access token so
that AppSync resolvers can read ctx.identity.claims["custom:projectId"].

Amplify v6 sends the access token (not the ID token) to AppSync; custom user
attributes are not included in access tokens by default.
"""


def lambda_handler(event, context):
    project_id = event["request"]["userAttributes"].get("custom:projectId", "")

    event["response"]["claimsAndScopeOverrideDetails"] = {
        "accessTokenGeneration": {
            "claimsToAddOrOverride": {
                "custom:projectId": project_id,
            },
        },
    }
    return event
