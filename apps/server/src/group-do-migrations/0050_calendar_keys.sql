PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_member_days` (
	`calendar_id` text DEFAULT '' NOT NULL,
	`cursor` integer NOT NULL,
	`date` text NOT NULL,
	`field` integer NOT NULL,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL,
	`user_id` text NOT NULL,
	`value` text,
	PRIMARY KEY(`user_id`, `calendar_id`, `date`, `field`)
);
--> statement-breakpoint
INSERT INTO `__new_member_days`("calendar_id", "cursor", "date", "field", "hlc_counter", "hlc_device", "hlc_ms", "user_id", "value") SELECT "calendar_id", "cursor", "date", "field", "hlc_counter", "hlc_device", "hlc_ms", "user_id", "value" FROM `member_days`;--> statement-breakpoint
DROP TABLE `member_days`;--> statement-breakpoint
ALTER TABLE `__new_member_days` RENAME TO `member_days`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `member_days_cursor` ON `member_days` (`cursor`);--> statement-breakpoint
CREATE TABLE `__new_member_patterns` (
	`calendar_id` text DEFAULT '' NOT NULL,
	`cursor` integer NOT NULL,
	`data` text,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL,
	`pattern_id` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `calendar_id`, `pattern_id`)
);
--> statement-breakpoint
INSERT INTO `__new_member_patterns`("calendar_id", "cursor", "data", "hlc_counter", "hlc_device", "hlc_ms", "pattern_id", "user_id") SELECT "calendar_id", "cursor", "data", "hlc_counter", "hlc_device", "hlc_ms", "pattern_id", "user_id" FROM `member_patterns`;--> statement-breakpoint
DROP TABLE `member_patterns`;--> statement-breakpoint
ALTER TABLE `__new_member_patterns` RENAME TO `member_patterns`;--> statement-breakpoint
CREATE UNIQUE INDEX `member_patterns_cursor` ON `member_patterns` (`cursor`);--> statement-breakpoint
CREATE TABLE `__new_member_repeat_orders` (
	`calendar_id` text DEFAULT '' NOT NULL,
	`cursor` integer NOT NULL,
	`data` text NOT NULL,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `calendar_id`)
);
--> statement-breakpoint
INSERT INTO `__new_member_repeat_orders`("calendar_id", "cursor", "data", "hlc_counter", "hlc_device", "hlc_ms", "user_id") SELECT "calendar_id", "cursor", "data", "hlc_counter", "hlc_device", "hlc_ms", "user_id" FROM `member_repeat_orders`;--> statement-breakpoint
DROP TABLE `member_repeat_orders`;--> statement-breakpoint
ALTER TABLE `__new_member_repeat_orders` RENAME TO `member_repeat_orders`;--> statement-breakpoint
CREATE UNIQUE INDEX `member_repeat_orders_cursor` ON `member_repeat_orders` (`cursor`);