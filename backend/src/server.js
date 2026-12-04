require('dotenv').config()
const { checkEnvironment } = require('./lib/startupChecks')
checkEnvironment()
const app = require('./app')

const PORT = process.env.PORT || 4000

app.listen(PORT, () => {
  console.log(`FoldX backend listening on http://localhost:${PORT}`)
  // Automatic abandoned-cart emails, every 10 minutes
  require('./lib/cartReminders').startCartReminderScheduler()
})
