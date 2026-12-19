-- Explorer folder order moves from each browser's localStorage onto the product, so teammates share it.
ALTER TABLE "Target" ADD COLUMN "folderOrder" TEXT[] DEFAULT ARRAY[]::TEXT[];
