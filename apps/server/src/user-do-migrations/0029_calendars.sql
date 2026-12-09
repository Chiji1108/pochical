CREATE TABLE `calendar_moves` (
	`calendar_id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `calendar_order` (
	`cursor` integer NOT NULL,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL,
	`id` integer PRIMARY KEY NOT NULL,
	`ids` text NOT NULL,
	CONSTRAINT "calendar_order_single_row" CHECK("calendar_order"."id" = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `calendar_order_cursor` ON `calendar_order` (`cursor`);--> statement-breakpoint
CREATE TABLE `calendar_pushes` (
	`calendar_id` text NOT NULL,
	`group_id` text NOT NULL,
	PRIMARY KEY(`group_id`, `calendar_id`)
);
--> statement-breakpoint
CREATE TABLE `calendar_shares` (
	`cursor` integer NOT NULL,
	`group_id` text PRIMARY KEY NOT NULL,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL,
	`ids` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `calendar_shares_cursor` ON `calendar_shares` (`cursor`);--> statement-breakpoint
CREATE TABLE `calendars` (
	`cursor` integer NOT NULL,
	`data` text,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL,
	`id` text PRIMARY KEY NOT NULL,
	`moved_to_group` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `calendars_cursor` ON `calendars` (`cursor`);--> statement-breakpoint
ALTER TABLE `day_fields` ADD `calendar_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `order_clears` ADD `calendar_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `pattern_order` ADD `calendar_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `patterns` ADD `calendar_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `repeat_orders` ADD `calendar_id` text DEFAULT '' NOT NULL;