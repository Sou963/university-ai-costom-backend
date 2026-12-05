/**
 * Netlify function for the University AI Assistant backend.
 * Wraps the Express app (exported from server.js) with serverless-http.
 * Strips the Netlify functions path prefix so Express routes (/api/...)
 * match normally.
 */

// Ensure server.js knows it is running in a serverless environment so it
// connects to MongoDB and does not try to bind a port.
process.env.NETLIFY = "true";

const serverless = require("serverless-http");
const app = require("../../server");

// Netlify invokes functions at /.netlify/functions/api/<path>.
// Remove the "/.netlify/functions" prefix so Express sees "/api/<path>".
app.use((req, res, next) => {
  if (req.url && req.url.startsWith("/.netlify/functions")) {
    req.url = req.url.replace("/.netlify/functions", "") || "/";
  }
  next();
});

module.exports.handler = serverless(app);