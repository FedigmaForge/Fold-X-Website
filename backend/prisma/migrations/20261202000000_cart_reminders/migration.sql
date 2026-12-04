-- Automatic abandoned-cart reminder emails: store settings, a per-customer
-- opt-out, and a count of automatic emails per cart. Adds columns only.

-- AlterTable
ALTER TABLE `foldx_settings` ADD COLUMN `cartRemindersEnabled` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `cartReminder1Hours` DOUBLE NOT NULL DEFAULT 1,
    ADD COLUMN `cartReminder2Hours` DOUBLE NOT NULL DEFAULT 24,
    ADD COLUMN `cartReminderCode` VARCHAR(191) NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE `foldx_customer_profile` ADD COLUMN `cartRemindersOff` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `foldx_abandoned_cart` ADD COLUMN `autoReminders` INTEGER NOT NULL DEFAULT 0;
