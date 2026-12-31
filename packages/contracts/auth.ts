import { z } from "zod";
export const requestLink = z
  .object({ email: z.string().trim().email().max(254).toLowerCase() })
  .strict();
export const exchange = z
  .object({ idToken: z.string().min(10).max(8192) })
  .strict();
export const profile = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(2)
      .max(48)
      .regex(/^[\p{L}\p{M} .’-]+$/u),
    department: z.string().trim().max(60),
    year: z.number().int().min(1).max(8).nullable(),
    accepted: z.literal(true),
  })
  .strict();
