# AI Insights 2.4.1 release notes

Release candidate. Requires DHIS2 2.40 to 2.43.

## Before you upgrade from 1.2.4

- Revoke any OpenAI key entered in 1.2.4. That version kept the key in browser storage. This release never asks users for a key and deletes the old one from each browser profile when the app opens.
- Hosted AI services now need DHIS2 Routes set up by an administrator. Follow the [administrator setup](README.md#set-up-ai).
- The Ollama proxy is no longer included or supported. Stop any copy still running. For a shared Ollama server, use the hosted Ollama Route.

## What changed

- One AI configuration for the whole organization, with local Ollama as the default.
- Answers stream as they arrive with local Ollama, and with hosted services on DHIS2 2.42 and newer. On 2.40 and 2.41 hosted answers appear all at once.
- Compare several measures in one chart and explore maps by period, change or month.
- Event and tracker programs return data. They list numeric measures only.
- **Last 12 Months** now covers the last 12 complete months, using the calendar of the DHIS2 server.
- The organization unit hierarchy starts at the units assigned to each user.

See the [changelog](CHANGELOG.md) for earlier versions and [GitHub issues](https://github.com/jmesplana/dhis2_ai_insights/issues) for support.
