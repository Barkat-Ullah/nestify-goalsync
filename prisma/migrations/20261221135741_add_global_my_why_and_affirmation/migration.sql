-- CreateTable
CREATE TABLE "my_why" (
    "id" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "my_why_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "affirmation" (
    "id" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "affirmation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "my_why_user_id_idx" ON "my_why"("user_id");

-- CreateIndex
CREATE INDEX "affirmation_user_id_idx" ON "affirmation"("user_id");

-- AddForeignKey
ALTER TABLE "my_why" ADD CONSTRAINT "my_why_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affirmation" ADD CONSTRAINT "affirmation_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
