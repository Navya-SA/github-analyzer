'use strict';

require('dotenv').config();

const express  = require('express');
const helmet   = require('helmet');
const cors     = require('cors');
const morgan   = require('morgan');
const rateLimit = require('express-rate-limit');

const profileRoutes           = require('./routes/profile.routes');
const { notFound, globalErrorHandler } = require('./middleware/errorHandler');
const { successResponse }     = require('./utils/response');
const logger                  = require('./utils/logger');

const app = express();

// ─── Security & Essentials ────────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true }));

// ─── Logging ─────────────────────────────────────────────────────────────────
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('combined', {
    stream: { write: (msg) => logger.info(msg.trim()) },
  }));
}

// ─── Rate Limiting ────────────────────────────────────────────────────────────
const apiLimiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 min
  max: parseInt(process.env.RATE_LIMIT_MAX) || 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests. Please try again later.',
  },
});

app.use('/api', apiLimiter);

// ─── Routes ───────────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  return successResponse(res, {
    name:    'GitHub Profile Analyzer API',
    version: '1.0.0',
    docs:    '/api/health',
    endpoints: {
      analyze:  'POST /api/profiles/analyze/:username',
      list:     'GET  /api/profiles',
      detail:   'GET  /api/profiles/:username',
      stats:    'GET  /api/profiles/stats/overview',
      delete:   'DELETE /api/profiles/:username',
    },
  }, 'Welcome to the GitHub Profile Analyzer API');
});

app.get('/api/health', (req, res) => {
  return successResponse(res, {
    status: 'ok',
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development',
    memory: process.memoryUsage(),
  }, 'Service is healthy');
});

app.use('/api/profiles', profileRoutes);

// ─── Error Handlers ───────────────────────────────────────────────────────────
app.use(notFound);
app.use(globalErrorHandler);

module.exports = app;
