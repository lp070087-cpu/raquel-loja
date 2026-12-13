BEGIN;
ALTER TABLE "Order" ALTER COLUMN "userId" DROP NOT NULL,
 ADD COLUMN "guestHash" TEXT, ADD COLUMN "guestName" TEXT, ADD COLUMN "guestPhone" TEXT,
 ADD COLUMN "rewardPoints" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "redeemedPoints" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "rewardDays" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "rewardDiscount" INTEGER NOT NULL DEFAULT 0,
 ADD CONSTRAINT order_owner CHECK (("userId" IS NULL) <> ("guestHash" IS NULL));
ALTER TABLE "OrderEvent" ALTER COLUMN "actorId" DROP NOT NULL;
CREATE UNIQUE INDEX "Order_guestHash_idempotencyKey_key" ON "Order"("guestHash","idempotencyKey");
CREATE INDEX "Order_fulfillmentType_createdAt_idx" ON "Order"("fulfillmentType","createdAt");
CREATE TABLE "Points" (id TEXT PRIMARY KEY,"userId" TEXT NOT NULL REFERENCES "User"(id),"orderId" TEXT NOT NULL REFERENCES "Order"(id),kind TEXT NOT NULL,amount INTEGER NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"expiresAt" TIMESTAMP(3));
CREATE UNIQUE INDEX "Points_orderId_kind_key" ON "Points"("orderId",kind);
CREATE INDEX "Points_userId_createdAt_idx" ON "Points"("userId","createdAt");
CREATE FUNCTION record_rm_points() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."userId" IS NULL THEN RETURN NEW; END IF;
 IF NEW.status='CANCELLED' OR NEW."paymentStatus"='REFUNDED' THEN
  INSERT INTO "Points"(id,"userId","orderId",kind,amount)
  SELECT 'undo-'||id,"userId","orderId",'undo-'||kind,-amount FROM "Points"
  WHERE "orderId"=NEW.id AND kind IN ('earn','spend') ON CONFLICT DO NOTHING;
 ELSIF NEW."paymentStatus"='PAID' AND NEW."rewardPoints">0 THEN
  INSERT INTO "Points"(id,"userId","orderId",kind,amount,"expiresAt")
  VALUES ('earn-'||NEW.id,NEW."userId",NEW.id,'earn',NEW."rewardPoints",CASE WHEN NEW."rewardDays">0 THEN CURRENT_TIMESTAMP+make_interval(days=>NEW."rewardDays") END) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER rm_points AFTER UPDATE OF status,"paymentStatus" ON "Order" FOR EACH ROW EXECUTE FUNCTION record_rm_points();
COMMIT;
