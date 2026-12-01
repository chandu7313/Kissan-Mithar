import axios from 'axios';
import { AuthStore } from '../services/authStore.js';
import { getDataEnvironment } from '../context/DataEnvironmentContext.js';

const runtimeApiUrl =
  typeof window !== 'undefined' && (window as any).__KM_API_URL__
    ? String((window as any).__KM_API_URL__).trim()
    : '';

export const apiClient = axios.create({
  baseURL: runtimeApiUrl || import.meta.env.VITE_API_URL || 'http://localhost:4000/api',
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

/*
 * At most MAX_IN_FLIGHT API calls run at once; the rest wait in a FIFO queue.
 * Each call occupies two AWS Lambdas (gateway + service) and the account's
 * concurrency is small, so a dashboard firing ~15 calls together got throttled
 * (429) and loaded slowly. Waiting in the queue does not count toward the
 * request timeout (axios starts that clock when the request is sent).
 */
const MAX_IN_FLIGHT = 3;
let inFlight = 0;
const waiting: Array<() => void> = [];

function acquireSlot(): Promise<void> {
  if (inFlight < MAX_IN_FLIGHT) {
    inFlight += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(resolve));
}

function releaseSlot(config: any): void {
  if (!config?.__holdsSlot) return;
  config.__holdsSlot = false;
  const next = waiting.shift();
  if (next) next(); // hand the slot straight to the next waiting call
  else inFlight -= 1;
}

apiClient.interceptors.request.use(async (config) => {
  await acquireSlot();
  (config as any).__holdsSlot = true;
  return config;
});

// Registered before the retry handler below, so the slot is free before any retry re-queues.
apiClient.interceptors.response.use(
  (response) => {
    releaseSlot(response.config);
    return response;
  },
  (error) => {
    releaseSlot(error?.config);
    return Promise.reject(error);
  }
);

apiClient.interceptors.request.use((config) => {
  const session = AuthStore.getSession();
  if (session?.token) {
    config.headers.Authorization = `Bearer ${session.token}`;
  }
  // Which data environment staff are viewing (PRODUCTION / DEMO) — never mixed server-side
  config.headers['x-data-environment'] = getDataEnvironment();
  return config;
});

// Handle errors globally with retry logic for transient failures
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config;

    // Handle 401 Unauthorized errors — clear session and redirect to login
    if (error.response && error.response.status === 401) {
      const url = config?.url || '';
      const isAuthEndpoint = url.includes('/auth/login') || url.includes('/auth/verify') || url.includes('/auth/send-otp') || url.includes('/auth/reset-password');

      // Do not redirect if this is an authentication attempt — allow the login form to display error feedback
      if (!isAuthEndpoint) {
        console.warn('[API Client] Unauthorized (401). Clearing stale session.');
        AuthStore.clearSession();
        if (window.location.pathname.startsWith('/admin') && window.location.pathname !== '/admin-login') {
          window.location.href = '/admin-login';
        }
      }
      return Promise.reject(error);
    }

    // Throttled (AWS Lambda concurrency or rate limit): back off and retry, honouring Retry-After
    if (error.response && error.response.status === 429 && config) {
      config.__throttleRetries = config.__throttleRetries || 0;
      if (config.__throttleRetries < 3) {
        config.__throttleRetries += 1;
        const retryAfter = Number(error.response.headers?.['retry-after']);
        const backoff = 1000 * 2 ** (config.__throttleRetries - 1); // 1s, 2s, 4s
        const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 10000) : backoff + Math.random() * 400;
        await new Promise((resolve) => setTimeout(resolve, delay));
        return apiClient(config);
      }
    }

    // Retry on 500/503 (database cold start / transient errors)
    const retryableStatuses = [500, 503];
    if (
      error.response &&
      retryableStatuses.includes(error.response.status) &&
      config
    ) {
      config.__retryCount = config.__retryCount || 0;

      if (config.__retryCount < 2) {
        config.__retryCount += 1;
        const delay = config.__retryCount * 1000; // 1s, 2s backoff
        console.warn(
          `[API Client] Retrying request (${config.__retryCount}/2) after ${delay}ms: ${config.url}`
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
        return apiClient(config);
      }
    }

    return Promise.reject(error);
  }
);
