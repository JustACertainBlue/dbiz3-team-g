import { z } from 'zod'
import { imageMetadataError } from './experience-images'
import { DESCRIPTION_MAX, DESCRIPTION_MIN } from './experience-errors'

/** T009 – Zod validation schemas for PRF module */

export const AgencyProfilePatchSchema = z.object({
  company_name: z.string().min(1).max(255).optional(),
  company_type: z.enum(['Tour Operator', 'Travel Agency', 'TMC', 'DMC']).optional(),
  contact_person_name: z.string().min(1).max(100).optional(),
  phone_number: z.string().regex(/^[0-9+() -]{8,20}$/).optional(),
  business_email: z.string().email().optional(),
  tax_id: z.string().regex(/^[0-9]{10,13}$/).optional(),
  street: z.string().max(255).optional(),
  ward: z.string().max(100).optional(),
  district: z.string().max(100).optional(),
  city_province: z.string().max(100).optional(),
  team_size: z.number().int().positive().optional(),
  tour_types: z.array(z.string()).optional(),
  description: z.string().max(2000).optional(),
})

export const ProviderProfilePatchSchema = z.object({
  certificate_file_id: z.string().uuid().optional(),
  profile_images: z.array(z.object({ file_id:z.string().uuid(),category:z.enum(['Activity','Space','Product']) })).optional(),
  business_name: z.string().min(1).max(255).optional(),
  craft_type: z.string().min(1).max(100).optional(),
  business_registration: z.string().max(100).optional(),
  artisan_names: z.array(z.string()).optional(),
  location_address: z.string().max(500).optional(),
  general_description: z.string().max(3000).optional(),
  // Public, non-versioned workshop facts on provider_profiles (migration 20261118120000): saved at once, no UBND review.
  parking_note: z.string().max(500).optional(),
  // H11 "Thông tin thêm": the shape only; the rules (names, 10 rows, lengths, duplicates) are checked by extra-info.ts with the wording of the form.
  extra_info: z.array(z.object({ label: z.string(), value: z.string() })).max(50).optional(),
  craft_name: z.string().max(200).optional(),
  // H15 "Câu hỏi thường gặp": the shape only; the rules (10 rows, lengths, duplicates) are checked by faq.ts with the wording of the form.
  faq: z.array(z.object({ q: z.string(), a: z.string() })).max(50).optional(),
  founded_year: z.number().int().min(1000).max(2100).nullable().optional(),
  // provider_profiles.highlights (Xưởng D2): up to 4 {title, sub}; null or [] clears them and the page computes them again.
  highlights: z.array(z.object({ title: z.string().trim().min(1).max(80), sub: z.string().trim().max(160).optional() })).max(4).nullable().optional(),
  // experiences.show_on_profile (Xưởng D2): hides an experience on the workshop page (screens 24, 30) only.
  experience_visibility: z.array(z.object({ experience_id: z.string().min(1), show_on_profile: z.boolean() })).max(200).optional(),
  phone_number: z.string().regex(/^[0-9+() -]{8,20}$/).optional(),
  business_email: z.string().email().optional(),
  operating_hours: z
    .array(
      z.object({
        weekday: z.number().int().min(1).max(7), // ISO 8601 (spec-BKG #28; data/schema.sql operating_weekday_chk)
        local_start: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
        local_end: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
        is_closed: z.boolean().default(false),
      }),
    )
    .optional(),
  booking_conditions: z
    .object({
      cancellation_notice_hours: z.number().int().nonnegative().optional(),
      deposit_percentage: z.number().min(0).max(100).optional(),
    }).passthrough()
    .optional(),
})

// Slice B: a new image (upload) carries its metadata (BR-008); categories are the data/ values (Q4).
export const CancellationPolicySchema = z.object({ rules:z.array(z.object({threshold_hours:z.number().int().nonnegative(),fee_percentage:z.number().min(0).max(100)})).optional(),notes:z.string().optional(),before_hours:z.number().nonnegative().optional(),refund_percent:z.number().min(0).max(100).optional() }).passthrough()
export const ExperienceImageSchema = z.object({
  url: z.string().refine(value => /^\/api\/prf\/media\/[0-9a-f-]{36}$/i.test(value) || z.string().url().safeParse(value).success,'Invalid image URL'),
  file_name: z.string().min(1).max(255).optional(),
  category: z.enum(['Activity', 'Space', 'Product']),
  media_type: z.string(),
  file_size_bytes: z.number(),
  width_px: z.number(),
  height_px: z.number(),
  caption: z.string().max(255).optional(),
}).superRefine((image, ctx) => {
  const error = imageMetadataError(image)
  if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, message: error })
})

/** On update an existing image is kept by its stored file id (BR-015). */
export const KeptImageSchema = z.object({ file_id: z.string().min(1), category: z.enum(['Activity', 'Space', 'Product']).optional() }) // category: the photo moves to that group (H3)

// spec-PRF FR-006 §5.1 / §10 Q19 (#88): the only Experience categories; PostgreSQL experience_category_chk matches.
// H4: one or more of them (`categories`) + an optional "Khác" text (`category_other`); the old single `category` is still accepted
// and means `categories: [category]`. The rules (at least one, no duplicates, "Khác" not blank, at most 60) live in
// experience-categories.ts checkCategoryInput, called by the service; the schema only fixes the shape.
import { EXPERIENCE_CATEGORIES, INVALID_CATEGORY_MESSAGE } from './experience-categories'
export { EXPERIENCE_CATEGORIES, INVALID_CATEGORY_MESSAGE }

export const ExperienceCreateSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().min(DESCRIPTION_MIN).max(DESCRIPTION_MAX),
  category: z.enum(EXPERIENCE_CATEGORIES, { errorMap: () => ({ message: INVALID_CATEGORY_MESSAGE }) }).optional(),
  categories: z.array(z.string()).optional(),
  category_other: z.string().nullable().optional(),
  duration_minutes: z.number().int().positive(),
  price_per_person: z.number().positive(),
  max_participants: z.number().int().positive(),
  notice_period_hours: z.number().int().nonnegative(),
  experience_location_address: z.string().max(500).optional(),
  cancellation_policy: CancellationPolicySchema.optional(),
  group_discounts: z.array(z.object({ pax_threshold: z.number().int().positive(), discount_percentage: z.number().min(0).max(100) })).optional(),
  special_rates: z.array(z.object({ pax_threshold: z.number().int().positive(), discount_percentage: z.number().min(0).max(100) })).optional(),
  images: z.array(ExperienceImageSchema).min(3),
})

export const ExperienceUpdateSchema = ExperienceCreateSchema.partial().extend({
  images: z.array(z.union([KeptImageSchema, ExperienceImageSchema])).optional(),
})

export const VerifyProviderSchema = z.object({
  decision: z.enum(['Approve', 'Request Revision']),
  revision_comments: z.string().max(1000).optional(),
}).refine(
  data => (data.decision === 'Request Revision' ? Boolean(data.revision_comments && data.revision_comments.trim().length > 0) : true),
  { message: 'revision_comments are required when decision is Request Revision', path: ['revision_comments'] },
)

export const AIDescriptionSchema = z.object({
  original_description: z.string().min(10).max(3000),
  craft_type: z.string().min(1).max(100),
  target_audience: z.enum(['international', 'family', 'student', 'general']).default('general'),
  language: z.enum(['vi', 'en']).default('vi'),
})
