CREATE TABLE `shift_change_before_orders` (
	`data` text,
	`user_id` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE `shift_change_before_patterns` (
	`data` text,
	`pattern_id` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `pattern_id`)
);
