/**
 * Netlify function for the University AI Assistant backend.
 * Wraps the Express app (exported from server.js) with serverless-http.
 */

const serverless = require("serverless-http");
const app = require("../../server");

module.exports.handler = serverless(app);