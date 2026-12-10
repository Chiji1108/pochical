CREATE TABLE `hidden_calendars` (
	`cursor` integer NOT NULL,
	`data` text NOT NULL,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL,
	`id` integer PRIMARY KEY NOT NULL,
	CONSTRAINT "hidden_calendars_single_row" CHECK("hidden_calendars"."id" = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hidden_calendars_cursor` ON `hidden_calendars` (`cursor`);--> statement-breakpoint
ALTER TABLE `day_fields` ADD `edited_by` text;