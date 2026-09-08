CREATE TABLE `league_series` (
	`id` integer PRIMARY KEY NOT NULL,
	`uuid` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `league_series_uuid_unique` ON `league_series` (`uuid`);
--> statement-breakpoint
ALTER TABLE `league` ADD `series_id` integer REFERENCES `league_series`(`id`) ON DELETE set null;
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_series_season` ON `league` (`series_id`,`season_id`);
--> statement-breakpoint
CREATE TABLE `team_lineage` (
	`team_id` integer PRIMARY KEY NOT NULL,
	`carried_from_team_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`team_id`) REFERENCES `fanta_team`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`carried_from_team_id`) REFERENCES `fanta_team`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_lineage_ancestor` ON `team_lineage` (`carried_from_team_id`);
