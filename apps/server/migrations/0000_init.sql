CREATE TABLE `mails` (
	`id` text PRIMARY KEY NOT NULL,
	`to` text NOT NULL,
	`subject` text NOT NULL,
	`text` text NOT NULL,
	`html` text DEFAULT '' NOT NULL,
	`attachments` text DEFAULT '[]' NOT NULL,
	`state` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_try_at` integer NOT NULL,
	`error` text,
	`created_at` integer NOT NULL,
	`sent_at` integer
);
--> statement-breakpoint
CREATE INDEX `mails_state` ON `mails` (`state`,`next_try_at`);--> statement-breakpoint
CREATE TABLE `fiscal_outages` (
	`id` text PRIMARY KEY NOT NULL,
	`adapter` text NOT NULL,
	`reason` text NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer
);
--> statement-breakpoint
CREATE TABLE `fiscal_records` (
	`id` text PRIMARY KEY NOT NULL,
	`adapter` text NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`order_id` text,
	`bill_id` text,
	`document_no` text,
	`process_type` text,
	`process_data` text,
	`signature` text,
	`request` text,
	`response` text,
	`error` text,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`business_date` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `fiscal_order` ON `fiscal_records` (`order_id`);--> statement-breakpoint
CREATE INDEX `fiscal_bill` ON `fiscal_records` (`bill_id`);--> statement-breakpoint
CREATE INDEX `fiscal_status` ON `fiscal_records` (`status`);--> statement-breakpoint
CREATE INDEX `fiscal_date` ON `fiscal_records` (`business_date`);--> statement-breakpoint
CREATE TABLE `print_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`printer_id` text NOT NULL,
	`original_printer_id` text NOT NULL,
	`kind` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`document` text NOT NULL,
	`state` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_try_at` integer NOT NULL,
	`error` text,
	`is_copy` integer DEFAULT false NOT NULL,
	`order_id` text,
	`created_at` integer NOT NULL,
	`sent_at` integer,
	FOREIGN KEY (`printer_id`) REFERENCES `printers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `print_dedupe` ON `print_jobs` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `print_state` ON `print_jobs` (`state`,`next_try_at`);--> statement-breakpoint
CREATE INDEX `print_created` ON `print_jobs` (`created_at`);--> statement-breakpoint
CREATE TABLE `printers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`width_dots` integer DEFAULT 576 NOT NULL,
	`mode` text DEFAULT 'raster' NOT NULL,
	`code_page_id` integer,
	`code_page` text,
	`cutter` integer DEFAULT true NOT NULL,
	`buzzer` integer DEFAULT false NOT NULL,
	`drawer` integer DEFAULT false NOT NULL,
	`reports_status` integer DEFAULT false NOT NULL,
	`fallback_id` text,
	`copies` integer DEFAULT 1 NOT NULL,
	`archived_at` integer
);
--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`endpoint` text PRIMARY KEY NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`user_id` text NOT NULL,
	`device_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`failed_at` integer
);
--> statement-breakpoint
CREATE TABLE `approvals` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`approver_id` text NOT NULL,
	`permission` text NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	FOREIGN KEY (`approver_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`mode` text NOT NULL,
	`token_hash` text NOT NULL,
	`station_id` text,
	`register_id` text,
	`created_at` integer NOT NULL,
	`last_seen_at` integer,
	`revoked_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `devices_tokenHash_unique` ON `devices` (`token_hash`);--> statement-breakpoint
CREATE TABLE `pairings` (
	`code_hash` text PRIMARY KEY NOT NULL,
	`mode` text NOT NULL,
	`name` text NOT NULL,
	`station_id` text,
	`created_by` text,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `roles` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text,
	`name` text NOT NULL,
	`permissions` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `roles_key_unique` ON `roles` (`key`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`device_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sessions_user` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `user_areas` (
	`user_id` text NOT NULL,
	`area_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `area_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`role_id` text NOT NULL,
	`pin_hash` text NOT NULL,
	`pin_length` integer DEFAULT 4 NOT NULL,
	`language` text,
	`active` integer DEFAULT true NOT NULL,
	`is_owner` integer DEFAULT false NOT NULL,
	`grants` text NOT NULL,
	`denies` text NOT NULL,
	`failed_pins` integer DEFAULT 0 NOT NULL,
	`locked_until` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `backup_targets` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`keep` integer DEFAULT 30 NOT NULL,
	`config` text NOT NULL,
	`secret` text DEFAULT '' NOT NULL,
	`last_ok_at` integer,
	`last_file` text,
	`error` text,
	`error_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bill_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`bill_id` text NOT NULL,
	`order_line_id` text,
	`refund_of_id` text,
	`product_id` text,
	`category_id` text,
	`name` text NOT NULL,
	`portion_name` text,
	`qty` integer NOT NULL,
	`unit_price` integer NOT NULL,
	`list` integer NOT NULL,
	`discount` integer NOT NULL,
	`comp` integer NOT NULL,
	`total` integer NOT NULL,
	`tax_shares` text NOT NULL,
	FOREIGN KEY (`bill_id`) REFERENCES `bills`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `bill_lines_bill` ON `bill_lines` (`bill_id`,`product_id`,`portion_name`,`category_id`,`qty`,`list`,`discount`,`comp`,`total`,`tax_shares`);--> statement-breakpoint
CREATE INDEX `bill_lines_product` ON `bill_lines` (`product_id`);--> statement-breakpoint
CREATE INDEX `bill_lines_cut` ON `bill_lines` (`bill_id`,`name`,`portion_name`,`qty`,`discount`,`comp`,`order_line_id`) WHERE discount > 0 or comp > 0;--> statement-breakpoint
CREATE TABLE `bills` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`number` integer NOT NULL,
	`business_date` text NOT NULL,
	`status` text NOT NULL,
	`kind` text DEFAULT 'sale' NOT NULL,
	`refund_of_id` text,
	`subtotal` integer NOT NULL,
	`discount` integer NOT NULL,
	`comps` integer NOT NULL,
	`total` integer NOT NULL,
	`paid` integer DEFAULT 0 NOT NULL,
	`tips` integer DEFAULT 0 NOT NULL,
	`taxes` text NOT NULL,
	`guest_count` integer DEFAULT 0 NOT NULL,
	`customer_id` text,
	`user_id` text,
	`waiter_id` text,
	`register_id` text,
	`session_id` text,
	`created_at` integer NOT NULL,
	`closed_at` integer,
	`reason` text DEFAULT '' NOT NULL,
	`training` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `bills_order` ON `bills` (`order_id`,`guest_count`);--> statement-breakpoint
CREATE INDEX `bills_date` ON `bills` (`business_date`,`training`,`closed_at`,`kind`,`order_id`,`waiter_id`,`subtotal`,`discount`,`comps`,`total`,`guest_count`,`tips`,`taxes`,`id`,`number`);--> statement-breakpoint
CREATE INDEX `bills_session` ON `bills` (`session_id`);--> statement-breakpoint
CREATE TABLE `payment_methods` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`opens_drawer` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payment_methods_key_unique` ON `payment_methods` (`key`);--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`bill_id` text NOT NULL,
	`method_id` text NOT NULL,
	`kind` text NOT NULL,
	`method_name` text NOT NULL,
	`amount` integer NOT NULL,
	`tendered` integer,
	`change` integer DEFAULT 0 NOT NULL,
	`tip` integer DEFAULT 0 NOT NULL,
	`tip_for` text DEFAULT 'staff' NOT NULL,
	`user_id` text,
	`session_id` text,
	`business_date` text NOT NULL,
	`at` integer NOT NULL,
	`reference` text,
	`courier_id` text,
	FOREIGN KEY (`bill_id`) REFERENCES `bills`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `payments_bill` ON `payments` (`bill_id`);--> statement-breakpoint
CREATE INDEX `payments_date` ON `payments` (`business_date`,`kind`,`method_id`,`method_name`,`amount`,`tip`,`user_id`,`bill_id`,`reference`);--> statement-breakpoint
CREATE INDEX `payments_session` ON `payments` (`session_id`);--> statement-breakpoint
CREATE INDEX `payments_courier` ON `payments` (`courier_id`);--> statement-breakpoint
CREATE TABLE `cash_movements` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`category` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`user_id` text,
	`at` integer NOT NULL,
	`business_date` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `cash_sessions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `movements_session` ON `cash_movements` (`session_id`);--> statement-breakpoint
CREATE INDEX `movements_date` ON `cash_movements` (`business_date`);--> statement-breakpoint
CREATE TABLE `cash_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`register_id` text NOT NULL,
	`opened_by` text NOT NULL,
	`opened_at` integer NOT NULL,
	`opening_float` integer NOT NULL,
	`closed_by` text,
	`closed_at` integer,
	`expected` integer,
	`counted` integer,
	`count_detail` text,
	`note` text DEFAULT '' NOT NULL,
	`business_date` text NOT NULL,
	`closure_id` text,
	FOREIGN KEY (`register_id`) REFERENCES `registers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sessions_open` ON `cash_sessions` (`closed_at`,`register_id`);--> statement-breakpoint
CREATE TABLE `day_closures` (
	`id` text PRIMARY KEY NOT NULL,
	`z_number` integer NOT NULL,
	`business_date` text NOT NULL,
	`from_at` integer NOT NULL,
	`to_at` integer NOT NULL,
	`summary` text NOT NULL,
	`closed_by` text,
	`created_at` integer NOT NULL,
	`training` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `day_closures_zNumber_unique` ON `day_closures` (`z_number`);--> statement-breakpoint
CREATE TABLE `registers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`receipt_printer_id` text,
	`sort` integer DEFAULT 0 NOT NULL,
	`archived_at` integer
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`icon` text,
	`image_id` text,
	`station_id` text,
	`translations` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`show_on_qr` integer DEFAULT true NOT NULL,
	`from_min` integer,
	`to_min` integer,
	`archived_at` integer,
	FOREIGN KEY (`station_id`) REFERENCES `stations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `layouts` (
	`surface` text PRIMARY KEY NOT NULL,
	`pages` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `modifier_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`translations` text NOT NULL,
	`min` integer DEFAULT 0 NOT NULL,
	`max` integer DEFAULT 1 NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`archived_at` integer
);
--> statement-breakpoint
CREATE TABLE `modifiers` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`name` text NOT NULL,
	`translations` text NOT NULL,
	`price` integer DEFAULT 0 NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`archived_at` integer,
	FOREIGN KEY (`group_id`) REFERENCES `modifier_groups`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `modifiers_group` ON `modifiers` (`group_id`);--> statement-breakpoint
CREATE TABLE `note_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`category_id` text,
	`sort` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `portions` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`name` text NOT NULL,
	`price` integer NOT NULL,
	`takeaway_price` integer,
	`delivery_price` integer,
	`factor` integer DEFAULT 1000 NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`archived_at` integer,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `portions_product` ON `portions` (`product_id`);--> statement-breakpoint
CREATE TABLE `product_modifier_groups` (
	`product_id` text NOT NULL,
	`group_id` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`product_id`, `group_id`),
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`group_id`) REFERENCES `modifier_groups`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text NOT NULL,
	`name` text NOT NULL,
	`short_name` text,
	`description` text DEFAULT '' NOT NULL,
	`translations` text NOT NULL,
	`image_id` text,
	`color` text,
	`barcode` text,
	`tax_class` text NOT NULL,
	`tax_split` text,
	`station_id` text,
	`allergens` text NOT NULL,
	`tags` text NOT NULL,
	`calories` integer,
	`prep_minutes` integer,
	`default_course` integer,
	`sold_out` integer DEFAULT false NOT NULL,
	`show_on_qr` integer DEFAULT true NOT NULL,
	`featured` integer DEFAULT false NOT NULL,
	`open_price` integer DEFAULT false NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`archived_at` integer,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`station_id`) REFERENCES `stations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `products_category` ON `products` (`category_id`);--> statement-breakpoint
CREATE INDEX `products_barcode` ON `products` (`barcode`);--> statement-breakpoint
CREATE TABLE `stations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`printer_id` text,
	`show_on_screen` integer DEFAULT true NOT NULL,
	`warn_after_min` integer DEFAULT 10 NOT NULL,
	`late_after_min` integer DEFAULT 20 NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`archived_at` integer
);
--> statement-breakpoint
CREATE TABLE `calls` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`external_id` text,
	`line` text DEFAULT '' NOT NULL,
	`number` text,
	`normalized` text,
	`name` text,
	`customer_id` text,
	`status` text DEFAULT 'ringing' NOT NULL,
	`at` integer NOT NULL,
	`handled_at` integer,
	`handled_by` text,
	`order_id` text
);
--> statement-breakpoint
CREATE INDEX `calls_at` ON `calls` (`at`);--> statement-breakpoint
CREATE INDEX `calls_external` ON `calls` (`source`,`external_id`);--> statement-breakpoint
CREATE INDEX `calls_number` ON `calls` (`normalized`,`at`);--> statement-breakpoint
CREATE TABLE `customer_addresses` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text NOT NULL,
	`label` text NOT NULL,
	`text` text NOT NULL,
	`district` text DEFAULT '' NOT NULL,
	`directions` text DEFAULT '' NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `addresses_customer` ON `customer_addresses` (`customer_id`);--> statement-breakpoint
CREATE TABLE `customer_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`bill_id` text,
	`method_id` text,
	`session_id` text,
	`note` text DEFAULT '' NOT NULL,
	`user_id` text,
	`at` integer NOT NULL,
	`business_date` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ledger_customer` ON `customer_ledger` (`customer_id`,`at`);--> statement-breakpoint
CREATE INDEX `ledger_session` ON `customer_ledger` (`session_id`);--> statement-breakpoint
CREATE TABLE `customer_phones` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text NOT NULL,
	`raw` text NOT NULL,
	`normalized` text NOT NULL,
	`last10` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `phones_normalized` ON `customer_phones` (`normalized`);--> statement-breakpoint
CREATE INDEX `phones_last10` ON `customer_phones` (`last10`);--> statement-breakpoint
CREATE INDEX `phones_customer` ON `customer_phones` (`customer_id`);--> statement-breakpoint
CREATE TABLE `customers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`company` text DEFAULT '' NOT NULL,
	`tax_number` text DEFAULT '' NOT NULL,
	`tax_office` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`credit_limit` integer,
	`discount_bp` integer DEFAULT 0 NOT NULL,
	`marketing_consent_at` integer,
	`blocked` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`last_order_at` integer,
	`erased_at` integer
);
--> statement-breakpoint
CREATE INDEX `customers_name` ON `customers` (`name`);--> statement-breakpoint
CREATE TABLE `courier_settlements` (
	`id` text PRIMARY KEY NOT NULL,
	`courier_id` text NOT NULL,
	`expected` integer NOT NULL,
	`received` integer NOT NULL,
	`session_id` text,
	`user_id` text,
	`note` text DEFAULT '' NOT NULL,
	`at` integer NOT NULL,
	`business_date` text NOT NULL,
	FOREIGN KEY (`courier_id`) REFERENCES `couriers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `couriers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`user_id` text,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `deliveries` (
	`order_id` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`customer_name` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`district` text DEFAULT '' NOT NULL,
	`directions` text DEFAULT '' NOT NULL,
	`courier_id` text,
	`platform` text DEFAULT '' NOT NULL,
	`platform_ref` text DEFAULT '' NOT NULL,
	`expected_method_id` text,
	`fee` integer DEFAULT 0 NOT NULL,
	`fee_line_id` text,
	`promised_at` integer,
	`assigned_at` integer,
	`left_at` integer,
	`delivered_at` integer,
	`return_reason` text DEFAULT '' NOT NULL,
	`settlement_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`courier_id`) REFERENCES `couriers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `deliveries_status` ON `deliveries` (`status`);--> statement-breakpoint
CREATE INDEX `deliveries_courier` ON `deliveries` (`courier_id`,`settlement_id`);--> statement-breakpoint
CREATE TABLE `areas` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`width` integer DEFAULT 1200 NOT NULL,
	`height` integer DEFAULT 720 NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`archived_at` integer
);
--> statement-breakpoint
CREATE TABLE `decor` (
	`id` text PRIMARY KEY NOT NULL,
	`area_id` text NOT NULL,
	`kind` text NOT NULL,
	`label` text,
	`x` integer NOT NULL,
	`y` integer NOT NULL,
	`w` integer NOT NULL,
	`h` integer NOT NULL,
	`rotation` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`area_id`) REFERENCES `areas`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `tables` (
	`id` text PRIMARY KEY NOT NULL,
	`area_id` text NOT NULL,
	`name` text NOT NULL,
	`seats` integer DEFAULT 4 NOT NULL,
	`shape` text DEFAULT 'square' NOT NULL,
	`x` integer NOT NULL,
	`y` integer NOT NULL,
	`w` integer NOT NULL,
	`h` integer NOT NULL,
	`rotation` integer DEFAULT 0 NOT NULL,
	`joined_to_id` text,
	`qr_token` text NOT NULL,
	`archived_at` integer,
	FOREIGN KEY (`area_id`) REFERENCES `areas`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tables_qrToken_unique` ON `tables` (`qr_token`);--> statement-breakpoint
CREATE INDEX `tables_area` ON `tables` (`area_id`);--> statement-breakpoint
CREATE TABLE `guest_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`table_id` text NOT NULL,
	`guest_token` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`lines` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`order_id` text,
	`created_at` integer NOT NULL,
	`decided_at` integer,
	`decided_by` text,
	`reject_reason` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `guest_orders_status` ON `guest_orders` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `guest_orders_guest` ON `guest_orders` (`guest_token`);--> statement-breakpoint
CREATE TABLE `service_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`table_id` text NOT NULL,
	`kind` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`answered_at` integer,
	`answered_by` text
);
--> statement-breakpoint
CREATE INDEX `service_calls_open` ON `service_calls` (`answered_at`,`created_at`);--> statement-breakpoint
CREATE TABLE `kitchen_tickets` (
	`id` text PRIMARY KEY NOT NULL,
	`number` integer NOT NULL,
	`business_date` text NOT NULL,
	`order_id` text NOT NULL,
	`station_id` text NOT NULL,
	`kind` text DEFAULT 'order' NOT NULL,
	`course` integer DEFAULT 1 NOT NULL,
	`status` text NOT NULL,
	`title` text NOT NULL,
	`subtitle` text DEFAULT '' NOT NULL,
	`items` text NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`fired_at` integer,
	`ready_at` integer,
	`served_at` integer
);
--> statement-breakpoint
CREATE INDEX `tickets_status` ON `kitchen_tickets` (`status`,`station_id`);--> statement-breakpoint
CREATE INDEX `tickets_order` ON `kitchen_tickets` (`order_id`);--> statement-breakpoint
CREATE INDEX `tickets_date` ON `kitchen_tickets` (`business_date`);--> statement-breakpoint
CREATE TABLE `line_events` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`line_id` text NOT NULL,
	`kind` text NOT NULL,
	`qty` integer NOT NULL,
	`amount` integer NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`user_id` text,
	`approver_id` text,
	`at` integer NOT NULL,
	`business_date` text NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`line_id`) REFERENCES `order_lines`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `line_events_date` ON `line_events` (`business_date`,`kind`);--> statement-breakpoint
CREATE INDEX `line_events_order` ON `line_events` (`order_id`,`kind`,`line_id`,`at`);--> statement-breakpoint
CREATE TABLE `order_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`product_id` text,
	`portion_id` text,
	`category_id` text,
	`station_id` text,
	`name` text NOT NULL,
	`portion_name` text,
	`portion_factor` integer DEFAULT 1000 NOT NULL,
	`unit_price` integer NOT NULL,
	`list_price` integer,
	`qty` integer NOT NULL,
	`voided_qty` integer DEFAULT 0 NOT NULL,
	`billed_qty` integer DEFAULT 0 NOT NULL,
	`comped` integer DEFAULT false NOT NULL,
	`discount` integer DEFAULT 0 NOT NULL,
	`modifiers` text NOT NULL,
	`tax_shares` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`course` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`kitchen` text,
	`sent_at` integer,
	`created_by` text,
	`created_at` integer NOT NULL,
	`origin_order_id` text,
	`split_from_id` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `lines_order` ON `order_lines` (`order_id`);--> statement-breakpoint
CREATE INDEX `lines_product` ON `order_lines` (`product_id`);--> statement-breakpoint
CREATE INDEX `lines_promo` ON `order_lines` (`order_id`,`list_price`,`unit_price`,`billed_qty`,`comped`) WHERE list_price is not null;--> statement-breakpoint
CREATE INDEX `lines_modified` ON `order_lines` (`order_id`,`product_id`,`category_id`,`portion_name`,`portion_factor`,`billed_qty`,`modifiers`) WHERE modifiers <> '[]';--> statement-breakpoint
CREATE INDEX `lines_split` ON `order_lines` (`split_from_id`) WHERE split_from_id is not null;--> statement-breakpoint
CREATE INDEX `lines_adjusted` ON `order_lines` (`id`,`split_from_id`,`discount`,`qty`,`voided_qty`) WHERE split_from_id is not null or discount <> 0;--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`number` integer NOT NULL,
	`business_date` text NOT NULL,
	`type` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`source` text DEFAULT 'staff' NOT NULL,
	`table_id` text,
	`table_name` text,
	`customer_id` text,
	`waiter_id` text,
	`guests` integer DEFAULT 0 NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`discount` text,
	`discount_reason` text,
	`merged_into_id` text,
	`bill_requested_at` integer,
	`opened_at` integer NOT NULL,
	`closed_at` integer,
	`version` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `orders_open` ON `orders` (`status`,`table_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `orders_one_open_per_table` ON `orders` (`table_id`) WHERE status = 'open' and table_id is not null;--> statement-breakpoint
CREATE INDEX `orders_date` ON `orders` (`business_date`,`status`);--> statement-breakpoint
CREATE INDEX `orders_customer` ON `orders` (`customer_id`);--> statement-breakpoint
CREATE INDEX `orders_discounted` ON `orders` (`id`) WHERE discount is not null;--> statement-breakpoint
CREATE TABLE `reservation_tables` (
	`reservation_id` text NOT NULL,
	`table_id` text NOT NULL,
	PRIMARY KEY(`reservation_id`, `table_id`),
	FOREIGN KEY (`reservation_id`) REFERENCES `reservations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `reservation_tables_table` ON `reservation_tables` (`table_id`);--> statement-breakpoint
CREATE TABLE `reservations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`normalized` text DEFAULT '' NOT NULL,
	`customer_id` text,
	`guests` integer NOT NULL,
	`start_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	`status` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`source` text DEFAULT 'staff' NOT NULL,
	`order_id` text,
	`seated_at` integer,
	`seated_by` text,
	`cancel_reason` text DEFAULT '' NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `reservations_start` ON `reservations` (`start_at`,`status`);--> statement-breakpoint
CREATE INDEX `reservations_order` ON `reservations` (`order_id`);--> statement-breakpoint
CREATE INDEX `reservations_phone` ON `reservations` (`normalized`);--> statement-breakpoint
CREATE TABLE `waitlist` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`guests` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`quoted_minutes` integer,
	`status` text DEFAULT 'waiting' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rule_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`rule_id` text NOT NULL,
	`ref` text NOT NULL,
	`at` integer NOT NULL,
	`message` text NOT NULL,
	`error` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rule_runs_once` ON `rule_runs` (`rule_id`,`ref`);--> statement-breakpoint
CREATE INDEX `rule_runs_at` ON `rule_runs` (`at`);--> statement-breakpoint
CREATE TABLE `rules` (
	`id` text PRIMARY KEY NOT NULL,
	`trigger` text NOT NULL,
	`action` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`when` text NOT NULL,
	`how` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ingredients` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`unit` text NOT NULL,
	`group` text DEFAULT '' NOT NULL,
	`cost_per_thousand` integer DEFAULT 0 NOT NULL,
	`min_level` integer DEFAULT 0 NOT NULL,
	`pack_name` text DEFAULT '' NOT NULL,
	`pack_size` integer,
	`archived_at` integer
);
--> statement-breakpoint
CREATE TABLE `recipe_items` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_kind` text NOT NULL,
	`owner_id` text NOT NULL,
	`ingredient_id` text NOT NULL,
	`qty` integer NOT NULL,
	`waste_bp` integer DEFAULT 0 NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `recipe_owner` ON `recipe_items` (`owner_kind`,`owner_id`);--> statement-breakpoint
CREATE INDEX `recipe_ingredient` ON `recipe_items` (`ingredient_id`);--> statement-breakpoint
CREATE TABLE `stock_document_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text NOT NULL,
	`ingredient_id` text NOT NULL,
	`qty` integer NOT NULL,
	`expected` integer,
	`cost` integer DEFAULT 0 NOT NULL,
	`previous_cost` integer,
	`sort` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `stock_documents`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `stock_document_lines_doc` ON `stock_document_lines` (`document_id`);--> statement-breakpoint
CREATE INDEX `stock_document_lines_ingredient` ON `stock_document_lines` (`ingredient_id`);--> statement-breakpoint
CREATE TABLE `stock_documents` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`number` integer NOT NULL,
	`supplier_id` text,
	`warehouse_id` text NOT NULL,
	`target_warehouse_id` text,
	`invoice_no` text DEFAULT '' NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`total` integer DEFAULT 0 NOT NULL,
	`reverses_id` text,
	`reversed_by_id` text,
	`user_id` text,
	`at` integer NOT NULL,
	`business_date` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `stock_documents_date` ON `stock_documents` (`business_date`,`kind`);--> statement-breakpoint
CREATE INDEX `stock_documents_at` ON `stock_documents` (`at`);--> statement-breakpoint
CREATE TABLE `stock_levels` (
	`ingredient_id` text NOT NULL,
	`warehouse_id` text NOT NULL,
	`qty` integer NOT NULL,
	PRIMARY KEY(`ingredient_id`, `warehouse_id`),
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `stock_movements` (
	`id` text PRIMARY KEY NOT NULL,
	`ingredient_id` text NOT NULL,
	`warehouse_id` text NOT NULL,
	`kind` text NOT NULL,
	`qty` integer NOT NULL,
	`cost` integer DEFAULT 0 NOT NULL,
	`units` integer,
	`event_key` text NOT NULL,
	`document_id` text,
	`reason` text DEFAULT '' NOT NULL,
	`user_id` text,
	`at` integer NOT NULL,
	`business_date` text NOT NULL,
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stock_event` ON `stock_movements` (`event_key`);--> statement-breakpoint
CREATE INDEX `stock_ingredient` ON `stock_movements` (`ingredient_id`,`at`);--> statement-breakpoint
CREATE INDEX `stock_date` ON `stock_movements` (`business_date`,`kind`,`ingredient_id`,`qty`,`cost`,`at`);--> statement-breakpoint
CREATE TABLE `suppliers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`archived_at` integer
);
--> statement-breakpoint
CREATE TABLE `warehouses` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`archived_at` integer
);
--> statement-breakpoint
CREATE TABLE `audit_log` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer NOT NULL,
	`business_date` text NOT NULL,
	`user_id` text,
	`user_name` text,
	`approver_id` text,
	`approver_name` text,
	`device_id` text,
	`action` text NOT NULL,
	`entity` text NOT NULL,
	`entity_id` text,
	`details` text
);
--> statement-breakpoint
CREATE INDEX `audit_entity` ON `audit_log` (`entity`,`entity_id`);--> statement-breakpoint
CREATE INDEX `audit_date` ON `audit_log` (`business_date`,`action`);--> statement-breakpoint
CREATE TABLE `counters` (
	`key` text PRIMARY KEY NOT NULL,
	`value` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `files` (
	`id` text PRIMARY KEY NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `idempotency` (
	`key` text PRIMARY KEY NOT NULL,
	`route` text NOT NULL,
	`response` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idempotency_created` ON `idempotency` (`created_at`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
