import { Request, Response, NextFunction } from 'express';
import { ZodSchema } from 'zod';

export function validate(schema: ZodSchema, source: 'body' | 'query' | 'params' = 'body') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const shape = (schema as any).shape;
    if (shape && (shape.body || shape.query || shape.params)) {
      const result = schema.safeParse({
        body: req.body,
        query: req.query,
        params: req.params,
      });

      if (!result.success) {
        next(result.error);
        return;
      }

      if (result.data.body !== undefined) req.body = result.data.body;
      if (result.data.query !== undefined) (req as any).query = result.data.query;
      if (result.data.params !== undefined) req.params = result.data.params;
      next();
      return;
    }

    const result = schema.safeParse(req[source]);
    if (!result.success) {
      next(result.error);
      return;
    }

    (req as any)[source] = result.data;
    next();
  };
}
