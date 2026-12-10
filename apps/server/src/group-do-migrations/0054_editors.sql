CREATE TABLE `member_pattern_orders` (
	`calendar_id` text NOT NULL,
	`cursor` integer NOT NULL,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL,
	`ids` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `calendar_id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `member_pattern_orders_cursor` ON `member_pattern_orders` (`cursor`);--> statement-breakpoint
ALTER TABLE `shift_change_before` ADD `edited_by` text;