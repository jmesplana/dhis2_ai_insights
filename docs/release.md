# AI Insights 2.4.1 release checklist

## App Hub description

Explore DHIS2 charts, tables and maps. Local Ollama is the default AI option. OpenAI, Azure AI Foundry, Anthropic or hosted Ollama can receive your question, up to three prior messages, selected values, summaries, measure and organization unit names or IDs, periods and DHIS2 username via Routes. Optional OpenStreetMap tiles reveal the visible area.

Charts and tables work without AI. A DHIS2 administrator configures one model for the organization. Local Ollama requires the selected model on each computer and receives the chat content locally. Hosted model listing and connection tests also forward the requesting DHIS2 username. OpenStreetMap receives the visible tile requests, IP address and site origin when enabled. Use only services approved for your data.

## Build and review

1. Use Node 22.12 or newer and Yarn Classic 1.22.21. From a clean source directory run `yarn install --frozen-lockfile`, `yarn test:unit` and `yarn build`. The App Platform validates yarn.lock. Use `yarn start` for development.
2. Inspect the ZIP in build/bundle. Check version 2.4.1, minimum 2.40 and maximum 2.43 in d2.config.json, and namespace aiInsights in manifest.webapp. Verify the actual App Hub version form also sets minimum 2.40 and maximum 2.43.
3. Follow the [administrator instructions](../README.md#set-up-ai) with synthetic data. On each supported major, test clean installation and upgrade from 1.2.4, header navigation, restricted users, key deletion, DataStore sharing, allowed and denied chat and discovery, timeout handling and local Ollama. Check the browser never contacts OpenAI directly. Record actual results and server patch versions before claiming compatibility.
4. Obtain human approval for AI-assisted documentation and check dependency licenses and advisories. Publish the matching source revision, including new components, services and tests. Confirm its build from a clean checkout. Use the description above and [submission artwork](app-hub/). The chat, chart and compare images use the DHIS2 Sierra Leone demo data. The change and monthly grid images use simulated values. Verify the published listing separately.
5. Retire the browser-key release. If 2.39 support is retained, ask the App Hub maintainer to cap 1.2.4 at 2.39 and plan key revocation. This does not remove the browser risk in 1.2.4.

See the [App Hub guidelines](https://developers.dhis2.org/docs/guides/apphub-guidelines/) and the [2.42 Route API](https://docs.dhis2.org/en/develop/using-the-api/dhis-core-version-242/route.html).

## Verification record

28 and 29 December 2026, 2.4.1. All 50 Node tests passed with mocks.

Chrome tests of the production ZIP on local Docker servers with the DHIS2 Sierra Leone demo data. Each run upgraded an installed 1.2.4 app to 2.4.1 and then followed the full flow below. Hosted AI was a mock OpenAI service called through real DHIS2 Routes.

| Server | Full flow | Hosted answers |
| --- | --- | --- |
| 2.40.12 | Passed | Appear all at once |
| 2.41.11 | Passed | Appear all at once |
| 2.42.7.1 | Passed | Stream |
| 2.43.3 | Passed. Real Anthropic and local Ollama chat also passed | Stream |

The 2.41 server stopped during its first analytics build, before the app opened. The complete run was repeated and passed.

After these runs the page was widened, maps were changed to open on child units when a location has no boundary, the date comparison tools were added to maps in chat, and map labels were kept on one line. Those changes were checked on 2.43.3 only, at widths from 600 to 2560 pixels.

Full flow: upgrade from 1.2.4, delete a synthetic 1.2.4 key and keep unrelated storage, load models only on request, test and save the configuration, read-only sharing on the new key, 403 on settings changes by ordinary users, hierarchy limited to the user's district, consent before chat, chat through the Route, a 403 without fallback for a user without the Route authority, and a tracker dashboard.

Route behavior found on 2.40.12 and 2.42.7.1: an update that omits the `auth` secret erases it. The default timeout is 5 seconds. A 30 second answer failed with the default and succeeded at 60 seconds (tested on 2.40.12). The administrator instructions cover both.

Not yet tested: a real OpenAI key, a real Azure resource, hosted Ollama Routes, and servers using other calendars. The app declares DHIS2 2.40 to 2.43. Raise `maxDHIS2Version` in d2.config.js after testing a newer release.

Known advisory: i18next below 26.3.4 (moderate) comes from @dhis2/d2-i18n, which pins version 10. It needs an update from DHIS2.
