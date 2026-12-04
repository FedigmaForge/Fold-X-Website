-- Shiprocket delivery partner: parcel size per product, shipment fields per
-- order, and the store's Shiprocket options. Adds columns only.

-- AlterTable
ALTER TABLE `foldx_product` ADD COLUMN `weightKg` DOUBLE NULL,
    ADD COLUMN `lengthCm` DOUBLE NULL,
    ADD COLUMN `breadthCm` DOUBLE NULL,
    ADD COLUMN `heightCm` DOUBLE NULL;

-- AlterTable
ALTER TABLE `foldx_order` ADD COLUMN `shiprocketOrderId` VARCHAR(191) NULL,
    ADD COLUMN `shiprocketShipmentId` VARCHAR(191) NULL,
    ADD COLUMN `shipmentStatus` VARCHAR(191) NULL,
    ADD COLUMN `trackingUrl` TEXT NULL,
    ADD COLUMN `labelUrl` TEXT NULL,
    ADD COLUMN `pickupScheduledAt` DATETIME(3) NULL,
    ADD COLUMN `expectedDelivery` DATETIME(3) NULL,
    ADD COLUMN `shipmentError` TEXT NULL;

-- AlterTable
ALTER TABLE `foldx_settings` ADD COLUMN `shiprocketEnabled` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `shiprocketAutoCreate` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `shiprocketAutoShip` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `shiprocketPickupLocation` VARCHAR(191) NOT NULL DEFAULT 'Primary',
    ADD COLUMN `pickupPincode` VARCHAR(191) NOT NULL DEFAULT '',
    ADD COLUMN `parcelWeightKg` DOUBLE NOT NULL DEFAULT 1,
    ADD COLUMN `parcelLengthCm` DOUBLE NOT NULL DEFAULT 35,
    ADD COLUMN `parcelBreadthCm` DOUBLE NOT NULL DEFAULT 15,
    ADD COLUMN `parcelHeightCm` DOUBLE NOT NULL DEFAULT 30;
