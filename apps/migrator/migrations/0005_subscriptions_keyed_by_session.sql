ALTER TABLE "notification_subscriptions" DROP CONSTRAINT "notification_subscriptions_participant_id_participants_id_fk";
--> statement-breakpoint
ALTER TABLE "notification_subscriptions" DROP CONSTRAINT "notification_subscriptions_trip_id_device_id_pk";--> statement-breakpoint
ALTER TABLE "notification_subscriptions" ADD CONSTRAINT "notification_subscriptions_trip_id_session_id_pk" PRIMARY KEY("trip_id","session_id");--> statement-breakpoint
ALTER TABLE "notification_subscriptions" DROP COLUMN "device_id";--> statement-breakpoint
ALTER TABLE "notification_subscriptions" DROP COLUMN "participant_id";