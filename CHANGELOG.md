# Changelog

All notable changes to this project will be documented in this file.

## [2.4.1] - Release candidate

- Support DHIS2 2.40 to 2.43. Use administrator-managed DHIS2 Routes for hosted AI and remove the legacy browser key.
- Default new configurations to local Ollama and list OpenAI second. Ask before hosted discovery and disclose forwarded identity.
- Fix event and tracker measures, which returned no data because the program ID was missing from analytics requests. List numeric measures only.
- Let DHIS2 resolve reporting periods in the server's calendar. **Last 12 Months** now means the last 12 complete months, as elsewhere in DHIS2.
- Start the hierarchy at the user's assigned units and page through large metadata lists.
- Replace the app icon, update dependencies with known advisories and remove the Ollama proxy, which accepted requests from any website.
- Reserve the aiInsights namespace and check configuration sharing. Add streaming for local and hosted chat, multi-series charts and period comparison maps.

## [1.0.9] - 2025-05-12

### Added
- Support for local LLMs via Ollama integration
- Ollama proxy for network-restricted environments
- Enhanced timeout settings (120s) for handling longer AI responses
- Streaming response handling for Ollama
- Improved period handling for DHIS2 analytics queries

### Fixed
- Resolved data fetching issues with relative periods
- Fixed missing response data in Ollama chat interface
- Enhanced error handling for API responses
- Better logging for debugging

### Changed
- Updated README with more accurate feature descriptions
- Improved organization of release files
- Enhanced project structure for better maintainability

## [1.0.8] - 2025-03-25

### Added
- Initial release
- DHIS2 data integration
- OpenAI API support
- Data visualization with Chart.js
- Data selection workflow
- HTML report export functionality