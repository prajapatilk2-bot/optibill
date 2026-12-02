-- Several customers may share one mobile number (family members, friends): name + mobile is unique instead of mobile alone.
DROP INDEX "Customer_mobile_key";
CREATE UNIQUE INDEX "Customer_mobile_name_key" ON "Customer"("mobile", "name");
