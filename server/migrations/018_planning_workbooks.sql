ALTER TABLE enterprise_workbooks DROP CONSTRAINT enterprise_workbooks_kind_check;
ALTER TABLE enterprise_workbooks ADD CONSTRAINT enterprise_workbooks_kind_check CHECK(kind IN ('canvas','diagnostic','finance','growth_plan','forecast','business_plan','pitch'));
