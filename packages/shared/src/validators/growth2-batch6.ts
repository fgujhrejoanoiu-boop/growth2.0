import { z } from "zod";

export const growth2Batch6FeatureIdSchema = z.enum([
  "R16-F26",
  "R16-F27",
  "R16-F28",
  "R16-F29",
  "R16-F30",
]);

export const growth2F26ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  fromAddress: z.string().email().max(254),
  toAddress: z.string().email().max(254),
  replyDomain: z.string().min(3).max(128),
  subject: z.string().min(1).max(200),
  bodyText: z.string().min(1).max(16384),
  mtaStsEnforced: z.boolean().optional(),
});

export const growth2F27ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  protocol: z.enum(["saml2", "oidc"]),
  issuerUrl: z.string().min(8).max(512),
  prevAuditHash: z.string().min(7).max(64),
  groups: z
    .array(
      z.object({
        groupId: z.string().min(1).max(128),
        role: z.enum(["admin", "engineer", "viewer"]),
        memberIds: z.array(z.string().min(1).max(128)).max(500),
      }),
    )
    .max(200),
});

export const growth2F28ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  queryText: z.string().min(1).max(1000),
  seedEntityIds: z.array(z.string().min(1).max(128)).min(1).max(50),
  maxHops: z.number().int().min(1).max(3).optional(),
  edges: z
    .array(
      z.object({
        source: z.string().min(1).max(128),
        target: z.string().min(1).max(128),
        relation: z.string().min(1).max(64),
        weight: z.number().positive().max(100),
      }),
    )
    .max(500),
});

export const growth2F29ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  locale: z.string().min(5).max(16),
  transcriptText: z.string().min(1).max(4096),
  codec: z.enum(["opus", "pcm16"]).optional(),
  vadSilenceMs: z.number().int().min(50).max(5000).optional(),
});

export const growth2F30ExecuteBodySchema = z.object({
  name: z.string().min(1).max(160),
  attachmentName: z.string().min(1).max(200),
  mimeType: z.enum(["application/pdf", "image/png", "image/jpeg"]),
  pages: z
    .array(
      z.object({
        pageNumber: z.number().int().positive(),
        confidence: z.number().min(0).max(1),
        extractedText: z.string().max(16384),
        wordBoxes: z
          .array(
            z.object({
              text: z.string().max(256),
              bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
            }),
          )
          .max(500),
      }),
    )
    .min(1)
    .max(100),
});
