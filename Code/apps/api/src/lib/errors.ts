import type { ApiErrorCode } from "@genesis/contracts";

export class AppError extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode;
  public readonly details: unknown;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    details: unknown = null,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function validationError(message: string, details: unknown = null): AppError {
  return new AppError(400, "VALIDATION_ERROR", message, details);
}

export function unauthenticatedError(message = "Authentication required."): AppError {
  return new AppError(401, "UNAUTHENTICATED", message);
}

export function permissionDeniedError(
  message = "You do not have permission to perform this action.",
): AppError {
  return new AppError(403, "PROJECT_PERMISSION_DENIED", message);
}

export function notFoundError(message = "Resource not found."): AppError {
  return new AppError(404, "RESOURCE_NOT_FOUND", message);
}

export function conflictError(message: string, details: unknown = null): AppError {
  return new AppError(409, "CONFLICT", message, details);
}

export function payloadTooLargeError(message = "Uploaded file exceeds 50 MB limit."): AppError {
  return new AppError(413, "PAYLOAD_TOO_LARGE", message);
}

export function unprocessableError(message: string, details: unknown = null): AppError {
  return new AppError(422, "UNPROCESSABLE_ENTITY", message, details);
}

export function rateLimitedError(
  message = "Too many requests. Please retry later.",
  details: unknown = null,
): AppError {
  return new AppError(429, "RATE_LIMITED", message, details);
}

export function serviceUnavailableError(message = "Required backend dependency is unavailable."): AppError {
  return new AppError(503, "SERVICE_UNAVAILABLE", message);
}
