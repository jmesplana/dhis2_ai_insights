import { periodAxis } from '../utils/analysis.js'
import { chartSeries, periodLabel, toObservations } from '../utils/observations.js'
import { valueLabels } from '../utils/chartLabels.js'
import { SeriesLegend } from './SeriesLegend.jsx'
import { colors, seriesColor } from '../utils/chartData.js'

import React, { useState, useEffect } from 'react'
import { 
  Card, 
  CircularLoader, 
  NoticeBox,
  Box,
  Divider,
  SingleSelectField,
  SingleSelectOption,
  TabBar,
  Tab
} from '@dhis2/ui'
import { Chart as ChartJS, registerables } from 'chart.js'
import { Bar, Line, Pie } from 'react-chartjs-2'
import { fetchDataForElements } from '../utils/dhis2Data'
import { formatValue, formatPeriod } from '../utils/formatters'

// Register ChartJS components
ChartJS.register(...registerables)

// Chart type options
const DataMap = React.lazy(() => import('./DataMap.jsx'))
const chartTypes = [
  { id: 'bar', name: 'Bar Chart' },
  { id: 'line', name: 'Line Chart' },
  { id: 'pie', name: 'Pie Chart' },
  { id: 'horizontalBar', name: 'Horizontal Bar' },
]

export const DataDashboard = ({
  onAsk,
  engine, 
  selectedDataElements,
  selectedPeriod,
  selectedOrgUnit,
  selectedDataType = 'aggregate' 
}) => {
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)
  const [snapshot, setSnapshot] = useState(null)
  const [hidden, setHidden] = useState([])
  const [labels, setLabels] = useState(false)
  const [chartData, setChartData] = useState(null)
  const [chartType, setChartType] = useState('bar')
  const [activeTab, setActiveTab] = useState('chart')
  const [tableData, setTableData] = useState([])
  const [sortConfig, setSortConfig] = useState({ key: null, direction: 'ascending' })

  useEffect(() => {
    const loadData = async () => {
      if (!selectedDataElements || selectedDataElements.length === 0 || !selectedOrgUnit) {
        return
      }

      try {
        setIsLoading(true)
        setError(null)


        // Extract IDs if we received objects instead of string IDs
        let dataElementIds = selectedDataElements;

        // Check if we have objects with IDs and extract just the IDs for the API call
        if (typeof selectedDataElements[0] === 'object' && selectedDataElements[0] !== null) {
          if (selectedDataElements[0].id) {
            dataElementIds = selectedDataElements.map(de => de.id);
          } else if (selectedDataElements[0].value) {
            dataElementIds = selectedDataElements.map(de => de.value);
          }
        }

        // Fetch data from DHIS2
        const data = await fetchDataForElements(
          engine,
          dataElementIds, // Use the extracted IDs
          selectedPeriod,
          selectedOrgUnit,
          selectedDataType
        )


        // Process the data for charts
        processDataForVisualization(data)
      } catch (err) {
        console.error("Error loading data in DataDashboard:", err);
        setError(`Error loading data: ${err.message}`)
      } finally {
        setIsLoading(false)
      }
    }

    loadData()
  }, [engine, selectedDataElements, selectedPeriod, selectedOrgUnit, selectedDataType])

  const processDataForVisualization = (data) => {

    if (!data) {
      setError('No data received from DHIS2');
      return;
    }

    if (!data.headers) {
      setError('Data is missing headers structure');
      return;
    }

    if (!data.rows || data.rows.length === 0) {
      setError('No data rows available for the selected criteria. Try selecting different data elements or a different time period.');
      return;
    }

    // Extract periods, data elements, and values
    const headers = data.headers
    const rows = data.rows
    const metaData = data.metaData || {}


    // Find the correct indices for data extraction
    const periodIndex = headers.findIndex(h => h.name === 'pe')
    const deIndex = headers.findIndex(h => h.name === 'dx')
    const ouIndex = headers.findIndex(h => h.name === 'ou')
    const valueIndex = headers.findIndex(h => h.name === 'value')


    if (periodIndex === -1 || deIndex === -1 || ouIndex === -1 || valueIndex === -1) {
      console.error("Required data columns not found in analytics response", {
        periodIndex, deIndex, ouIndex, valueIndex,
        availableColumns: headers.map(h => h.name)
      })
      setError('Data structure from DHIS2 is not in the expected format. Missing required columns.');
      return;
    }
    
    const observations = toObservations(data)
    setSnapshot({ data, observations })
    setHidden([])
    const uniquePeriods = periodAxis(observations, data.requestedPeriods)
    const periodLabels = new Map(observations.map(row => [row.periodId, row.period]))
    const isMultiOrgUnit = new Set(observations.map(row => row.unitId)).size > 1
    const datasets = chartSeries(observations, uniquePeriods).map((series, index) => ({
      ...series,
      backgroundColor: seriesColor(index),
      borderColor: seriesColor(index),
      borderWidth: 2,
      fill: false
    }))
    setChartData({ labels: uniquePeriods.map(id => periodLabels.get(id) || periodLabel(data, id)), datasets })

    // Process data for table view with proper metadata
    // Sort table data to prioritize org unit when in multi-org unit mode
    const sortedRows = isMultiOrgUnit 
      ? [...rows].sort((a, b) => {
          // First sort by org unit, then by data element, then by period
          const ouCompare = a[ouIndex].localeCompare(b[ouIndex])
          if (ouCompare !== 0) return ouCompare
          
          const deCompare = a[deIndex].localeCompare(b[deIndex])
          if (deCompare !== 0) return deCompare
          
          return a[periodIndex].localeCompare(b[periodIndex])
        })
      : rows
    
    const tableRows = sortedRows.map(row => {
      // Get display names from metadata
      const periodId = row[periodIndex]
      const deId = row[deIndex]
      const ouId = row[ouIndex]

      // Extract names from metadata
      let periodName = periodId
      let dataElementName = deId
      let orgUnitName = ouId

      // Period name from metadata
      if (metaData.items && metaData.items[periodId]) {
        periodName = metaData.items[periodId].name
      } else {
        periodName = periodLabels.get(periodId) || periodId
      }

      // Store original period ID for sorting purposes
      const originalPeriodId = periodId;

      // Data element name from metadata
      if (metaData.items && metaData.items[deId]) {
        dataElementName = metaData.items[deId].name
      } else {
        // Try to find in selected elements
        const dataElement = Array.isArray(selectedDataElements) && selectedDataElements.length > 0 &&
                            typeof selectedDataElements[0] === 'object'
          ? selectedDataElements.find(de => de.id === deId || de.value === deId)
          : null

        if (dataElement) {
          dataElementName = dataElement.displayName || dataElement.label || deId
        }
      }

      // Org unit name from metadata
      if (metaData.items && metaData.items[ouId]) {
        orgUnitName = metaData.items[ouId].name
      } else if (selectedOrgUnit) {
        orgUnitName = selectedOrgUnit.displayName || ouId
      }

      // Get value type for formatting if available
      let valueType = null
      const dataElement = Array.isArray(selectedDataElements) &&
                          selectedDataElements.length > 0 &&
                          typeof selectedDataElements[0] === 'object'
        ? selectedDataElements.find(de => de.id === deId || de.value === deId)
        : null

      if (dataElement && dataElement.valueType) {
        valueType = dataElement.valueType
      }

      return {
        period: periodName,
        originalPeriodId: originalPeriodId,  // Store original for sorting
        dataElement: dataElementName,
        orgUnit: orgUnitName,
        value: formatValue(row[valueIndex], valueType)
      }
    })

    // If this is Last 12 Months data, default to chronological sort
    let sortedTableRows = tableRows;
    if (selectedPeriod === 'LAST_12_MONTHS') {
      // First try to sort by the original period IDs (most reliable)
      sortedTableRows = tableRows.sort((a, b) => {
        // For YYYYMM format
        if (a.originalPeriodId.length === 6 && !isNaN(parseInt(a.originalPeriodId)) &&
            b.originalPeriodId.length === 6 && !isNaN(parseInt(b.originalPeriodId))) {
          return parseInt(a.originalPeriodId) - parseInt(b.originalPeriodId);
        }
        // For date strings
        else if (a.originalPeriodId.includes('-') && b.originalPeriodId.includes('-')) {
          const dateA = new Date(a.originalPeriodId);
          const dateB = new Date(b.originalPeriodId);
          if (!isNaN(dateA) && !isNaN(dateB)) {
            return dateA - dateB;
          }
        }

        // Fallback to string comparison of display names
        return a.period.localeCompare(b.period);
      });

      // Set default sort configuration to show we've sorted by period
      setSortConfig({ key: 'period', direction: 'ascending' });
    }

    setTableData(sortedTableRows)
  }

  const handleChartTypeChange = ({ selected }) => {
    setChartType(selected)
  }

  // Sort data for table
  const getSortedData = () => {
    if (!sortConfig.key) {
      // If no explicit sort is set but we're in LAST_12_MONTHS view,
      // apply a default chronological sort by period
      if (selectedPeriod === 'LAST_12_MONTHS') {
        return [...tableData].sort((a, b) => {
          // Use the stored original period IDs for more reliable sorting
          if (a.originalPeriodId && b.originalPeriodId) {
            // For YYYYMM format
            if (a.originalPeriodId.length === 6 && !isNaN(parseInt(a.originalPeriodId)) &&
                b.originalPeriodId.length === 6 && !isNaN(parseInt(b.originalPeriodId))) {
              return parseInt(a.originalPeriodId) - parseInt(b.originalPeriodId);
            }
            // For date strings
            else if (a.originalPeriodId.includes('-') && b.originalPeriodId.includes('-')) {
              const dateA = new Date(a.originalPeriodId);
              const dateB = new Date(b.originalPeriodId);
              if (!isNaN(dateA) && !isNaN(dateB)) {
                return dateA - dateB;
              }
            }
          }

          // Fallback: Try to extract dates from display period strings
          const periodA = a.period;
          const periodB = b.period;

          // Check for YYYY-MM format
          if (periodA.includes('-') && periodB.includes('-')) {
            const dateA = new Date(periodA + "-01"); // Add day for full date
            const dateB = new Date(periodB + "-01");

            if (!isNaN(dateA) && !isNaN(dateB)) {
              return dateA - dateB;
            }
          }

          // Fall back to string comparison
          return periodA.localeCompare(periodB);
        });
      }

      return tableData;
    }

    return [...tableData].sort((a, b) => {
      // Special case for period sorting in LAST_12_MONTHS view
      if (sortConfig.key === 'period' && selectedPeriod === 'LAST_12_MONTHS') {
        // Use the stored original period IDs for more reliable sorting
        if (a.originalPeriodId && b.originalPeriodId) {
          // For YYYYMM format
          if (a.originalPeriodId.length === 6 && !isNaN(parseInt(a.originalPeriodId)) &&
              b.originalPeriodId.length === 6 && !isNaN(parseInt(b.originalPeriodId))) {
            const result = parseInt(a.originalPeriodId) - parseInt(b.originalPeriodId);
            return sortConfig.direction === 'ascending' ? result : -result;
          }
          // For date strings
          else if (a.originalPeriodId.includes('-') && b.originalPeriodId.includes('-')) {
            const dateA = new Date(a.originalPeriodId);
            const dateB = new Date(b.originalPeriodId);
            if (!isNaN(dateA) && !isNaN(dateB)) {
              return sortConfig.direction === 'ascending' ? dateA - dateB : dateB - dateA;
            }
          }
        }

        // Fallback: Try to extract dates from display period strings
        const periodA = a[sortConfig.key];
        const periodB = b[sortConfig.key];

        // Check for YYYY-MM format
        if (periodA.includes('-') && periodB.includes('-')) {
          const dateA = new Date(periodA + "-01"); // Add day for full date
          const dateB = new Date(periodB + "-01");

          if (!isNaN(dateA) && !isNaN(dateB)) {
            return sortConfig.direction === 'ascending' ? dateA - dateB : dateB - dateA;
          }
        }
      }

      // Handle numeric comparison for values
      if (sortConfig.key === 'value') {
        // Try to convert to numbers for comparison
        const valA = parseFloat(a[sortConfig.key].replace(/,/g, ''))
        const valB = parseFloat(b[sortConfig.key].replace(/,/g, ''))

        // If both are valid numbers, compare numerically
        if (!isNaN(valA) && !isNaN(valB)) {
          return sortConfig.direction === 'ascending' ? valA - valB : valB - valA
        }
      }

      // Default string comparison for non-numeric or fallback
      if (a[sortConfig.key] < b[sortConfig.key]) {
        return sortConfig.direction === 'ascending' ? -1 : 1
      }
      if (a[sortConfig.key] > b[sortConfig.key]) {
        return sortConfig.direction === 'ascending' ? 1 : -1
      }
      return 0
    })
  }
  
  // Handle table header click for sorting
  const handleSort = (key) => {
    let direction = 'ascending'
    if (sortConfig.key === key && sortConfig.direction === 'ascending') {
      direction = 'descending'
    }
    setSortConfig({ key, direction })
  }

  const renderChart = () => {
    if (!chartData) return null
    
    const display = { ...chartData, datasets: chartData.datasets.map((d, i) => ({ ...d, hidden: hidden.includes(i) })) }
    const options = {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: chartType === 'pie',
          labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 8 },
        },
        valueLabels: { enabled: labels },
        title: {
          display: true,
          text: selectedOrgUnit?.displayName || selectedOrgUnit?.name || 'Selected measures',
        },
      },
    }
    
    switch (chartType) {
      case 'bar':
        return <Bar data={display} plugins={[valueLabels]} options={options} />
      case 'line':
        return <Line data={display} plugins={[valueLabels]} options={options} />
      case 'pie':
        if (chartData.datasets.length !== 1 || chartData.datasets[0].data.some(value => value < 0)) {
          return <NoticeBox title="Choose a bar or line chart">Pie charts require one series with nonnegative values.</NoticeBox>
        }
        const pieData = {
          ...chartData,
          datasets: [{
            ...chartData.datasets[0],
            backgroundColor: chartData.labels.map((_, index) => colors[index % colors.length]),
          }]
        }
        return <Pie data={pieData} options={options} />
      case 'horizontalBar':
        const horizontalOptions = {
          ...options,
          indexAxis: 'y',
        }
        return <Bar data={display} plugins={[valueLabels]} options={horizontalOptions} />
      default:
        return <Bar data={display} plugins={[valueLabels]} options={options} />
    }
  }

  const renderTable = () => {
    if (tableData.length === 0) return null
    
    // Get the sorted data
    const sortedData = getSortedData()
    
    // Define sort indicator styles
    const getSortIndicator = (key) => {
      if (sortConfig.key !== key) return "↕️"
      return sortConfig.direction === 'ascending' ? "↑" : "↓" 
    }
    
    // Make the table header style clickable
    const sortableHeaderStyle = {
      ...tableHeaderStyle,
      cursor: 'pointer',
      userSelect: 'none',
      position: 'relative',
    }
    
    return (
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th 
              style={sortableHeaderStyle} 
              onClick={() => handleSort('period')}
            >
              Period {getSortIndicator('period')}
            </th>
            <th 
              style={sortableHeaderStyle}
              onClick={() => handleSort('dataElement')}
            >
              Data Element {getSortIndicator('dataElement')}
            </th>
            <th 
              style={sortableHeaderStyle}
              onClick={() => handleSort('orgUnit')}
            >
              Organization Unit {getSortIndicator('orgUnit')}
            </th>
            <th 
              style={sortableHeaderStyle}
              onClick={() => handleSort('value')}
            >
              Value {getSortIndicator('value')}
            </th>
          </tr>
        </thead>
        <tbody>
          {sortedData.map((row, index) => (
            <tr key={index} style={{ backgroundColor: index % 2 === 0 ? '#f8f8f8' : 'white' }}>
              <td style={tableCellStyle}>{row.period}</td>
              <td style={tableCellStyle}>{row.dataElement}</td>
              <td style={tableCellStyle}>{row.orgUnit}</td>
              <td style={tableCellStyle}>{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    )
  }

  const tableHeaderStyle = {
    padding: '12px 8px',
    borderBottom: '2px solid #ddd',
    textAlign: 'left',
  }
  
  const tableCellStyle = {
    padding: '8px',
    borderBottom: '1px solid #ddd',
  }

  // Helper function to format selected data elements for display
  const formatDataElementsDisplay = (elements) => {
    if (!elements || elements.length === 0) return 'None selected'
    
    if (elements.length <= 3) {
      return elements.map(el => el.displayName || el.id || el).join(', ')
    } else {
      const first = elements.slice(0, 2).map(el => el.displayName || el.id || el).join(', ')
      return `${first} and ${elements.length - 2} more`
    }
  }

  // Helper function to format period display
  const formatPeriodDisplay = (period) => {
    const periodMap = {
      'THIS_MONTH': 'This Month',
      'LAST_MONTH': 'Last Month', 
      'THIS_QUARTER': 'This Quarter',
      'LAST_QUARTER': 'Last Quarter',
      'THIS_YEAR': 'This Year',
      'LAST_YEAR': 'Last Year',
      'LAST_12_MONTHS': 'Last 12 Months'
    }
    return periodMap[period] || period
  }

  return (
    <div className="visualization-container">
      {/* Current Selection Summary */}
      <Card style={{ marginBottom: '16px' }}>
        <div style={{ padding: '12px 16px' }}>
          <div className="context-summary">
            <div>
              <strong>Data:</strong> <span style={{ color: '#666' }}>{formatDataElementsDisplay(selectedDataElements)}</span>
            </div>
            <div>
              <strong>Period:</strong> <span style={{ color: '#666' }}>{formatPeriodDisplay(selectedPeriod)}</span>
            </div>
            <div>
              <strong>Org Unit:</strong> <span style={{ color: '#666' }}>
                {selectedOrgUnit ? selectedOrgUnit.displayName || selectedOrgUnit.name || selectedOrgUnit.id : 'None selected'}
                {selectedOrgUnit && selectedOrgUnit.includeChildOrgUnits && <span style={{ color: '#1565c0' }}> (+ child units)</span>}
              </span>
            </div>
          </div>
        </div>
      </Card>
      
      <Card>
        <div style={{ padding: '16px' }}>
          {selectedDataElements.length === 0 || !selectedOrgUnit ? (
            <NoticeBox title="No data selected">
              Please select data elements and an organization unit to view the dashboard
            </NoticeBox>
          ) : isLoading ? (
            <Box margin="24px 0" display="flex" justifyContent="center">
              <CircularLoader />
              <p style={{ marginLeft: '8px' }}>Loading data...</p>
            </Box>
          ) : error ? (
            <NoticeBox error title="Error">
              {error}
            </NoticeBox>
          ) : (
            <>
              <Box margin="0 0 16px 0">
                <TabBar>
                  <Tab 
                    selected={activeTab === 'chart'} 
                    onClick={() => setActiveTab('chart')}
                  >
                    Chart View
                  </Tab>
                  <Tab 
                    selected={activeTab === 'table'} 
                    onClick={() => setActiveTab('table')}
                  >
                    Table View
                  </Tab>
                  <Tab selected={activeTab === 'map'} onClick={() => setActiveTab('map')}>Map View</Tab>
                </TabBar>
              </Box>
              
              {/* Multi-org unit mode indicator */}
              {chartData && chartData.datasets && chartData.datasets.length > 0 && 
               selectedOrgUnit && selectedOrgUnit.includeChildOrgUnits && (
                <Box 
                  margin="0 0 16px 0" 
                  padding="12px" 
                  background="#e3f2fd" 
                  borderRadius="4px"
                >
                  <p style={{ margin: 0, fontSize: '14px', color: '#1565c0' }}>
                    <strong>📊 Multi-Organization Unit Analysis:</strong> Data is broken down by individual child organization units for comparative analysis.
                    {chartData.datasets.length > 1 && ` Showing ${chartData.datasets.length} series.`}
                  </p>
                </Box>
              )}
              
              {activeTab === 'map' && snapshot ? (
                <React.Suspense fallback={<p>Loading map…</p>}>
                  <DataMap dashboard onAsk={onAsk} engine={engine} {...snapshot} />
                </React.Suspense>
              ) : activeTab === 'chart' ? (
                <>
                  <Box margin="0 0 16px 0">
                    <SingleSelectField
                      label="Chart Type"
                      selected={chartType}
                      onChange={handleChartTypeChange}
                    >
                      {chartTypes.map(type => (
                        <SingleSelectOption
                          key={type.id}
                          value={type.id}
                          label={type.name}
                        />
                      ))}
                    </SingleSelectField>
                  </Box>
                  
                  {chartData && chartType !== 'pie' &&
                    <SeriesLegend datasets={chartData.datasets} hidden={hidden} setHidden={setHidden}
                      labels={labels} setLabels={setLabels} />}
                  <div className="chart-container">
                    {renderChart()}
                  </div>
                </>
              ) : (
                <Box margin="16px 0">
                  {renderTable()}
                </Box>
              )}
            </>
          )}
        </div>
      </Card>
    </div>
  )
}