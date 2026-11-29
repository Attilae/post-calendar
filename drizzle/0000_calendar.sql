CREATE TABLE `calendar_entries` (
  `owner` text NOT NULL,
  `id` text NOT NULL,
  `version` integer DEFAULT 1 NOT NULL,
  `data` text NOT NULL,
  `updated_at` text NOT NULL,
  PRIMARY KEY (`owner`, `id`)
);
--> statement-breakpoint
CREATE TABLE `calendar_initialized` (`owner` text PRIMARY KEY NOT NULL);
