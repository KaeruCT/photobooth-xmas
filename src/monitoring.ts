import * as Sentry from '@sentry/browser';

export type AppState = 'start' | 'loading' | 'live' | 'encoding' | 'review' | 'sharing';
export type FailureOperation = 'camera' | 'assets' | 'models' | 'effects' | 'capture' | 'share' | 'update';
let appState: AppState = 'start';
const lastFailure = new Map<FailureOperation, number>();
const failureMessage = 'Photobooth operation failed';

export const replayPrivacy = {
  maskAllText: true, maskAllInputs: true, blockAllMedia: true,
  block: ['canvas', 'video', '#view', '#video', '#review', '.stage'],
  networkDetailAllowUrls: [], networkCaptureBodies: false,
  networkRequestHeaders: [], networkResponseHeaders: [],
  // Replay console and network breadcrumbs can contain arbitrary application data.
  beforeAddRecordingEvent: event => event.type === 5 ? null : event,
} satisfies NonNullable<Parameters<typeof Sentry.replayIntegration>[0]>;

function runtime() {
  const standalone = matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return { app_state: appState, online: navigator.onLine, standalone,
    safari: /Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent) };
}

function safeURL(value?: string) {
  if (!value || /^(blob:|data:)/i.test(value)) return undefined;
  try { const url = new URL(value, location.origin); return `${url.origin}${url.pathname}`; }
  catch { return undefined; }
}

const errorTypes = new Set(['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'DOMException',
  'NotAllowedError', 'NotFoundError', 'NotReadableError', 'OverconstrainedError', 'SecurityError', 'AbortError', 'InvalidStateError']);
const safeMessages = new Set(['Permission denied', 'Permission dismissed', 'Requested device not found',
  'The request is not allowed by the user agent or the platform in the current context, possibly because the user denied permission.',
  'Load failed', 'Failed to fetch', 'Models unavailable', 'PNG encoding returned no image',
  'Offline', 'Refresh timed out', 'Registration timed out', 'Update installation failed', 'Update activation failed']);

// Keep source-map metadata and known diagnostics without arbitrary exception data.
export function sanitizeError(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  return {
    type: undefined, event_id: event.event_id, timestamp: event.timestamp, platform: event.platform,
    release: event.release, environment: event.environment, level: 'error',
    debug_meta: event.debug_meta,
    exception: { values: event.exception?.values?.map(value => ({
      type: errorTypes.has(value.type ?? '') ? value.type : 'Error',
      value: safeMessages.has(value.value ?? '') ? value.value : failureMessage,
      mechanism: value.mechanism ? { type: value.mechanism.type, handled: value.mechanism.handled } : undefined,
      stacktrace: { frames: value.stacktrace?.frames?.map(frame => ({
        filename: safeURL(frame.filename), lineno: frame.lineno, colno: frame.colno,
        function: frame.function?.slice(0, 100), in_app: frame.in_app,
      })) },
    })) },
    tags: { ...runtime(), operation: Object.keys(operations).includes(String(event.tags?.operation)) ? event.tags?.operation : 'uncaught' },
    contexts: event.contexts?.trace ? { trace: { trace_id: event.contexts.trace.trace_id, span_id: event.contexts.trace.span_id } } : undefined,
  };
}
const operations: Record<FailureOperation, true> = { camera: true, assets: true, models: true, effects: true, capture: true, share: true, update: true };

export function monitoringOptions(env: { VITE_SENTRY_DSN?: string; VITE_SENTRY_ENVIRONMENT?: string; VITE_SENTRY_RELEASE?: string; PROD: boolean }): Sentry.BrowserOptions {
  const rate = env.PROD ? .1 : 1;
  return {
    dsn: env.VITE_SENTRY_DSN || undefined, enabled: Boolean(env.VITE_SENTRY_DSN),
    environment: env.VITE_SENTRY_ENVIRONMENT || (env.PROD ? 'production' : 'development'),
    release: env.VITE_SENTRY_RELEASE,
    sampleRate: 1, tracesSampleRate: rate, replaysSessionSampleRate: rate, replaysOnErrorSampleRate: rate,
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false,
      stackFrameVariables: false, frameContextLines: 0, databaseQueryData: false, queues: false,
      graphQL: { document: false, variables: false }, genAI: { inputs: false, outputs: false }, mcp: { inputs: false, outputs: false } },
    maxBreadcrumbs: 0, tracePropagationTargets: [],
    beforeBreadcrumb: () => null,
    beforeSend: sanitizeError,
    beforeSendSpan: span => {
      const op = String(span.attributes['sentry.op'] ?? '');
      const safeOp = /^(pageload|navigation|http\.client|resource\.[a-z]+|browser\.[a-z]+|ui\.[a-z.]+)$/.test(op) ? op : 'app.runtime';
      return { ...span, name: safeOp, links: [], attributes: { 'sentry.op': safeOp } };
    },
    beforeSendLog: log => log.message === failureMessage && Math.random() < rate
      ? { ...log, attributes: { ...runtime(), operation: Object.keys(operations).includes(String(log.attributes?.operation)) ? log.attributes?.operation : 'uncaught' } } : null,
    integrations: defaults => [
      ...defaults.filter(integration => !['BrowserSession', 'ConversationId', 'HttpContext', 'Breadcrumbs', 'Console'].includes(integration.name)),
      Sentry.browserTracingIntegration(), Sentry.replayIntegration(replayPrivacy),
    ],
  };
}

export function initMonitoring() {
  if (!import.meta.env.VITE_SENTRY_DSN) return;
  try { Sentry.init(monitoringOptions(import.meta.env)); }
  catch { /* Monitoring must not prevent camera startup. */ }
}
export function setMonitoringState(state: AppState) { appState = state; }
export function reportFailure(operation: FailureOperation, error: unknown) {
  if (!Sentry.isInitialized()) return;
  const now = Date.now();
  if (now - (lastFailure.get(operation) ?? -Infinity) < 60_000) return;
  lastFailure.set(operation, now);
  Sentry.captureException(error instanceof Error ? error : new Error(failureMessage), { tags: { operation } });
  Sentry.logger.error(failureMessage, { operation });
}
