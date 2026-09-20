CREATE TABLE `repair_window` (
	`id` integer PRIMARY KEY NOT NULL,
	`uuid` text NOT NULL,
	`league_id` integer NOT NULL,
	`phase` text DEFAULT 'release' NOT NULL,
	`opened_from` text NOT NULL,
	`base_version` integer NOT NULL,
	`base_sequence` integer NOT NULL,
	`min_bid` integer NOT NULL,
	`refund_still_in_serie_a` text NOT NULL,
	`refund_gone_from_serie_a` text NOT NULL,
	`opened_at` integer NOT NULL,
	`releases_closed_at` integer,
	`closed_at` integer,
	FOREIGN KEY (`league_id`) REFERENCES `league`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "repair_window_phase" CHECK("repair_window"."phase" in ('release','bidding','done')),
	CONSTRAINT "repair_window_opened_from" CHECK("repair_window"."opened_from" in ('closed','review')),
	CONSTRAINT "repair_window_min_bid" CHECK("repair_window"."min_bid" >= 1),
	CONSTRAINT "repair_window_refund_still" CHECK("repair_window"."refund_still_in_serie_a" in ('all','half')),
	CONSTRAINT "repair_window_refund_gone" CHECK("repair_window"."refund_gone_from_serie_a" in ('all','half')),
	CONSTRAINT "repair_window_phase_times" CHECK(
		("repair_window"."phase" = 'release' and "repair_window"."releases_closed_at" is null and "repair_window"."closed_at" is null)
		or ("repair_window"."phase" = 'bidding' and "repair_window"."releases_closed_at" is not null and "repair_window"."closed_at" is null)
		or ("repair_window"."phase" = 'done' and "repair_window"."releases_closed_at" is not null and "repair_window"."closed_at" is not null)
	)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repair_window_uuid_unique` ON `repair_window` (`uuid`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_repair_league` ON `repair_window` (`league_id`);
--> statement-breakpoint
CREATE TABLE `player_release` (
	`id` integer PRIMARY KEY NOT NULL,
	`uuid` text NOT NULL,
	`window_id` integer NOT NULL,
	`fanta_team_id` integer NOT NULL,
	`player_id` integer NOT NULL,
	`purchase_uuid` text NOT NULL,
	`price_paid` integer NOT NULL,
	`refund` integer NOT NULL,
	`slot_role` text NOT NULL,
	`reason` text NOT NULL,
	`sequence` integer NOT NULL,
	`bought_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`window_id`) REFERENCES `repair_window`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`fanta_team_id`) REFERENCES `fanta_team`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`player_id`) REFERENCES `player`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "player_release_reason" CHECK("player_release"."reason" in ('still_in_serie_a','gone_from_serie_a')),
	CONSTRAINT "player_release_slot_role" CHECK("player_release"."slot_role" in ('P','D','C','A')),
	CONSTRAINT "player_release_price_paid" CHECK("player_release"."price_paid" >= 0),
	CONSTRAINT "player_release_refund" CHECK("player_release"."refund" >= 0 and "player_release"."refund" <= "player_release"."price_paid")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `player_release_uuid_unique` ON `player_release` (`uuid`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_release_player` ON `player_release` (`window_id`,`player_id`);
--> statement-breakpoint
CREATE INDEX `idx_release_team` ON `player_release` (`fanta_team_id`);
--> statement-breakpoint
ALTER TABLE `player` ADD `arrived_at` integer DEFAULT 0 NOT NULL;
