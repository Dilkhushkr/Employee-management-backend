import { Request, Response, NextFunction } from "express";

// friendly messages for unique-index clashes, keyed by the field that clashed
const duplicateMessages: Record<string, string> = {
  phone: "This phone number is already used in your company",
  email: "This email is already registered",
  loginCode: "Could not generate a unique login code, please try again",
  name: "This name is already used in your company",
};

// catch-all error handler — always answer with JSON, never Express's HTML error page.
// Must be registered AFTER all routes.
export const errorHandler = (err: any, req: Request, res: Response, next: NextFunction) => {
  // MongoDB duplicate key (unique index) → 409 Conflict
  if (err?.code === 11000) {
    const fields = Object.keys(err.keyValue || {});
    const field = fields.find((f) => duplicateMessages[f]);
    return res.status(409).json({
      message: field ? duplicateMessages[field] : `Duplicate value for: ${fields.join(", ")}`,
    });
  }

  // bad JSON body sent by the client
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ message: "Invalid JSON body" });
  }

  console.error(err);
  res.status(500).json({ message: "Something went wrong" });
};
