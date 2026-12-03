-- Password-change codes are now stored as bcrypt hashes with otpType "PASSWORD_CHANGE" (the older HMAC-hashed "OTP" rows are short-lived codes: removed)
DELETE FROM "PasswordResetToken" WHERE "otpType" = 'OTP';
