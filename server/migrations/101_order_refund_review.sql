-- NULL is a normal service request, including all tickets created before this migration.
-- Receipt refund_state tracks WeChat execution only, never an unapproved request.
ALTER TABLE h5_order_support
  ADD COLUMN refund_review ENUM('pending','approved','rejected') NULL,
  ADD COLUMN refund_reason VARCHAR(400) NULL,
  ADD INDEX refund_queue (refund_review,created_at);
