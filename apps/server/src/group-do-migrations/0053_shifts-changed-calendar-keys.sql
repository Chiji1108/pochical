PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_shift_change_before` (
	`calendar_id` text DEFAULT '' NOT NULL,
	`date` text NOT NULL,
	`pattern` text,
	`pattern_data` text,
	`pushed_at` integer NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `calendar_id`, `date`)
);
--> statement-breakpoint
INSERT INTO `__new_shift_change_before`("calendar_id", "date", "pattern", "pattern_data", "pushed_at", "user_id") SELECT "calendar_id", "date", "pattern", "pattern_data", "pushed_at", "user_id" FROM `shift_change_before`;--> statement-breakpoint
DROP TABLE `shift_change_before`;--> statement-breakpoint
ALTER TABLE `__new_shift_change_before` RENAME TO `shift_change_before`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `__new_shift_change_before_patterns` (
	`calendar_id` text DEFAULT '' NOT NULL,
	`data` text,
	`pattern_id` text NOT NULL,
	`pushed_at` integer NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `calendar_id`, `pattern_id`)
);
--> statement-breakpoint
INSERT INTO `__new_shift_change_before_patterns`("calendar_id", "data", "pattern_id", "pushed_at", "user_id") SELECT "calendar_id", "data", "pattern_id", "pushed_at", "user_id" FROM `shift_change_before_patterns`;--> statement-breakpoint
DROP TABLE `shift_change_before_patterns`;--> statement-breakpoint
ALTER TABLE `__new_shift_change_before_patterns` RENAME TO `shift_change_before_patterns`;--> statement-breakpoint
CREATE TABLE `__new_shift_change_before_orders` (
	`calendar_id` text DEFAULT '' NOT NULL,
	`data` text,
	`pushed_at` integer NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `calendar_id`)
);
--> statement-breakpoint
INSERT INTO `__new_shift_change_before_orders`("calendar_id", "data", "pushed_at", "user_id") SELECT "calendar_id", "data", "pushed_at", "user_id" FROM `shift_change_before_orders`;--> statement-breakpoint
DROP TABLE `shift_change_before_orders`;--> statement-breakpoint
ALTER TABLE `__new_shift_change_before_orders` RENAME TO `shift_change_before_orders`;