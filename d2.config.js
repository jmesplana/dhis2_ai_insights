const config = {
    type: 'app',
    title: 'AI Insights',
    name: 'AI Insights',
    description: require('./package.json').description,
    dataStoreNamespace: 'aiInsights',
    author: require('./package.json').author.name,
    developer: {
        name: 'John Mark Esplana',
        url: 'https://github.com/jmesplana/dhis2_ai_insights'
    },
    entryPoints: {
        app: './src/App.jsx',
    },
    minDHIS2Version: '2.40',
    maxDHIS2Version: '2.43',
    customAuthorities: ['AI_INSIGHTS_CONFIGURE']
}

module.exports = config
