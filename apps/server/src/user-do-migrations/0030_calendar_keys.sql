PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_pattern_order` (
	`calendar_id` text PRIMARY KEY DEFAULT '' NOT NULL,
	`cursor` integer NOT NULL,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL,
	`ids` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_pattern_order`("calendar_id", "cursor", "hlc_counter", "hlc_device", "hlc_ms", "ids") SELECT "calendar_id", "cursor", "hlc_counter", "hlc_device", "hlc_ms", "ids" FROM `pattern_order`;--> statement-breakpoint
DROP TABLE `pattern_order`;--> statement-breakpoint
ALTER TABLE `__new_pattern_order` RENAME TO `pattern_order`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `pattern_order_cursor` ON `pattern_order` (`cursor`);--> statement-breakpoint
CREATE TABLE `__new_repeat_orders` (
	`calendar_id` text PRIMARY KEY DEFAULT '' NOT NULL,
	`cursor` integer NOT NULL,
	`data` text NOT NULL,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_repeat_orders`("calendar_id", "cursor", "data", "hlc_counter", "hlc_device", "hlc_ms") SELECT "calendar_id", "cursor", "data", "hlc_counter", "hlc_device", "hlc_ms" FROM `repeat_orders`;--> statement-breakpoint
DROP TABLE `repeat_orders`;--> statement-breakpoint
ALTER TABLE `__new_repeat_orders` RENAME TO `repeat_orders`;--> statement-breakpoint
CREATE UNIQUE INDEX `repeat_orders_cursor` ON `repeat_orders` (`cursor`);--> statement-breakpoint
CREATE TABLE `__new_day_fields` (
	`calendar_id` text DEFAULT '' NOT NULL,
	`cursor` integer NOT NULL,
	`date` text NOT NULL,
	`field` integer NOT NULL,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL,
	`value` text,
	PRIMARY KEY(`calendar_id`, `date`, `field`)
);
--> statement-breakpoint
INSERT INTO `__new_day_fields`("calendar_id", "cursor", "date", "field", "hlc_counter", "hlc_device", "hlc_ms", "value") SELECT "calendar_id", "cursor", "date", "field", "hlc_counter", "hlc_device", "hlc_ms", "value" FROM `day_fields`;--> statement-breakpoint
DROP TABLE `day_fields`;--> statement-breakpoint
ALTER TABLE `__new_day_fields` RENAME TO `day_fields`;--> statement-breakpoint
CREATE UNIQUE INDEX `day_fields_cursor` ON `day_fields` (`cursor`);--> statement-breakpoint
CREATE TABLE `__new_order_clears` (
	`calendar_id` text DEFAULT '' NOT NULL,
	`from_date` text NOT NULL,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL,
	PRIMARY KEY(`calendar_id`, `from_date`)
);
--> statement-breakpoint
INSERT INTO `__new_order_clears`("calendar_id", "from_date", "hlc_counter", "hlc_device", "hlc_ms") SELECT "calendar_id", "from_date", "hlc_counter", "hlc_device", "hlc_ms" FROM `order_clears`;--> statement-breakpoint
DROP TABLE `order_clears`;--> statement-breakpoint
ALTER TABLE `__new_order_clears` RENAME TO `order_clears`;--> statement-breakpoint
CREATE TABLE `__new_patterns` (
	`calendar_id` text DEFAULT '' NOT NULL,
	`cursor` integer NOT NULL,
	`data` text,
	`hlc_counter` integer NOT NULL,
	`hlc_device` text NOT NULL,
	`hlc_ms` integer NOT NULL,
	`id` text NOT NULL,
	PRIMARY KEY(`calendar_id`, `id`)
);
--> statement-breakpoint
INSERT INTO `__new_patterns`("calendar_id", "cursor", "data", "hlc_counter", "hlc_device", "hlc_ms", "id") SELECT "calendar_id", "cursor", "data", "hlc_counter", "hlc_device", "hlc_ms", "id" FROM `patterns`;--> statement-breakpoint
DROP TABLE `patterns`;--> statement-breakpoint
ALTER TABLE `__new_patterns` RENAME TO `patterns`;--> statement-breakpoint
CREATE UNIQUE INDEX `patterns_cursor` ON `patterns` (`cursor`);