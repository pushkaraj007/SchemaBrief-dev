import type express from 'express';

/**
 * Centralized Express error handler.
 * Never exposes internal stack traces or filesystem paths in production responses.
 */
export function createErrorHandler(isProduction: boolean): express.ErrorRequestHandler {
  return (err, req, res, _next) => {
    const requestId = String(res.locals.requestId || 'unknown');
    console.error(
      JSON.stringify({
        level: 'error',
        requestId,
        method: req.method,
        path: req.path,
        message: err instanceof Error ? err.message : String(err),
      }),
    );

    if (res.headersSent) return;

    const status =
      typeof (err as { status?: number })?.status === 'number' &&
      (err as { status: number }).status >= 400 &&
      (err as { status: number }).status < 600
        ? (err as { status: number }).status
        : 500;

    if (req.path.startsWith('/api/')) {
      res.status(status).json({
        ok: false,
        error: isProduction ? 'Internal server error.' : (err instanceof Error ? err.message : 'Server error'),
        requestId,
      });
      return;
    }

    res
      .status(status)
      .type('text/plain; charset=utf-8')
      .send(
        isProduction
          ? `Service error (${requestId}). Please reload the page.`
          : `Error (${requestId}): ${err instanceof Error ? err.message : String(err)}`,
      );
  };
}
