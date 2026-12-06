CREATE TABLE `entry_finished` (
	`cursor` integer NOT NULL,
	`id` integer PRIMARY KEY NOT NULL,
	`today` text NOT NULL,
	CONSTRAINT "entry_finished_one_row" CHECK("entry_finished"."id" = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `entry_finished_cursor` ON `entry_finished` (`cursor`);--> statement-breakpoint
ALTER TABLE `chat_settings` ADD `shifts_when_muted` integer;--> statement-breakpoint
ALTER TABLE `unread_counts` ADD `shifts` integer DEFAULT 0 NOT NULL;