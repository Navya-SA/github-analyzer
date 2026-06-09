'use strict';

require('dotenv').config();

const app    = require('./app');
const { testConnection } = require('./config/database');
const { migrate } = require('./config/migrate');
const logger = require('./utils/logger');

const PORT = parseInt(process.env.PORT) || 3000;

const start = async () => {
  try {
    // 1. Verify DB connection
    await testConnection();

    // 2. Run migrations (idempotent — CREATE IF NOT EXISTS)
    await migrate();

    // 3. Start HTTP server
    app.listen(PORT, () => {
      logger.info(`🚀 GitHub Profile Analyzer API running on port ${PORT}`);
      logger.info(`   Environment : ${process.env.NODE_ENV || 'development'}`);
      logger.info(`   Base URL    : http://localhost:${PORT}`);
      logger.info(`   Health      : http://localhost:${PORT}/api/health`);
    });
  } catch (err) {
    logger.error(`Failed to start server: ${err.message}`);
    process.exit(1);
  }
};

// Graceful shutdown
const shutdown = (signal) => {
  logger.info(`${signal} received. Shutting down gracefully...`);
  process.exit(0);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));

start();
