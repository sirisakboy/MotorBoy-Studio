"use strict";

// Vercel single-function entry point. Local Express forwards the full URL so
// the same versioned dispatcher serves /api/v1 and all nested endpoints.
module.exports = require("../core/integrations/api");
