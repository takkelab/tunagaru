CREATE TABLE `alias` (
	`entity_id` text NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`lang` text NOT NULL,
	PRIMARY KEY(`entity_id`, `name`, `lang`),
	FOREIGN KEY (`entity_id`) REFERENCES `entity`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `alias_name_key_idx` ON `alias` (`name_key`);--> statement-breakpoint
CREATE TABLE `cost_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text,
	`run_id` text,
	`kind` text NOT NULL,
	`usd` real NOT NULL,
	`state` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `job`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`run_id`) REFERENCES `extraction_run`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "cost_ledger_kind_check" CHECK("cost_ledger"."kind" in ('llm', 'search')),
	CONSTRAINT "cost_ledger_state_check" CHECK("cost_ledger"."state" in ('reserved', 'settled', 'released'))
);
--> statement-breakpoint
CREATE TABLE `edge` (
	`id` text PRIMARY KEY NOT NULL,
	`subject_id` text NOT NULL,
	`object_id` text,
	`polarity` text NOT NULL,
	`attribution` text NOT NULL,
	`status` text NOT NULL,
	`origin` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`subject_id`) REFERENCES `entity`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`object_id`) REFERENCES `entity`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "edge_polarity_check" CHECK("edge"."polarity" in ('likes', 'influenced_by', 'past_like', 'dislikes', 'denies_influence')),
	CONSTRAINT "edge_attribution_check" CHECK("edge"."attribution" in ('self', 'third_party')),
	CONSTRAINT "edge_status_check" CHECK("edge"."status" in ('unverified', 'approved', 'rejected', 'pending_resolution')),
	CONSTRAINT "edge_origin_check" CHECK("edge"."origin" in ('wikidata', 'llm', 'manual')),
	CONSTRAINT "edge_pending_has_no_object" CHECK(("edge"."status" = 'pending_resolution') = ("edge"."object_id" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `edge_key_unique` ON `edge` (`subject_id`,`object_id`,`polarity`,`attribution`);--> statement-breakpoint
CREATE INDEX `edge_object_idx` ON `edge` (`object_id`);--> statement-breakpoint
CREATE TABLE `entity` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`wikidata_qid` text,
	`musicbrainz_id` text,
	`display_name` text NOT NULL,
	`description` text,
	`seed_at` text,
	`redirect_to` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`redirect_to`) REFERENCES `entity`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "entity_kind_check" CHECK("entity"."kind" in ('person', 'group'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `entity_wikidata_qid_unique` ON `entity` (`wikidata_qid`);--> statement-breakpoint
CREATE TABLE `evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`edge_id` text NOT NULL,
	`source_doc_id` text NOT NULL,
	`span_start` integer NOT NULL,
	`span_end` integer NOT NULL,
	`quote` text NOT NULL,
	`quote_hash` text NOT NULL,
	`match` text NOT NULL,
	`start_sec` integer,
	`work_id` text,
	`work_title_raw` text,
	`translation` text,
	`object_name_raw` text NOT NULL,
	FOREIGN KEY (`edge_id`) REFERENCES `edge`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_doc_id`) REFERENCES `source_doc`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`work_id`) REFERENCES `work`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "evidence_match_check" CHECK("evidence"."match" in ('exact', 'fuzzy')),
	CONSTRAINT "evidence_span_check" CHECK("evidence"."span_start" >= 0 and "evidence"."span_end" >= "evidence"."span_start")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `evidence_source_quote_unique` ON `evidence` (`edge_id`,`source_doc_id`,`quote_hash`);--> statement-breakpoint
CREATE TABLE `extraction_run` (
	`id` text PRIMARY KEY NOT NULL,
	`source_doc_id` text NOT NULL,
	`model` text NOT NULL,
	`prompt_version` text NOT NULL,
	`input_tokens` integer NOT NULL,
	`output_tokens` integer NOT NULL,
	`cached_input_tokens` integer NOT NULL,
	`cost_usd` real NOT NULL,
	`dropped_quote_count` integer NOT NULL,
	`fuzzy_match_count` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`source_doc_id`) REFERENCES `source_doc`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `extraction_run_source_idx` ON `extraction_run` (`source_doc_id`,`model`,`prompt_version`);--> statement-breakpoint
CREATE TABLE `job` (
	`id` text PRIMARY KEY NOT NULL,
	`entity_id` text NOT NULL,
	`sources_json` text NOT NULL,
	`state` text NOT NULL,
	`estimate_usd` real NOT NULL,
	`error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`entity_id`) REFERENCES `entity`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "job_state_check" CHECK("job"."state" in ('queued', 'running', 'done', 'failed', 'budget_exceeded'))
);
--> statement-breakpoint
CREATE TABLE `membership` (
	`group_id` text NOT NULL,
	`person_id` text NOT NULL,
	`role` text,
	PRIMARY KEY(`group_id`, `person_id`),
	FOREIGN KEY (`group_id`) REFERENCES `entity`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `entity`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `rejection_key` (
	`subject_id` text NOT NULL,
	`object_id` text NOT NULL,
	`quote_hash` text NOT NULL,
	`reason` text,
	`created_at` text NOT NULL,
	PRIMARY KEY(`subject_id`, `object_id`, `quote_hash`),
	FOREIGN KEY (`subject_id`) REFERENCES `entity`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`object_id`) REFERENCES `entity`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `source_doc` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`url` text,
	`video_id` text,
	`found_by` text NOT NULL,
	`title` text,
	`lang` text NOT NULL,
	`content_hash` text NOT NULL,
	`text_path` text NOT NULL,
	`timeline_path` text,
	`fetched_at` text NOT NULL,
	CONSTRAINT "source_doc_kind_check" CHECK("source_doc"."kind" in ('url', 'paste', 'transcript', 'wikipedia')),
	CONSTRAINT "source_doc_found_by_check" CHECK("source_doc"."found_by" in ('manual', 'search'))
);
--> statement-breakpoint
CREATE INDEX `source_doc_url_idx` ON `source_doc` (`url`);--> statement-breakpoint
CREATE INDEX `source_doc_content_hash_idx` ON `source_doc` (`content_hash`);--> statement-breakpoint
CREATE TABLE `work` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`wikidata_qid` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `work_wikidata_qid_unique` ON `work` (`wikidata_qid`);--> statement-breakpoint
CREATE TABLE `work_creator` (
	`work_id` text NOT NULL,
	`entity_id` text NOT NULL,
	`role` text NOT NULL,
	PRIMARY KEY(`work_id`, `entity_id`, `role`),
	FOREIGN KEY (`work_id`) REFERENCES `work`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entity_id`) REFERENCES `entity`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "work_creator_role_check" CHECK("work_creator"."role" in ('author', 'lyricist', 'composer', 'performer', 'director'))
);
--> statement-breakpoint
CREATE INDEX `work_creator_entity_idx` ON `work_creator` (`entity_id`);--> statement-breakpoint
CREATE TABLE `work_mark` (
	`work_id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`work_id`) REFERENCES `work`(`id`) ON UPDATE no action ON DELETE no action
);
