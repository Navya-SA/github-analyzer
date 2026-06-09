'use strict';

const { param, query, validationResult } = require('express-validator');
const { errorResponse } = require('../utils/response');

const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return errorResponse(res, 'Validation failed', 422, errors.array());
  }
  next();
};

const validateUsername = [
  param('username')
    .trim()
    .notEmpty().withMessage('Username is required.')
    .isLength({ min: 1, max: 39 }).withMessage('Username must be 1-39 characters.')
    .matches(/^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?$/)
    .withMessage('Invalid GitHub username format.'),
  handleValidationErrors,
];

const validateListQuery = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be 1-100'),
  query('sort')
    .optional()
    .isIn(['updated_at', 'created_at', 'username', 'followers', 'public_repos'])
    .withMessage('Invalid sort field'),
  query('order').optional().isIn(['ASC', 'DESC']).withMessage('order must be ASC or DESC'),
  query('search').optional().isLength({ max: 100 }).withMessage('search max 100 chars'),
  handleValidationErrors,
];

module.exports = { validateUsername, validateListQuery };
