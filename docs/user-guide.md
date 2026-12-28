# AI Insights user guide

Detailed reference for people using the app. For installation and setup see the [README](../README.md).

## Start a conversation

1. Choose your unit, data type, source and reporting period. Search for a measure and tick it. The hierarchy starts at the units assigned to you for data analysis. Event and tracker programs list numeric data elements and attributes only. Use program indicators for other questions.
2. Choose **Open chat**. **Show chart**, **Show table** and **Show map** work without an AI provider.
3. For written answers, confirm sharing if prompted. Pick a suggestion to edit or write your own question. Press Enter to send or Shift+Enter for a new line.
4. Answers include a view of the selected DHIS2 source data. The attachment shows source observations, not calculations inferred from the response. Switch between **Chart**, **Table** and **Map**. Select **Expand** for a larger view. All available measures for the current location are visible initially. Click a legend entry to hide or restore a series, or use **Show all**. Enable **Value labels** for numbers where space allows. Hover for individual values. Use the location selector to switch facilities. Compare only measures with compatible units. Use the line and column buttons to switch chart styles for a time series. Single periods use bars.
5. **Copy image** requires browser clipboard permission. **Download PNG** saves the current comparison or the displayed page of up to ten individual observations. You can also copy the answer or download its HTML report.
6. Use **Clear chat** to reset the conversation and refresh data on the next question. Changing the selection or replacing a configured model also clears the conversation.

## Maps in chat and the dashboard

Choose **Show map** in chat, select **Map** below an answer, or open **Map View** in the dashboard. For a single location, **Map child units** requests the direct children's analytics and geometry from DHIS2. The map opens on the child units when the selected location has no boundary. The map supports points, polygons and multipolygons. Rankings, changes and classification use only mapped locations. Gray means a usable value or comparison is unavailable. A reported zero remains a value.

**Timeline**, **Compare**, **Change** and **Monthly grid** need a selection with more than one period, such as **Last 12 Months**. They are switched off for a single period such as **Last Year**.

- **Timeline** starts at the latest period with numeric data. Drag the slider, step between periods, or play the sequence. The map keeps one scale across the full period range for this measure, including both sides of **Compare** and every tile in **Monthly grid**. Gray timeline marks identify periods with no mapped values.
- **Compare** synchronizes zoom and pan for two dates. **Change** shows the end minus the baseline or the relative change divided by the baseline as a percentage. Percentage change requires a positive baseline and nonnegative endpoint. Choose the direction of the palette to match the measure. The default percentage breaks are −20, −5, 5 and 20. Bins include their lower bound. **Map settings** also supports equal intervals, quantiles and four custom cutoffs for value maps.
- **Monthly grid** opens all requested months together. Choose a month heading to inspect it in Timeline. The small maps omit text overlays and external tiles.
- **Admin names** labels appear where space permits. Zoom for detail, switch to values, or turn labels off. Hover over a location or use **Inspect location** for its trend, rank by value and observed periods. Ranks are descending with ties. Missing periods break the trend line. Use **Fit map** to restore the view.
- **Ask AI** prepares an editable draft with local calculations. Review it before sending. Similarity uses positive Pearson correlations with at least four paired observations. Low values use the lowest quartile including ties in every eligible period, requiring at least four locations per period and two periods. Review reporting completeness before interpreting these descriptive comparisons.
- **Download map** exports a PNG with the DHIS2 layers, heading, dates and color key. Optional **OSM Light** uses standard OpenStreetMap tiles with a light grayscale filter. It is off by default. Enabling it sends the visible tile coordinates, origin and ordinary browser request metadata to OpenStreetMap. No indicator values or credentials are sent to the tile service. Tiles are omitted from exports. Review the [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/) before deploying.

## Reading the calculations

Expand **Calculated changes and data gaps** under the source data. The app calculates each measure and location separately before sending the question to the model. Net and latest changes use observed endpoints, which can be separated by missing months. Relative changes use a positive baseline and a nonnegative endpoint. A blank, non-numeric or duplicate observation is excluded from calculations. A reported zero remains a value.

DHIS2 resolves every reporting period using the server's date and calendar. The last 12 months are complete months and exclude the current one. Choose **This Month** to see the month in progress. Missing months indicate absent observations, not confirmed failures to report. With at least eight numeric periods, the app flags values outside the quartiles by more than 1.5 times the interquartile range for review. A flag alone does not establish an error. For large selections the prompt includes only complete series that fit its size budget, with a notice to the model. The local calculation details cover the full selection.

## Streaming and navigation

Chat displays text as it arrives, from local Ollama and from hosted services through DHIS2 Routes. DHIS2 2.40 and 2.41 hold back a Route's reply until it is complete, so hosted answers appear all at once there. Scroll up to pause following the answer and select **Latest** to catch up. **Stop generating** cancels the request and restores your question for editing. A partial answer stays visible, is excluded from follow-up prompts and has no chart or report. Completed replies support Markdown tables, source data, copying and report downloads. A hosted service may still charge for a stopped answer. Models that do not allow streaming return one complete response, as do connection tests.

## Using the Dashboard

1. Switch to the "Dashboard" tab to view visualizations
2. Choose from different chart types (bar, line, pie, horizontal bar)
3. Toggle between chart and table views
4. Sort table data by clicking column headers
5. View multi-organization unit breakdowns when child units are included
6. Visualizations automatically update based on your selected data
7. Time-series data is automatically sorted chronologically for trend analysis
