// Cloudflare Worker: user profiles and feedback
export const ACCOUNT_API_URL =
  process.env.REACT_APP_ACCOUNT_API_URL ||
  'https://signbridge-ai-api.vedaantjaiswal2005.workers.dev';

// Existing backend: video-related functionality
export const baseURL = process.env.REACT_APP_API_URL || 'http://localhost:5000';