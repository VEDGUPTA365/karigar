import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { map } from 'rxjs';
import type { ZodType } from 'zod';

export class ApiError extends HttpException {
  constructor(readonly code: string, status: number, message: string, readonly details = {}) {
    super(message, status);
  }
}
export const invalid = (message = 'Please check the submitted fields.', details = {}) =>
  new ApiError('VALIDATION_FAILED', 422, message, details);
export const missing = () => new ApiError('NOT_FOUND', 404, 'This resource could not be found.');
export const denied = () => new ApiError('FORBIDDEN', 403, 'You do not have permission to do this.');
export const conflict = (message = 'The current state does not allow this action.') => new ApiError('CONFLICT_STATE', 409, message);
export function parse<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw invalid(undefined, { fields: result.error.issues.map(({ path, message }) => ({ path, message })) });
  return result.data;
}
export function requestId(req: Request) { return String(req.res?.getHeader('X-Request-Id') ?? randomUUID()); }

@Injectable()
export class Envelope implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<Request>();
    return next.handle().pipe(map(data => ({ data, meta: { requestId: requestId(req), ...req.res?.locals.meta } })));
  }
}

@Catch()
export class HttpErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const id = requestId(request);
    if (error instanceof ApiError) {
      response.status(error.getStatus()).json({ error: { code: error.code, message: error.message, details: error.details, requestId: id } });
      return;
    }
    if (error instanceof HttpException) {
      const status = error.getStatus();
      response.status(status).json({ error: { code: status === 404 ? 'NOT_FOUND' : 'VALIDATION_FAILED', message: error.message, details: {}, requestId: id } });
      return;
    }
    const sqlCode = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    if (sqlCode === '23505' || sqlCode === '23514' || sqlCode === '23000') {
      response.status(409).json({ error: { code: 'CONFLICT_STATE', message: 'The current state does not allow this change.', details: {}, requestId: id } });
      return;
    }
    console.error('Unhandled request error', id, sqlCode ?? (error instanceof Error ? error.name : 'Unknown'));
    response.status(500).json({ error: { code: 'INTERNAL', message: 'An unexpected error occurred.', details: {}, requestId: id } });
  }
}
