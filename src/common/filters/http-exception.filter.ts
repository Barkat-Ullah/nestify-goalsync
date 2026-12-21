import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { EnvConfig } from '../../config/env.schema.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { ApiErrorResponse } from '../interfaces/api-response.interface.js';

@Catch()
@Injectable()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const requestPath = request.originalUrl ?? request.url;
    const isProduction =
      this.configService.get('NODE_ENV', { infer: true }) === 'production';

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let errors: unknown = undefined;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
      } else if (
        typeof exceptionResponse === 'object' &&
        exceptionResponse !== null
      ) {
        const res = exceptionResponse as Record<string, unknown>;

        if (Array.isArray(res.message)) {
          // StandardSchemaValidationPipe / ValidationPipe produce an array of issue strings
          message = 'Validation failed';
          errors = res.message;
        } else if (typeof res.message === 'string') {
          message = res.message;
        } else if (typeof exception.message === 'string') {
          message = exception.message;
        }

        if (res.errors !== undefined) {
          errors = res.errors;
        }
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      const mapped = this.mapPrismaKnownError(exception);
      statusCode = mapped.statusCode;
      message = mapped.message;
      errors = mapped.errors;
    } else if (exception instanceof Prisma.PrismaClientValidationError) {
      statusCode = HttpStatus.BAD_REQUEST;
      message = isProduction
        ? 'Invalid database query parameters'
        : exception.message;
    } else if (exception instanceof Error) {
      this.logger.error(
        `Unexpected error at ${request.method} ${requestPath}: ${exception.message}`,
        exception.stack,
      );
      // Mask unexpected errors in production to avoid leaking internal/DB details
      message = isProduction
        ? 'Internal server error'
        : exception.message || 'Internal server error';
    } else {
      this.logger.error(
        `Unknown exception caught at ${request.method} ${requestPath}`,
        String(exception),
      );
    }

    const errorBody: ApiErrorResponse = {
      success: false,
      statusCode,
      message,
      ...(errors !== undefined ? { errors } : {}),
      timestamp: new Date().toISOString(),
      path: requestPath,
    };

    response.status(statusCode).json(errorBody);
  }

  private mapPrismaKnownError(exception: Prisma.PrismaClientKnownRequestError): {
    statusCode: number;
    message: string;
    errors?: unknown;
  } {
    switch (exception.code) {
      case 'P2002': {
        const target = exception.meta?.target;
        return {
          statusCode: HttpStatus.CONFLICT,
          message: 'A record with this unique value already exists',
          ...(target !== undefined ? { errors: { target } } : {}),
        };
      }
      case 'P2025':
        return {
          statusCode: HttpStatus.NOT_FOUND,
          message: 'Requested record was not found',
        };
      case 'P2003':
        return {
          statusCode: HttpStatus.BAD_REQUEST,
          message: 'Invalid reference to a related record',
        };
      case 'P2014':
        return {
          statusCode: HttpStatus.BAD_REQUEST,
          message: 'The change violates a required relation constraint',
        };
      default:
        this.logger.error(
          `Unhandled Prisma error (${exception.code}): ${exception.message}`,
          exception.stack,
        );
        return {
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          message: 'Database operation failed',
        };
    }
  }
}
