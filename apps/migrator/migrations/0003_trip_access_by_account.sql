CREATE TYPE "public"."role" AS ENUM('owner', 'admin');--> statement-breakpoint
ALTER TABLE "trips" DROP CONSTRAINT "trips_tokenHash_unique";--> statement-breakpoint
ALTER TABLE "changes" ADD COLUMN "participant_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_subscriptions" ADD COLUMN "participant_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "participants" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "participants" ADD COLUMN "role" "role";--> statement-breakpoint
ALTER TABLE "participants" ADD COLUMN "joined_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "revisions" ADD COLUMN "participant_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "blocked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "changes" ADD CONSTRAINT "changes_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_subscriptions" ADD CONSTRAINT "notification_subscriptions_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participants" ADD CONSTRAINT "participants_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "participants_one_owner_per_trip" ON "participants" USING btree ("trip_id") WHERE "participants"."role" = 'owner';--> statement-breakpoint
ALTER TABLE "changes" DROP COLUMN "claim_id";--> statement-breakpoint
ALTER TABLE "changes" DROP COLUMN "device_id";--> statement-breakpoint
ALTER TABLE "notification_subscriptions" DROP COLUMN "claim_id";--> statement-breakpoint
ALTER TABLE "revisions" DROP COLUMN "claim_id";--> statement-breakpoint
ALTER TABLE "revisions" DROP COLUMN "device_id";--> statement-breakpoint
ALTER TABLE "trips" DROP COLUMN "token_hash";--> statement-breakpoint
ALTER TABLE "participants" ADD CONSTRAINT "participants_tripId_accountId_unique" UNIQUE("trip_id","account_id");