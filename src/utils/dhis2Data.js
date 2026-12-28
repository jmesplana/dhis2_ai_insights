/**
 * Utility functions for handling DHIS2 data
 */

/**
 * Fetch data for selected data elements, indicators, or program indicators
 * @param {Object} engine - DHIS2 data engine
 * @param {Array} dataElements - Selected data elements, indicators, or program indicators
 * @param {string} period - Selected period
 * @param {Object} orgUnit - Selected organization unit
 * @param {string} dataType - Type of data (aggregate, indicator, programIndicator, event, tracker)
 * @returns {Object} Fetched data with headers and rows
 */
export const fetchDataForElements = async (engine, dataElements, period, orgUnit, dataType = 'aggregate', signal) => {

    // More detailed validation
    if (!dataElements) {
      throw new Error('Missing required parameter: dataElements');
    }

    if (!Array.isArray(dataElements)) {
      throw new Error('dataElements must be an array');
    }

    if (dataElements.length === 0) {
      throw new Error('At least one data element is required');
    }

    if (!period) {
      throw new Error('Missing required parameter: period');
    }

    if (!orgUnit) {
      throw new Error('Missing required parameter: orgUnit');
    }

    if (!orgUnit.id) {
      throw new Error('orgUnit must have an id property');
    }

    try {

      // Get data element IDs, handling different formats of the dataElements parameter
      let deIds;

      if (Array.isArray(dataElements) && dataElements.length > 0) {

        // If it's just an array of IDs (strings)
        if (typeof dataElements[0] === 'string') {
          deIds = dataElements.join(';');
        }
        // If it's an array of objects with an id property
        else if (dataElements[0] && dataElements[0].id) {
          deIds = dataElements.map(de => de.id).join(';');
        }
        // If it's an array of objects with a value property (from the Transfer component)
        else if (dataElements[0] && dataElements[0].value) {
          deIds = dataElements.map(de => de.value).join(';');
        }
        else {
          console.error("Unexpected dataElements format:", dataElements);

          // Last resort attempt - if the object has any property that could be an ID
          const possibleIds = dataElements.map(de => {
            // Look for common ID properties
            return de.id || de.value || de.dataElementId || de;
          }).filter(id => id);

          if (possibleIds.length > 0) {
            deIds = possibleIds.join(';');
          } else {
            throw new Error('Invalid data elements format');
          }
        }

        // Additional validation to make sure we have valid dimension values
        if (!deIds || deIds.trim() === '' || deIds === ';') {
          throw new Error('Empty data element IDs. Please select at least one valid item.');
        }
      } else {
        throw new Error('Data elements must be a non-empty array');
      }
      
      // The analytics endpoint works for all types: data elements, indicators, and program indicators
      // Handle special organization units and multi-org unit breakdown
      let ouDimension;
      let multiOrgUnitMode = false;
      let childOrgUnits = [];
      
      if (orgUnit.includeChildOrgUnits && !orgUnit.isSpecial) {
        try {
          // Fetch child org units for breakdown analysis
          const childOrgUnitsQuery = {
            results: {
              resource: `organisationUnits/${orgUnit.id}`,
              params: {
                fields: 'children[id,displayName,path,level,parent[id,displayName],organisationUnitGroups[id,displayName]]'
              }
            }
          };
          
          const childResponse = await engine.query(childOrgUnitsQuery, { signal });
          childOrgUnits = childResponse.results.children || [];
          
          if (childOrgUnits.length > 0) {
            // Use child org units for multi-unit breakdown
            ouDimension = childOrgUnits.map(child => child.id).join(';');
            multiOrgUnitMode = true;
          } else {
            // No child org units, fall back to single org unit
            ouDimension = orgUnit.id;
          }
        } catch (err) {
          if (signal?.aborted) throw err
          console.warn('Failed to fetch child org units, falling back to single org unit:', err);
          ouDimension = orgUnit.id;
        }
      } else if (orgUnit.isSpecial) {
        ouDimension = orgUnit.id; // USER_ORGUNIT, USER_ORGUNIT_CHILDREN, or USER_ORGUNIT_GRANDCHILDREN
        // For special org units, we can enable multi-org mode if it's children or grandchildren
        if (orgUnit.id === 'USER_ORGUNIT_CHILDREN' || orgUnit.id === 'USER_ORGUNIT_GRANDCHILDREN') {
          multiOrgUnitMode = true;
        }
      } else {
        ouDimension = orgUnit.id;
      }
      
      const query = {
        results: {
          resource: 'analytics',
          params: {
            dimension: [
              `dx:${deIds}`,
              `pe:${period}`,
              `ou:${ouDimension}`
            ],
            skipMeta: false,
            includeNumDen: true  // Include numerator and denominator for indicators
          }
        }
      }
      

      // Execute the query
      const response = await engine.query(query, { signal })

      // Process the response
      const { headers, metaData, rows } = response.results




      // Check if there's actual data
      const hasData = rows && rows.length > 0

      
      // Transform data for easier consumption
      const processedData = {
        headers: headers.map(h => ({
          name: h.name,
          column: h.column,
          valueType: h.valueType
        })),
        metaData,
        rows: rows || [],
        hasData: hasData,
        dataElements: dataElements,
        dataType: dataType,
        multiOrgUnitMode: multiOrgUnitMode,
        childOrgUnits: childOrgUnits,
        originalOrgUnit: orgUnit,
        // DHIS2 resolves relative periods using its own calendar and date.
        requestedPeriods: [...(metaData?.dimensions?.pe || new Set((rows || []).map(row =>
          row[headers.findIndex(h => h.name === 'pe')])))].sort(),
        requestedMeasures: deIds.split(';'),
        requestedUnits: orgUnit.isSpecial ? metaData?.dimensions?.ou : ouDimension.split(';')
      }
      
      return processedData
    } catch (error) {
      if (signal?.aborted) throw error
      console.error('Error fetching data from DHIS2:', error)
      throw new Error(`Failed to fetch data: ${error.message || 'Unknown error'}`)
    }
  }

/**
 * Read every page of a metadata collection. Large instances reject or time out on unpaged requests.
 */
export async function fetchPages(engine, resource, params) {
  const items = []
  for (let page = 1; ; page++) {
    const { list } = await engine.query({ list: { resource, params: { ...params, page, pageSize: 100 } } })
    items.push(...(list[resource] || []))
    if (!list.pager || page >= list.pager.pageCount) return items
  }
}

const numericTypes = ['NUMBER', 'INTEGER', 'INTEGER_POSITIVE', 'INTEGER_NEGATIVE',
  'INTEGER_ZERO_OR_POSITIVE', 'PERCENTAGE', 'UNIT_INTERVAL']

/**
 * List a program's numeric measures. Analytics needs programId.itemId for data elements and
 * attributes collected through a program. A bare ID returns no rows.
 */
export function programMeasures(program) {
  const measures = new Map()
  const add = (item, parentName) => {
    const id = item && program.id + '.' + item.id
    if (id && numericTypes.includes(item.valueType) && !measures.has(id)) {
      measures.set(id, { ...item, id, parentName })
    }
  }
  program.programTrackedEntityAttributes?.forEach(entry =>
    add(entry.trackedEntityAttribute, program.displayName + ' (Attribute)'))
  program.programStages?.forEach(stage => stage.programStageDataElements?.forEach(entry =>
    add(entry.dataElement, program.displayName + ' > ' + stage.displayName)))
  return [...measures.values()]
}

/** Analytics scope of the current user, falling back to data capture units as DHIS2 does. */
export function rootUnits(me) {
  const units = me?.dataViewOrganisationUnits?.length ? me.dataViewOrganisationUnits : me?.organisationUnits
  return [...new Set((units || []).map(unit => unit.id))]
}
