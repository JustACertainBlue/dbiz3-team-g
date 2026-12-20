-- Booking cancellation refund lifecycle and policy agreement metadata.
-- Additive and nullable only; existing bookings remain valid with NULL refund_* / policy_agreed_* columns.
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS refund_status varchar(16),
  ADD COLUMN IF NOT EXISTS refund_percentage numeric(5,2),
  ADD COLUMN IF NOT EXISTS refund_amount numeric(18,2),
  ADD COLUMN IF NOT EXISTS refund_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS refund_sent_by uuid REFERENCES public.user_accounts(user_id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS refund_received_at timestamptz,
  ADD COLUMN IF NOT EXISTS refund_received_by uuid REFERENCES public.user_accounts(user_id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS policy_agreed_at timestamptz,
  ADD COLUMN IF NOT EXISTS policy_agreed_by uuid REFERENCES public.user_accounts(user_id) ON DELETE RESTRICT;

ALTER TABLE public.bookings
  ADD CONSTRAINT booking_refund_status_chk
    CHECK (refund_status IS NULL OR refund_status IN ('none', 'pending', 'sent', 'received')),
  ADD CONSTRAINT booking_refund_amount_chk
    CHECK (refund_amount IS NULL OR refund_amount >= 0);
