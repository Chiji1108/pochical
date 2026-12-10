-- Custom SQL migration file, put your code below! --
-- A memo (DayField 4) is the date's, kept in the "" calendar
-- (spec/shift-patterns.md, A day's memo). One written in another calendar
-- before it was so goes there too, the latest of its date, unless the ""
-- calendar has a memo that date already, at a cursor of its own so every
-- device hears of it. The row it came from stays and is read no more.
INSERT INTO `day_fields` (`calendar_id`, `cursor`, `date`, `field`, `hlc_counter`, `hlc_device`, `hlc_ms`, `value`)
SELECT '', (SELECT `cursor` FROM `log_head`) + row_number() OVER (ORDER BY `date`), `date`, `field`, `hlc_counter`, `hlc_device`, `hlc_ms`, `value`
FROM (
	SELECT *, row_number() OVER (PARTITION BY `date` ORDER BY `hlc_ms` DESC, `hlc_counter` DESC, `hlc_device` DESC) AS `place`
	FROM `day_fields` WHERE `field` = 4 AND `calendar_id` <> '' AND `value` IS NOT NULL
) AS `written`
WHERE `place` = 1 AND NOT EXISTS (
	SELECT 1 FROM `day_fields` AS `own`
	WHERE `own`.`calendar_id` = '' AND `own`.`date` = `written`.`date` AND `own`.`field` = 4 AND `own`.`value` IS NOT NULL
)
ON CONFLICT (`calendar_id`, `date`, `field`) DO UPDATE SET
	`cursor` = excluded.`cursor`, `hlc_counter` = excluded.`hlc_counter`, `hlc_device` = excluded.`hlc_device`,
	`hlc_ms` = excluded.`hlc_ms`, `value` = excluded.`value`;
--> statement-breakpoint
UPDATE `log_head` SET `cursor` = max(`cursor`, coalesce((SELECT max(`cursor`) FROM `day_fields`), 0));
