import { toSafeInteger } from './utils/number.js';

const MAX_PORT = 65535;
const MAX_TIMER_MS = 2 ** 31 - 1;
// Node.js adds server.keepAliveTimeoutBuffer (1000ms by default) to keepAliveTimeout for the socket timeout, which must stay within MAX_TIMER_MS.
const MAX_KEEP_ALIVE_TIMEOUT_MS = MAX_TIMER_MS - 1000;
const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'] as const;

const errors: string[] = [];

/**
 * Parses an environment variable as a non-negative integer, falling back to a default when unset.
 *
 * @param {string} name - The environment variable name.
 * @param {number} defaultValue - The value used when the variable is unset or empty.
 * @param {number} [max] - The largest allowed value.
 * @returns {number} The parsed integer, `defaultValue`, or `NaN` if invalid.
 */
const parseIntegerEnv = (
  name: string,
  defaultValue: number,
  max: number = Number.MAX_SAFE_INTEGER,
): number => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') {
    return defaultValue;
  }

  const value = toSafeInteger(raw);
  if (value === undefined || value < 0 || value > max) {
    errors.push(`${name}=${JSON.stringify(raw)} must be an integer between 0 and ${max}`);
    return Number.NaN;
  }

  return value;
};

/**
 * Parses an environment variable as one of the allowed values, falling back to a default when unset.
 *
 * @param {string} name - The environment variable name.
 * @param {readonly T[]} allowedValues - The values the variable may take.
 * @param {T} defaultValue - The value used when the variable is unset or empty.
 * @returns {T} The matched value or `defaultValue`.
 */
const parseEnumEnv = <T extends string>(
  name: string,
  allowedValues: readonly T[],
  defaultValue: NoInfer<T>,
): T => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') {
    return defaultValue;
  }

  const value = allowedValues.find((candidate) => candidate === raw);
  if (value === undefined) {
    errors.push(`${name}=${JSON.stringify(raw)} must be one of ${allowedValues.join(', ')}`);
    return defaultValue;
  }

  return value;
};

/**
 * Parses an environment variable as an http or https URL, falling back to a default when unset.
 *
 * @param {string} name - The environment variable name.
 * @param {string} defaultValue - The value used when the variable is unset or empty.
 * @returns {string} The URL as given, or `defaultValue` if unset, empty, or invalid.
 */
const parseHttpUrlEnv = (name: string, defaultValue: string): string => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') {
    return defaultValue;
  }

  const protocol = URL.canParse(raw) ? new URL(raw).protocol : undefined;
  if (protocol !== 'http:' && protocol !== 'https:') {
    errors.push(`${name}=${JSON.stringify(raw)} must be an http or https URL`);
    return defaultValue;
  }

  return raw;
};

const logLevel = parseEnumEnv('LOG_LEVEL', LOG_LEVELS, 'info');
const port = parseIntegerEnv('PORT', 8000, MAX_PORT);
const keepAliveTimeout = parseIntegerEnv('KEEP_ALIVE_TIMEOUT', 5000, MAX_KEEP_ALIVE_TIMEOUT_MS);
const headersTimeout = parseIntegerEnv('HEADERS_TIMEOUT', 10000);
const requestTimeout = parseIntegerEnv('REQUEST_TIMEOUT', 30000);
const maxDelay = parseIntegerEnv('MAX_DELAY', 10000, MAX_TIMER_MS);
const proxyTarget = parseHttpUrlEnv('PROXY_TARGET', '');
const proxyTimeout = parseIntegerEnv('PROXY_TIMEOUT', 30000, MAX_TIMER_MS);

if (requestTimeout !== 0 && headersTimeout > requestTimeout) {
  errors.push(
    `HEADERS_TIMEOUT=${headersTimeout} must be less than or equal to REQUEST_TIMEOUT=${requestTimeout} unless either is 0`,
  );
}

if (errors.length > 0) {
  throw new Error(
    `Invalid environment configuration:\n${errors.map((error) => `  - ${error}`).join('\n')}`,
  );
}

export const environment = {
  enableCrash: process.env['ENABLE_CRASH'] === 'true',
  enableShutdown: process.env['ENABLE_SHUTDOWN'] === 'true',
  headersTimeout,
  keepAliveTimeout,
  logLevel,
  maxDelay,
  nodeEnv: process.env['NODE_ENV'] || 'development',
  origin: process.env['ORIGIN'] || '*',
  port,
  proxyTarget,
  proxyTimeout,
  requestTimeout,
};
