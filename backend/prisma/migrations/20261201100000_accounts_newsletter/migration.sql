-- Accounts: password change/reset and saved addresses. Newsletter: sent campaigns.

-- AlterTable
ALTER TABLE `foldx_user` ADD COLUMN `passwordChangedAt` DATETIME(3) NULL,
    ADD COLUMN `resetTokenHash` VARCHAR(191) NULL,
    ADD COLUMN `resetTokenExpires` DATETIME(3) NULL,
    ADD COLUMN `addresses` JSON NULL;

-- CreateTable
CREATE TABLE `foldx_newsletter_campaign` (
    `id` VARCHAR(191) NOT NULL,
    `subject` VARCHAR(191) NOT NULL,
    `body` TEXT NOT NULL,
    `sentCount` INTEGER NOT NULL DEFAULT 0,
    `sentBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
