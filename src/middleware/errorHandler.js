'use strict';

const logger = require('../utils/logger');
const { errorResponse } = require('../utils/response');

const notFound = (req, res) => {
  return errorResponse(res, `Route not found: ${req.method} ${req.originalUrl}`, 404);
};

const globalErrorHandler = (err, req, res, next) => {
  logger.error(`Unhandled error on ${req.method} ${req.originalUrl}: ${err.stack || err.message}`);

  if (res.headersSent) return next(err);

  const statusCode = err.status || err.statusCode || 500;
  const message = process.env.NODE_ENV === 'production'
    ? 'An unexpected error occurred.'
    : err.message;

  return errorResponse(res, message, statusCode);
};

module.exports = { notFound, globalErrorHandler };
