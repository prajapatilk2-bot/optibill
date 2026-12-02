-- Email OTP that confirms a password change (rows of PasswordResetToken with otpType = 'OTP')
ALTER TABLE "PasswordResetToken" ADD COLUMN "otpType" TEXT;
ALTER TABLE "PasswordResetToken" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "PasswordResetToken" ADD COLUMN "lockedUntil" TIMESTAMP(3);
