-- Custom SQL migration file, put your code below! --
-- What someone who may edit a calendar needs of it and groups were not
-- pushed before (spec/sync-protocol.md, Group projection): its patterns'
-- order, and its シフトの期間 in its value. Each gets a cursor of its own
-- past the log's head, so the next push takes it to every group shown it.
UPDATE `pattern_order` SET `cursor` = (SELECT `cursor` FROM `log_head`) + (
	SELECT count(*) FROM `pattern_order` AS `other` WHERE `other`.`calendar_id` <= `pattern_order`.`calendar_id`
);
--> statement-breakpoint
UPDATE `log_head` SET `cursor` = `cursor` + (SELECT count(*) FROM `pattern_order`);
--> statement-breakpoint
UPDATE `calendars` SET `cursor` = (SELECT `cursor` FROM `log_head`) + (
	SELECT count(*) FROM `calendars` AS `other` WHERE `other`.`id` <= `calendars`.`id`
);
--> statement-breakpoint
UPDATE `log_head` SET `cursor` = `cursor` + (SELECT count(*) FROM `calendars`);
