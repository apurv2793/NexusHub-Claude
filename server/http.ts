import type { Request as ExpressRequest } from 'express';

export type { Express, NextFunction, Response } from 'express';

/** Express 5 types route params as string | string[] (string[] only for named wildcards like /*splat).
 *  No API route uses a wildcard, so every param is a single string, as in Express 4. */
export type Request = ExpressRequest<Record<string, string>>;
