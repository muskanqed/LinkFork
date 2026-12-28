const { z } = require("zod");
const { PAID_PLANS, BILLING_INTERVALS } = require("./billing.config");

const createCheckoutSchema = z
  .object({
    plan: z.enum(PAID_PLANS, {
      message: "Plan must be PRO or BUSINESS",
    }),
    billingInterval: z.enum(
      [BILLING_INTERVALS.MONTHLY, BILLING_INTERVALS.ANNUAL],
      {
        message: "Billing interval must be MONTHLY or ANNUAL",
      }
    ),
  })
  .strict();

const activateDevSubscriptionSchema = z
  .object({
    plan: z.enum(PAID_PLANS, {
      message: "Plan must be PRO or BUSINESS",
    }),
    billingInterval: z.enum(
      [BILLING_INTERVALS.MONTHLY, BILLING_INTERVALS.ANNUAL],
      {
        message: "Billing interval must be MONTHLY or ANNUAL",
      }
    ),
  })
  .strict();

const cancelSubscriptionSchema = z
  .object({
    immediate: z.boolean().optional().default(false),
  })
  .strict();

const subscriptionHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce
    .number()
    .int()
    .refine((value) => [10, 25, 50].includes(value), {
      message: "Limit must be 10, 25, or 50",
    })
    .default(10),
});

module.exports = {
  createCheckoutSchema,
  activateDevSubscriptionSchema,
  cancelSubscriptionSchema,
  subscriptionHistoryQuerySchema,
};
