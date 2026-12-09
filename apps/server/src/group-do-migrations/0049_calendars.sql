CREATE TABLE `member_calendars` (
	`calendar_id` text NOT NULL,
	`cursor` integer NOT NULL,
	`data` text,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `calendar_id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `member_calendars_cursor` ON `member_calendars` (`cursor`);--> statement-breakpoint
ALTER TABLE `member_days` ADD `calendar_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `member_patterns` ADD `calendar_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `member_repeat_orders` ADD `calendar_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `members` ADD `shown_calendars` text;