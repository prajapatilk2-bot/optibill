-- Payment QR codes are never stored: they are drawn from the UPI ID each time (GET /api/shop/1/qr and friends).
-- This DELETES the shop's uploaded QR images (and the names that went with them). Shops that relied on an image must enter their UPI ID in Settings -> Payments.
ALTER TABLE "ShopSettings" DROP COLUMN "upiQr1Base64";
ALTER TABLE "ShopSettings" DROP COLUMN "upiQr2Base64";
ALTER TABLE "ShopSettings" DROP COLUMN "upiQr1Label";
ALTER TABLE "ShopSettings" DROP COLUMN "upiQr2Label";
