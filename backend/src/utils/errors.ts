import type { NextFunction, Request, Response } from "express";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details: unknown;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    error: {
      code: "NOT_FOUND",
      message: "Requested API endpoint was not found.",
    },
  });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    const payload: Record<string, unknown> = {
      code: err.code,
      message: err.message,
    };
    if (err.details !== undefined) {
      payload.details = err.details;
    }
    res.status(err.statusCode).json({
      success: false,
      error: payload,
    });
    return;
  }

  // Handle malformed JSON request bodies from express.json()
  if (
    err instanceof SyntaxError &&
    "status" in err &&
    (err as unknown as { status?: unknown }).status === 400
  ) {
    res.status(400).json({
      success: false,
      error: {
        code: "INVALID_JSON",
        message: "Request body contains malformed JSON.",
      },
    });
    return;
  }

  // Handle Prisma known unique constraint violation without leaking schema internals
  if (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code: unknown }).code === "P2002"
  ) {
    res.status(409).json({
      success: false,
      error: {
        code: "DUPLICATE_RECORD",
        message: "A book with this unique identifier (such as ISBN) already exists.",
      },
    });
    return;
  }

  console.error("Unhandled backend error:", err instanceof Error ? err.message : "Unknown error");

  res.status(500).json({
    success: false,
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred while processing the request.",
    },
  });
}
