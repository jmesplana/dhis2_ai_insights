<img src="docs/app-hub/icon.png" alt="" width="72">

# AI Insights for DHIS2

AI Insights helps programme managers, data analysts and M&E staff explore DHIS2 data with charts, tables and maps, and ask questions about it in plain language. Every answer comes with the DHIS2 values behind it, so you can check it.

![An AI answer in AI Insights](docs/images/hosted-chat.png)

- [Features](#features)
- [Install](#install)
- [Set up AI](#set-up-ai): [local models](#option-a-local-models-with-ollama), [hosted models](#option-b-hosted-models) or [Azure AI Foundry](#option-c-azure-ai-foundry)
- [Give users access](#give-users-access)
- [Use the app](#use-the-app)
- [Data sharing](#data-sharing)
- [Troubleshooting](#troubleshooting)

## Features

| Feature | What it does | Needs AI |
| --- | --- | --- |
| **Data selection** | Pick an organization unit, period and measures from data sets, indicators, program indicators, event programs or tracker programs. Shortcuts for your own unit, its children and grandchildren | No |
| **Dashboard** | Bar, line, pie and horizontal bar charts, value labels, and a sortable table | No |
| **Compare child units** | See each child unit side by side in charts, tables and maps | No |
| **Maps** | Color your organization units by value, with names or values as labels | No |
| **Map timeline** | Step or play through the periods on one consistent scale | No |
| **Map comparison** | Two dates side by side, a change map, or every month in a grid. Works in the dashboard and in chat when the selection has several periods, such as **Last 12 Months** | No |
| **Location details** | Trend, change, rank and reporting completeness for a selected area | No |
| **Data checks** | Calculated changes, missing periods and unusual values, worked out by the app and not by the AI model | No |
| **AI chat** | Ask about trends, gaps and comparisons. Answers appear as they are written and can be stopped. On DHIS2 2.40 and 2.41, answers from hosted models appear all at once | Yes |
| **Ask AI from a map** | Prepares a question about a trend, declines, gaps, low values or similar areas for you to review and send | Yes |
| **Source data** | Chart, table and map of the DHIS2 values under each answer | With chat, or on its own using **Show chart**, **Show table** and **Show map** |
| **Export** | Copy or download charts and maps as PNG, copy an answer, or download it as an HTML report | Reports only |
| **Choice of AI service** | Local Ollama, OpenAI, Anthropic, Azure AI Foundry or your own Ollama server, set once for the whole organization | |

![Dashboard with three measures](docs/images/dashboard.png)

![Comparing two months on a map](docs/app-hub/compare.png)

The [user guide](docs/user-guide.md) covers each feature in detail.

## Install

You need:

- DHIS2 2.40 to 2.43
- an account that can install apps
- up-to-date analytics tables
- boundaries or coordinates on your organization units, for maps only

No special metadata is needed.

1. Download [AI-Insights-2.4.1.zip](https://github.com/jmesplana/dhis2_ai_insights/releases/download/v2.4.1/AI-Insights-2.4.1.zip). All versions are on the [releases page](https://github.com/jmesplana/dhis2_ai_insights/releases).
2. In DHIS2 open **App Management**, upload the ZIP, then open **AI Insights** from the apps menu.
3. Give people access to the app, as described in [Give users access](#give-users-access).

Charts, tables and maps work straight away. AI chat stays off until an administrator sets it up.

**Upgrading from 1.2.4:** revoke any OpenAI key used in that version, because it was kept in browser storage. The new version deletes the old key from each browser when the app opens. It does not support DHIS2 2.39.

## Set up AI

One administrator chooses the AI service and model for everyone. The **AI Configuration** button appears only for accounts with the `ALL` authority or the app's own `AI_INSIGHTS_CONFIGURE` authority. A role called "Superuser" does not always include `ALL`.

| | Local models (Ollama) | Hosted models |
| --- | --- | --- |
| Where data is processed | On each user's own computer | By the service you choose |
| API key | None | One, stored encrypted in DHIS2 |
| Setup | Ollama and the model on every computer | DHIS2 Routes, once |
| Cost | Free | Charged by the provider |
| Good for | Trials and sensitive data | Many users and stronger models |

### Option A: local models with Ollama

**On each computer that will use AI chat:**

1. Install [Ollama](https://ollama.com/download).
2. Download a model, for example:
   ```bash
   ollama pull gemma3:4b
   ```
3. Allow your DHIS2 address to use Ollama. Skip this if DHIS2 runs on `localhost`. On a Mac, run this with your own address, then quit and reopen Ollama:
   ```bash
   launchctl setenv OLLAMA_ORIGINS "https://dhis2.example.org"
   ```
   For Windows and Linux see the [Ollama FAQ](https://docs.ollama.com/faq). List only your own address and avoid `*`.
4. To make sure Ollama never uses its cloud models, set `OLLAMA_NO_CLOUD=1` in the same way.

**In DHIS2, once:**

1. Open **AI Insights → AI Configuration**. **Ollama (local)** is already selected.

   ![AI Configuration with a local model](docs/images/local-config.png)

2. Choose the model you downloaded. Select **Refresh list** if it is missing. Your browser may ask to allow local network access.
3. Select **Test connection** and wait for "The model responded successfully".

   ![A successful connection test](docs/images/local-test.png)

4. Select **Save for organization**. Other users get the setting when they reload, and each needs the same model on their computer.

   ![Chat with a local model](docs/images/local-chat.png)

### Option B: hosted models

These steps are for OpenAI and Anthropic. For Azure see [Option C](#option-c-azure-ai-foundry).

The API key is stored on the DHIS2 server in a [Route](https://docs.dhis2.org/en/develop/using-the-api/dhis-core-version-242/route.html). Browsers never receive it.

**1. Get an API key** from [OpenAI](https://platform.openai.com/api-keys) or [Anthropic](https://console.anthropic.com/settings/keys). API use is billed separately from a ChatGPT or Claude subscription.

**2. Create the Routes.** Download this repository, open a terminal in its folder and run one of these with your DHIS2 address. You need Python 3 and a DHIS2 account with `ALL`.

```bash
python3 scripts/setup-ai-route.py openai https://dhis2.example.org
python3 scripts/setup-ai-route.py anthropic https://dhis2.example.org
```

The script asks for your DHIS2 login and the API key. The key stays hidden as you paste it. "Key accepted" means it worked. If DHIS2 rejects the address, add the provider's address to `route.remote_servers_allowed` in `dhis.conf`.

To change a key, run the script again. **Do not edit these Routes elsewhere.** DHIS2 erases the stored key whenever a Route is saved without it, and gives no warning.

For a shared Ollama server or manual setup, see the [administrator reference](docs/admin-reference.md).

**3. Choose the service.** Open **AI Insights → AI Configuration** and select the provider.

![AI Configuration with a hosted provider](docs/images/hosted-config.png)

**4. Choose a model.** Select **Load list**, then pick a chat model. The list can include models that do not support chat.

**5.** Select **Test connection**, then **Save for organization**. The test sends a short sample message without your data and may cost a small amount.

![A successful test of a hosted model](docs/images/hosted-test.png)

**6. Confirm sharing.** Before the first question in each session, users confirm in the red message that they may share the selected data.

![The sharing confirmation](docs/images/hosted-consent.png)

### Option C: Azure AI Foundry

Use this if your organization runs its AI models in Microsoft Azure. The key is stored in a DHIS2 Route, as in Option B.

**1. Deploy a model.** In the [Foundry portal](https://ai.azure.com), open or create a project and deploy a chat model. Note three things:

| What | Example | Where to find it |
| --- | --- | --- |
| Resource name | `my-resource` | The first part of the endpoint, `https://my-resource.services.ai.azure.com` or `https://my-resource.openai.azure.com` |
| Deployment name | `my-gpt-deployment` | The name you gave the model when you deployed it. It can differ from the model's own name |
| API key | | With the endpoint, on the project or deployment page |

Check the deployment type and region too. They decide where Azure processes your data.

**2. Create the Route.** Download this repository, open a terminal in its folder and run the line that matches your model, with your DHIS2 address:

```bash
# GPT and other models that use the OpenAI chat format
python3 scripts/setup-ai-route.py azure https://dhis2.example.org

# Claude models
python3 scripts/setup-ai-route.py azure-claude https://dhis2.example.org
```

The script asks for the resource name, deployment name, DHIS2 login and key. It then sends one short test message, which may cost a small amount. "Key accepted" means it worked.

**3. Enter the deployment.** Open **AI Insights → AI Configuration** and select **Azure AI Foundry**, or **Azure AI Foundry · Claude** for Claude models. Select **Enter name manually** and type the deployment name.

![AI Configuration for Azure AI Foundry](docs/images/azure-config.png)

**Load list** does not work with an API key alone, because Azure needs separate permission to list deployments. To set that up, see the [administrator reference](docs/admin-reference.md#hosted-provider-reference).

**4.** Select **Test connection**, then **Save for organization**. Users confirm sharing before their first question, as in Option B.

| Azure error | What to check |
| --- | --- |
| 401 | The key belongs to this resource and was copied in full |
| 403 | The resource's network rules allow your DHIS2 server |
| 404 | The resource and deployment names are correct, and you chose the right type, GPT or Claude |
| 429 | The deployment's usage limit has been reached. Raise its quota or wait |

## Give users access

| To do this | A user needs |
| --- | --- |
| Open the app and use charts, tables and maps | Access to the AI Insights app, permission to view the data, and an assigned organization unit |
| Use AI chat with a local model | Ollama and the chosen model on their computer |
| Use AI chat with a hosted model | The `AI_CHAT_RUN` authority in one of their roles |
| Change the AI configuration | `ALL`, or `AI_INSIGHTS_CONFIGURE` for the first setup. For later changes by others see [how settings are stored](docs/admin-reference.md#how-settings-are-stored) |

Add authorities under **Users → User roles**. DHIS2 only lets you grant authorities you hold yourself, so use an account with `ALL`. The organization unit tree starts at each user's assigned units.

**Save the AI configuration soon after installing.** Until then DHIS2 lets any user of the app create the empty settings entry. See the [administrator reference](docs/admin-reference.md#how-settings-are-stored).

## Use the app

1. In **Select data**, choose the organization unit, data type, source and period, then tick one or more measures.

   ![Selecting data](docs/images/select.png)

2. Select **View dashboard** for charts, a table and maps, or **Open chat** to ask questions.
3. In chat, pick a suggestion or type a question, then press Enter. Check the answer against the source data below it.
4. Use the buttons under an answer to copy it, download a report, or save the chart.

**Last 12 Months** means the last 12 complete months. Choose **This Month** for the month in progress. Event and tracker programs list numeric measures only.

## Data sharing

- **Charts, tables and maps** use DHIS2 only.
- **Local Ollama** receives your question and the selected data on your own computer.
- **OpenAI, Anthropic, Azure AI Foundry or hosted Ollama** receive your question, up to three previous messages, selected values and summaries, measure and organization unit names or IDs, and periods. DHIS2 also sends the username of the person asking, including when an administrator lists models or tests the connection.
- **OpenStreetMap** is off by default. Turning on **OSM Light** in a map shares the visible area, your IP address and the site address, but no DHIS2 values.

Share only what your organization permits. Free text and small groups can identify people.

## Troubleshooting

| Problem | What to try |
| --- | --- |
| No **AI Configuration** button | Your account lacks `ALL` and `AI_INSIGHTS_CONFIGURE`. Sign in again after a role change |
| **AI unavailable** | Settings may be editable by everyone. See [how settings are stored](docs/admin-reference.md#how-settings-are-stored) |
| "Cannot reach localhost:11434" | Start Ollama, allow your DHIS2 address and allow local network access in the browser |
| The model is unavailable on this computer | Run `ollama pull` with the configured model name |
| A hosted request fails for one user | Give their role `AI_CHAT_RUN` |
| A hosted request fails for everyone | Run the setup script again. The key may have been erased, expired or run out of credit |
| Answers stop after a few seconds | Set `responseTimeoutSeconds` on the Route to 60. The script does this for you |
| "No values were reported" or a missing table | Try another period, or ask an administrator to update the analytics tables |

## Support

Report problems and ask questions through [GitHub issues](https://github.com/jmesplana/dhis2_ai_insights/issues). Leave out patient data, credentials and server addresses.

## Credits

Developed by John Mark Esplana. AI coding tools wrote a substantial part of version 2.4, including the provider migration, chat, streaming, map interfaces, bug fixes, setup script, automated tests, app icon and documentation. See the [release guide](docs/release.md) for build and verification steps.
