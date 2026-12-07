CREATE TABLE "tombstone_blocks" (
	"id" serial PRIMARY KEY NOT NULL,
	"candidate_id" text NOT NULL,
	"other_user_id" uuid,
	"other_candidate_id" text,
	"made_by_deleted" boolean NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tombstones" (
	"candidate_id" text PRIMARY KEY NOT NULL,
	"subject_ref" text NOT NULL,
	"suspended_at" timestamp with time zone,
	"first_free_used_at" timestamp with time zone,
	"waiver_used_at" timestamp with time zone,
	"locked_out_until" timestamp with time zone,
	"deleted_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "last_out_of_view_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "first_free_used_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "waiver_used_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tombstone_blocks" ADD CONSTRAINT "tombstone_blocks_other_user_id_users_id_fk" FOREIGN KEY ("other_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tombstone_blocks_candidate_idx" ON "tombstone_blocks" USING btree ("candidate_id");--> statement-breakpoint
CREATE INDEX "tombstone_blocks_other_candidate_idx" ON "tombstone_blocks" USING btree ("other_candidate_id");