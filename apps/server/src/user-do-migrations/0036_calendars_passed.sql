CREATE TABLE `calendar_passes` (
	`calendar_id` text PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`shares` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `calendars` ADD `moved_to_calendar` text;--> statement-breakpoint
ALTER TABLE `calendars` ADD `moved_to_user` text;