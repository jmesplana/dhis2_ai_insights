# AI Insights administrator reference

Details beyond the [setup steps in the README](../README.md#set-up-ai).

## How settings are stored

The app saves only provider ID, model name and token limit to `/api/dataStore/aiInsights/configuration`. It creates an empty entry on first save and sets public access to read-only before publishing settings. For a restricted installation, provision this key as `{}` in advance and grant read access only to intended users. In [DataStore sharing](https://docs.dhis2.org/en/develop/using-the-api/dhis-core-version-master/data-store.html), grant metadata write access only to designated AI administrators. The custom authority allows initial setup in the UI. For existing entries, grant delegated administrators update permission through DataStore sharing even if they have the custom authority. The app checks effective update permission and rejects public write access. If setup fails, check the key owner and sharing before retrying. The manifest reserves the aiInsights namespace. Review existing key sharing after upgrade and verify that an ordinary user can read settings but cannot change them. Previous optional `aiInsights/models` hints are not published automatically. Never store credentials in either key.

**Save the AI configuration soon after installing.** Until the first save the settings key does not exist, and DHIS2 lets any user who can open the app create it. The app refuses settings that everyone can edit and shows **AI unavailable**. If that happens, delete the `configuration` key in the aiInsights namespace with Datastore Management and save again from the app. Provider keys are never stored there, so none can be exposed this way.

## Create OpenAI Routes by hand

Use two fixed [DHIS2 2.42 Routes](https://docs.dhis2.org/en/develop/using-the-api/dhis-core-version-242/route.html) with one organization subscription. Users never enter a key. Use the documentation for your server version.

1. Allow the origin `https://api.openai.com` in `route.remote_servers_allowed` on the server. Limit Route management to administrators.
2. Through secure administrator tooling, POST the following template to `/api/routes` over HTTPS. Substitute the secret on the server. Keep secrets out of files committed to source control, shell history and request logs. The Route works as soon as it is created, and only for users who hold `AI_CHAT_RUN`.

```json
{
  "name": "AI Insights OpenAI chat",
  "code": "AI_OPENAI",
  "disabled": false,
  "url": "https://api.openai.com/v1/chat/completions",
  "responseTimeoutSeconds": 60,
  "authorities": ["AI_CHAT_RUN"],
  "auth": {
    "type": "api-headers",
    "headers": { "Authorization": "Bearer <SERVER_SUPPLIED_KEY>" }
  }
}
```

3. Repeat with a distinct name, code `AI_OPENAI_MODELS` and URL `https://api.openai.com/v1/models` for discovery. Set its `authorities` to `AI_INSIGHTS_CONFIGURE`. Keep the same authentication and timeout. Never put the key in top-level static headers, which are stored unencrypted. The [Route Manager](https://docs.dhis2.org/en/use/user-guides/dhis-core-version-242/maintaining-the-system/route-manager.html) API Token option is for DHIS2 personal access tokens. Use the Routes API for custom secret headers.
4. Add the `AI_CHAT_RUN` authority to the role of each approved chat user, and keep discovery to AI administrators. The name is your choice as long as the Route and the role match. Keep public access to both Routes off. **Any later change to a Route must include the full `auth` block with the key.** DHIS2 never returns the key, and an update without it erases the stored key without a warning. Requests then fail until you send the key again. This also applies to renaming, enabling or disabling a Route. The app calls `GET /api/routes/AI_OPENAI_MODELS/run` and `POST /api/routes/AI_OPENAI/run`. Confirm an unauthorized account is denied.
5. In **AI Configuration**, select **OpenAI → Load list**, choose a chat model, test and save. Manual entry works without discovery. Verify the browser only calls DHIS2 for OpenAI and never receives the provider key. Check provider limits and billing separately.

## Hosted provider reference

Apply the same separation of chat and discovery permissions to each hosted service. Allow only approved origins. Use encrypted authentication for secret headers. The version header is public.

| Code | Target | Server headers |
| --- | --- | --- |
| AI_OPENAI | https://api.openai.com/v1/chat/completions | Authorization with Bearer token |
| AI_AZURE | https://RESOURCE.services.ai.azure.com/openai/v1/chat/completions | api-key |
| AI_AZURE_CLAUDE | https://RESOURCE.services.ai.azure.com/anthropic/v1/messages | x-api-key and anthropic-version |
| AI_ANTHROPIC | https://api.anthropic.com/v1/messages | x-api-key and anthropic-version |
| AI_OLLAMA | Approved Ollama server ending in /api/chat | As required by the server |

Create separate fixed GET Routes for model discovery. Limit their execution to AI administrators. Use the same upstream account as chat. Grant chat execution to intended users through [Route authorities](https://docs.dhis2.org/en/develop/using-the-api/dhis-core-version-master/route.html). Set `responseTimeoutSeconds` to 60, the maximum. The default of 5 seconds is too short for most answers.

| Discovery code | Target |
| --- | --- |
| AI_OLLAMA_MODELS | Same approved Ollama server ending in [/api/tags](https://docs.ollama.com/api/tags) |
| AI_OPENAI_MODELS | [https://api.openai.com/v1/models](https://developers.openai.com/api/reference/resources/models/methods/list) |
| AI_ANTHROPIC_MODELS | [https://api.anthropic.com/v1/models](https://platform.claude.com/docs/en/api/models/list) |
| AI_AZURE_DEPLOYMENTS | [Azure deployments list](https://learn.microsoft.com/en-us/rest/api/aiservices/accountmanagement/deployments/list) for the Azure resource |
| AI_AZURE_CLAUDE_DEPLOYMENTS | Azure deployments list for the Claude resource |

Azure deployment discovery needs Azure Resource Manager read access. Use an approved server-side identity or gateway that returns the ARM value array. The inference key alone cannot list deployments. Discovery displays the returned page only. For larger catalogs, use a server-side filtered list or manual entry.

Replace RESOURCE with your Azure resource. Set anthropic-version to a supported API version such as 2023-06-01. Route permissions enforce access. The selector displays all providers even when a Route is unavailable. A failed request stops there. For model-level restrictions enforce an allowlist at the upstream gateway.
