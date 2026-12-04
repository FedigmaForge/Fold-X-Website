-- Product videos: uploaded files or YouTube/Vimeo links, shown in the
-- product gallery and the Videos tab. Adds a column only.

-- AlterTable
ALTER TABLE `foldx_product` ADD COLUMN `videos` JSON NULL;
