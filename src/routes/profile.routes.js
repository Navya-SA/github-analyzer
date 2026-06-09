'use strict';

const { Router } = require('express');
const ctrl = require('../controllers/profile.controller');
const { validateUsername, validateListQuery } = require('../middleware/validate');

const router = Router();

/**
 * @route  POST /api/profiles/analyze/:username
 * @desc   Analyze a GitHub profile and store results
 * @access Public
 */
router.post('/analyze/:username', validateUsername, ctrl.analyzeProfile);

/**
 * @route  GET /api/profiles/stats/overview
 * @desc   Aggregate stats across all stored profiles
 * @access Public
 * NOTE: Must be defined before /:username to avoid route conflict
 */
router.get('/stats/overview', ctrl.getStats);

/**
 * @route  GET /api/profiles
 * @desc   List all analyzed profiles (paginated, searchable)
 * @access Public
 */
router.get('/', validateListQuery, ctrl.listProfiles);

/**
 * @route  GET /api/profiles/:username
 * @desc   Get a single stored profile with insights and history
 * @access Public
 */
router.get('/:username', validateUsername, ctrl.getProfile);

/**
 * @route  DELETE /api/profiles/:username
 * @desc   Delete a stored profile and all associated data
 * @access Public
 */
router.delete('/:username', validateUsername, ctrl.deleteProfile);

module.exports = router;