-- AlterTable
ALTER TABLE "SeoSettings" ADD COLUMN     "publisherDraftToken" TEXT;

-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "sources" JSONB;

-- AlterTable
ALTER TABLE "Media" ADD COLUMN     "credit" TEXT,
ADD COLUMN     "license" TEXT,
ADD COLUMN     "sourceUrl" TEXT;
