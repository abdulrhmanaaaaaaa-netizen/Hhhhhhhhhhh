import * as handler from '../functions/api/health.js';

export function GET(request) {
  return (handler.onRequestGet || handler.onRequest)({ request, env: process.env });
}
